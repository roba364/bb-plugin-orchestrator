import { expect, test } from "vitest";

import { buildRunCase } from "../engine/retro/case";
import { bundlesOf } from "./support/retro-bundles";
import { host, LAUNCHER, tool } from "./support/engine-harness";
import { enrollRetroThread, RETRO_CTX } from "./support/retro-thread";
import { METRICS_TIMES as TIMES, useSharedMetricsFeed } from "./support/runs-feed";

const feed = useSharedMetricsFeed();

async function caseOf(runId: string) {
  enrollRetroThread();
  const result = await tool(feed().harness, "orch_run_case", { runId }, RETRO_CTX);
  expect(result.isError, result.text).toBe(false);
  return JSON.parse(result.text) as any;
}

test("the case of a merged run restores request, attempts, versions, quality and evidence", async () => {
  const f = feed();
  const view = await caseOf(f.merged);
  expect(view.runId).toBe(f.merged);
  expect(view.task).toMatchObject({ key: f.mergedTask, title: "Cap the export", description: "Cap export size", descriptionAtStart: false });
  expect(view.epic).toBeNull();
  expect(view.attempts.map((entry: any) => `${entry.role}#${entry.attempt}`)).toEqual([
    "scout#1", "planner#1", "worker#1", "reviewer#1", "worker#2", "reviewer#2", "shipper#1", "watcher#1",
  ]);
  expect(view.attempts[3]).toMatchObject({
    stepId: expect.any(String),
    threadId: expect.any(String),
    status: "reported",
    verdict: { status: "rework" },
    artifact: { path: `docs/orch/${f.mergedTask}/review.md`, availability: "stored" },
  });
  const bundle = (await bundlesOf(f.harness)).find((entry) => entry.run.id === f.merged)!;
  expect(view.versions).toEqual({ profile: "profile-v2", baseSha: bundle.run.base_sha, pushedHead: bundle.run.pushed_head });
  expect(view.versions.baseSha).toEqual(expect.any(String));
  expect(view.quality.acceptance).toEqual(["works"]);
  expect(view.quality.reviewer).toMatchObject({ status: "ok" });
  expect(view.quality.gate).toMatchObject({ state: "green", head: bundle.run.pushed_head, onPushedHead: true });
  expect(view.quality.ci).toMatchObject({ completed: 0 });
  expect(view.evidence.prUrl).toBe(f.prUrl);
  expect(view.evidence.artifacts.map((entry: any) => entry.role)).toContain("planner");
  expect(view.timing).toMatchObject({ requestedAt: TIMES.m1Requested, startSource: "requested", requestToMerge: TIMES.m1Merged - TIMES.m1Requested });
  expect(view.outcome).toBe("success");
  expect(view.gaps).toEqual(expect.arrayContaining(["task description at the start of the run is not stored; the current text is shown"]));
});

test("a sub-task of an epic names its epic", async () => {
  const f = feed();
  const view = await caseOf(f.epicRuns[0]!);
  expect(view.epic).toMatchObject({ key: f.epic.epic });
  expect(view.outcome).toBe("success");
  expect(view.quality.acceptance).toBeNull();
});

test("a blocked run is a blocked outcome", async () => {
  const f = feed();
  const view = await caseOf(f.shipped);
  expect(view.outcome).toBe("blocked");
});

test("a finished run with criteria and no evidence is an unverified acceptance", async () => {
  const f = feed();
  const bundle = (await bundlesOf(f.harness)).find((entry) => entry.run.id === f.merged)!;
  const bare = buildRunCase({
    bundle: { ...bundle, steps: bundle.steps.filter((step) => step.role !== "reviewer"), ci: null },
    task: { key: "OR-2", title: "t", description: "d" },
    epic: null,
    gate: null,
    comments: [],
  });
  expect(bare.quality.acceptance).toEqual(["works"]);
  expect(bare.outcome).toBe("acceptance_unverified");
  const green = buildRunCase({
    bundle: { ...bundle, steps: bundle.steps.filter((step) => step.role !== "reviewer"), ci: null },
    task: { key: "OR-2", title: "t", description: "d" },
    epic: null,
    gate: { id: "g", run_id: bundle.run.id, head: bundle.run.pushed_head!, command: "true", state: "green", exit_code: 0, tail: "", started_at: 1, ended_at: 2 },
    comments: [],
  });
  expect(green.outcome).toBe("success");
});

test("old data shows its gaps in words and invents no values", async () => {
  const f = feed();
  const raw = host!.bb.storage.database();
  raw.prepare("UPDATE orch_managers SET requested_at = NULL").run();
  try {
    const view = await caseOf(f.limited);
    expect(view.gaps).toEqual(
      expect.arrayContaining([
        "planner artifact snapshot is missing; acceptance criteria are unknown",
        "request start was not captured; the Manager creation time is used",
      ]),
    );
    expect(view.gaps.some((gap: string) => gap.startsWith("usage of worker#1 is unknown"))).toBe(true);
    expect(view.quality.acceptance).toBeNull();
    expect(view.timing.startSource).toBe("manager_created");
    expect(view.outcome).toBeNull();
  } finally {
    raw.prepare("UPDATE orch_managers SET requested_at = ? WHERE task_key = 'OR-1'").run(TIMES.start);
  }
});

test("a run marked as a stand event is a stand event outcome and leaves the ranking", async () => {
  const f = feed();
  const refused = await f.harness.runCli(["mark", f.shipped], LAUNCHER);
  expect(refused.exitCode).toBe(1);
  expect(refused.stderr).toContain("--stand");
  const marked = await f.harness.runCli(["mark", f.shipped, "--stand", "forced the reviewer to fail"], LAUNCHER);
  expect(marked).toMatchObject({ exitCode: 0 });
  const again = await f.harness.runCli(["mark", f.shipped, "--stand", "forced the reviewer to fail"], LAUNCHER);
  expect(again.exitCode).toBe(0);
  expect(((await f.harness.callRpc("orchGetRun", { runId: f.shipped })) as any).events.filter((event: any) => event.kind === "stand_event")).toHaveLength(1);
  expect((await caseOf(f.shipped)).outcome).toBe("stand_event");
  const metrics = await tool(f.harness, "orch_metrics", { from: 0, to: Number.MAX_SAFE_INTEGER }, RETRO_CTX);
  const result = JSON.parse(metrics.text);
  expect(result.excludedStand).toEqual({ runs: 1, runIds: [f.shipped] });
  expect(result.runs.total).toBe(5);
  const shown = JSON.parse((await tool(f.harness, "orch_metrics", { from: 0, to: Number.MAX_SAFE_INTEGER, includeStand: true }, RETRO_CTX)).text);
  expect(shown.runs.total).toBe(6);
  const byTask = await f.harness.runCli(["mark", "OR-2", "--stand", "by key"], LAUNCHER);
  expect(byTask.exitCode).toBe(0);
  expect((await caseOf(f.merged)).outcome).toBe("stand_event");
  expect((await f.harness.runCli(["mark", "nope", "--stand", "x"], LAUNCHER)).exitCode).toBe(1);
});
