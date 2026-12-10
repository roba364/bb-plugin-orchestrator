import Database from "better-sqlite3";
import { expect, test } from "vitest";

import type { EngineContext } from "../engine/context";
import { snapshotCi, backfillCiSnapshots, CI_BACKFILL_LIMIT, idleCiSnapshots } from "../engine/retro/ci";
import { buildMetrics } from "../engine/retro/metrics";
import { migrateEngine } from "../engine/store/migrations";
import { createRunStore } from "../engine/store/runs";
import { disposeFakeGh, installFakeGh, readyView } from "./support/fake-gh";
import {
  activate,
  driveTo,
  gh,
  getRun,
  host,
  pass,
  spawnRole,
  startRun,
  tool,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { bundlesOf } from "./support/retro-bundles";

useEngineHarness();

const WIDE = { from: 0, to: Number.MAX_SAFE_INTEGER };

const FIVE = [
  { databaseId: 1, conclusion: "success", status: "completed" },
  { databaseId: 2, conclusion: "success", status: "completed" },
  { databaseId: 3, conclusion: "success", status: "completed" },
  { databaseId: 4, conclusion: "failure", status: "completed" },
  { databaseId: 5, conclusion: "cancelled", status: "completed" },
];

async function mergedRun(harness: Harness, key = "oneshot") {
  const { runId } = await startRun(harness, key);
  await driveTo(harness, runId, "watcher");
  await spawnRole(harness, runId, "watcher");
  gh.pr(readyView());
  await pass(harness);
  await pass(harness);
  gh.pr(readyView({ state: "MERGED", mergedAt: "2026-12-10T17:20:00Z" }));
  await pass(harness);
  await idleCiSnapshots();
  return runId;
}

const eventKinds = async (harness: Harness, runId: string) =>
  ((await getRun(harness, runId)).events as { kind: string }[]).map((event) => event.kind);

test("the CI runs of a merged PR are read once after the merge, and only for pull requests", async () => {
  const harness = await activate();
  gh.ciRuns([...FIVE, { databaseId: 6, conclusion: "", status: "in_progress" }]);
  const runId = await mergedRun(harness);
  const call = gh.calls().find((args) => args[0] === "run" && args[1] === "list")!;
  expect(call).toEqual(expect.arrayContaining(["--event", "pull_request", "--branch", "bb/orch/OR-1", "-R", "acme/widgets"]));
  expect(call.join(" ")).toContain("databaseId,conclusion,status,headSha,workflowName,createdAt,updatedAt");
  expect(gh.calls().filter((args) => args[0] === "run")).toHaveLength(1);
  expect(await eventKinds(harness, runId)).not.toContain("ci_snapshot_failed");
  const [bundle] = await bundlesOf(harness);
  const result = buildMetrics({ bundles: [bundle!], ...WIDE });
  expect(result.prs.runs[0]!.ci).toMatchObject({ completed: 5, success: 3, failed: 1, cancelled: 1, failedShare: 0.2, cancelledShare: 0.2, inProgress: 1 });
  expect(result.prs.ciUnknownRuns).toEqual([]);
});

test("a failed gh run list is recorded, the run still finishes and its CI is unknown", async () => {
  const harness = await activate();
  gh.failRuns();
  const runId = await mergedRun(harness);
  expect(await getRun(harness, runId)).toMatchObject({ status: "done" });
  expect(await eventKinds(harness, runId)).toContain("ci_snapshot_failed");
  const [bundle] = await bundlesOf(harness);
  const result = buildMetrics({ bundles: [bundle!], ...WIDE });
  expect(result.prs.runs[0]!.ci).toBeNull();
  expect(result.prs.ciUnknownRuns).toEqual([runId]);
  expect(result.prs.ci).toBeNull();
});

test("the CI share over the window pools the counts instead of averaging the shares", async () => {
  const harness = await activate();
  gh.ciRuns(FIVE);
  await mergedRun(harness);
  const [bundle] = await bundlesOf(harness);
  const other = {
    ...bundle!,
    run: { ...bundle!.run, id: "other", fix_pushes: 2 },
    ci: {
      ok: true,
      runs: [{ run_id: "other", database_id: "9", conclusion: "failure", status: "completed", head_sha: "h", workflow_name: "ci", created_at: null, updated_at: null }],
    },
  };
  const result = buildMetrics({ bundles: [bundle!, other], ...WIDE });
  expect(result.prs.ci).toMatchObject({ completed: 6, failed: 2, failedShare: 2 / 6, cancelledShare: 1 / 6 });
  expect(result.prs.ci!.failedShare).not.toBeCloseTo((0.2 + 1) / 2);
  expect(result.prs.pushes).toBe(1 + 3);
  expect(result.prs.runs.map((entry) => entry.pushes)).toEqual([1, 3]);
});

test("a run without a PR does not take part in CI or pushes", async () => {
  const harness = await activate();
  await startRun(harness, "research");
  const [bundle] = await bundlesOf(harness);
  const result = buildMetrics({ bundles: [bundle!], ...WIDE });
  expect(result.prs).toMatchObject({ pushes: 0, runs: [], ci: null, ciUnknownRuns: [] });
});

test("the backfill takes at most twenty finished PR runs per call and keeps going on a failure", async () => {
  disposeFakeGh();
  const fake = installFakeGh();
  try {
    fake.ciRuns(FIVE);
    fake.pr({ headRefName: "bb/orch/OR-9" });
    const db = new Database(":memory:");
    migrateEngine(db);
    const store = createRunStore(db);
    const ids: string[] = [];
    for (let index = 0; index < CI_BACKFILL_LIMIT + 5; index += 1) {
      const run = store.createRun({
        taskKey: `OR-${index + 1}`,
        taskId: `t${index}`,
        chain: "implement",
        state: "watcher",
        managerThreadId: "thr",
        worktreeEnvId: "env",
        worktreePath: "/tmp/x",
        worktreeBranch: "b",
        projectId: "p",
        profileVersion: "v",
        profileSnapshot: "{}",
      });
      store.setPrUrl(run.id, "https://github.com/acme/widgets/pull/7");
      store.finishRun(run.id, "done");
      ids.push(run.id);
    }
    const context = { store } as unknown as EngineContext;
    const first = await backfillCiSnapshots(context, ids.map((id) => store.getRun(id)!));
    expect(first).toBe(CI_BACKFILL_LIMIT);
    expect(ids.filter((id) => store.ciSnapshot(id))).toHaveLength(CI_BACKFILL_LIMIT);
    const second = await backfillCiSnapshots(context, ids.map((id) => store.getRun(id)!));
    expect(second).toBe(5);
    expect(ids.every((id) => store.ciSnapshot(id)?.ok === 1)).toBe(true);
    expect(host).toBeUndefined();
  } finally {
    fake.dispose();
  }
});

test("a run blocked with a PR also gets its CI runs read", async () => {
  const harness = await activate();
  gh.ciRuns(FIVE);
  const { runId } = await startRun(harness, "oneshot");
  await driveTo(harness, runId, "watcher");
  await spawnRole(harness, runId, "watcher");
  gh.pr(readyView({ state: "CLOSED" }));
  await pass(harness);
  await idleCiSnapshots();
  expect(await getRun(harness, runId)).toMatchObject({ status: "blocked" });
  const [bundle] = await bundlesOf(harness);
  expect(buildMetrics({ bundles: [bundle!], ...WIDE }).prs.runs[0]!.ci).toMatchObject({ completed: 5, failedShare: 0.2 });
});

import { enrollRetroThread, RETRO_CTX } from "./support/retro-thread";

test("metrics read the CI runs that were missing at the end of the run", async () => {
  const harness = await activate();
  gh.failRuns();
  const runId = await mergedRun(harness);
  gh.failRuns(false);
  gh.ciRuns(FIVE);
  enrollRetroThread();
  const result = JSON.parse((await tool(harness, "orch_metrics", { from: 0, to: Date.now() + 1 }, RETRO_CTX)).text);
  expect(result.prs.runs[0]).toMatchObject({ runId, ci: { completed: 5, failedShare: 0.2 } });
  expect(result.prs.ciUnknownRuns).toEqual([]);
});

async function watchingRun(harness: Harness) {
  const { runId } = await startRun(harness, "oneshot");
  await driveTo(harness, runId, "watcher");
  await spawnRole(harness, runId, "watcher");
  gh.pr(readyView());
  await pass(harness);
  await pass(harness);
  return runId;
}

test("a hanging gh run list does not delay the merge comment or the Manager notification", async () => {
  const harness = await activate();
  const runId = await watchingRun(harness);
  gh.ciRuns(FIVE);
  gh.hangRuns();
  gh.pr(readyView({ state: "MERGED", mergedAt: "2026-12-10T17:20:00Z" }));
  const started = Date.now();
  await pass(harness);
  expect(Date.now() - started).toBeLessThan(5000);
  expect(await getRun(harness, runId)).toMatchObject({ status: "done" });
  const task = (await harness.callRpc("getTaskByKey", { taskKey: "OR-1" })) as any;
  const comments = ((await harness.callRpc("listComments", { taskId: task.task.id })) as any).comments.map((entry: any) => entry.body);
  expect(comments.some((body: string) => body.startsWith("**PR merged**"))).toBe(true);
  const sent = harness.inspection.sdk.callsTo("threads.send").map((call) => JSON.stringify(call[0]));
  expect(sent.some((entry) => entry.includes("PR merged"))).toBe(true);
  gh.hangRuns(false);
  await idleCiSnapshots();
  const [bundle] = await bundlesOf(harness);
  expect(buildMetrics({ bundles: [bundle!], ...WIDE }).prs.runs[0]!.ci).toMatchObject({ completed: 5 });
});

test("a failed snapshot after a good one keeps the good data", async () => {
  const harness = await activate();
  gh.ciRuns(FIVE);
  const runId = await watchingRun(harness);
  const first = JSON.parse((await tool(harness, "orch_finish", { runId, status: "blocked", reason: "stop" })).text);
  expect(first.status).toBe("blocked");
  await idleCiSnapshots();
  gh.failRuns();
  gh.ciRuns([]);
  const run = (await bundlesOf(harness))[0]!.run;
  expect(await snapshotCi({ store: createRunStore(host!.bb.storage.database()) }, run)).toBe(false);
  const [bundle] = await bundlesOf(harness);
  expect(buildMetrics({ bundles: [bundle!], ...WIDE }).prs.runs[0]!.ci).toMatchObject({ completed: 5, failedShare: 0.2 });
  expect(bundle!.ci!.ok).toBe(true);
});

test("a gh that keeps failing records one event, not one per metrics call", async () => {
  const harness = await activate();
  gh.failRuns();
  const runId = await mergedRun(harness);
  enrollRetroThread();
  for (let call = 0; call < 3; call += 1) {
    const result = await tool(harness, "orch_metrics", { from: 0, to: Number.MAX_SAFE_INTEGER }, RETRO_CTX);
    expect(result.isError).toBe(false);
  }
  const kinds = ((await getRun(harness, runId)).events as { kind: string }[]).filter((event) => event.kind === "ci_snapshot_failed");
  expect(kinds).toHaveLength(1);
  gh.failRuns(false);
  gh.pr(readyView({ headRefName: "bb/other" }));
  gh.failRuns();
  await tool(harness, "orch_metrics", { from: 0, to: Number.MAX_SAFE_INTEGER }, RETRO_CTX);
  expect(((await getRun(harness, runId)).events as { kind: string }[]).filter((event) => event.kind === "ci_snapshot_failed")).toHaveLength(1);
});
