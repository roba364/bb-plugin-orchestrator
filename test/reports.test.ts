import { expect, test } from "vitest";

import {
  activate,
  comments,
  getRun,
  LAUNCHER_PROJECT,
  reportRole,
  roleCtx,
  spawnRole,
  startRun,
  tool,
  useEngineHarness,
  writeArtifact,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

function sentToManager(harness: Harness): string[] {
  return harness.inspection.sdk
    .callsTo("threads.send")
    .map((call) => JSON.stringify(call[0]))
    .filter((text) => text.includes('"thr-1"'));
}

async function scoutRun(harness: Harness) {
  const { runId } = await startRun(harness, "implement");
  const scout = await spawnRole(harness, runId, "scout");
  return { runId, scout };
}

test("a second report of the same thread is refused without side effects", async () => {
  const harness = await activate();
  const { runId, scout } = await scoutRun(harness);
  expect((await reportRole(harness, scout, "scout", { status: "ok", summary: "first" })).isError).toBe(false);
  const second = await reportRole(harness, scout, "scout", { status: "not_reproducible", summary: "second" });
  expect(second.isError).toBe(true);
  expect(second.text).toContain("already reported");
  expect(await comments(harness)).toHaveLength(1);
  expect(sentToManager(harness)).toHaveLength(1);
  expect((await getRun(harness, runId)).steps[0].verdict).toMatchObject({ status: "ok", summary: "first" });
});

test("two parallel reports produce exactly one success", async () => {
  const harness = await activate();
  const { runId, scout } = await scoutRun(harness);
  writeArtifact("scout");
  const call = (summary: string) =>
    tool(harness, "orch_report", { verdict: { status: "ok", summary } }, roleCtx(scout));
  const results = await Promise.all([call("a"), call("b")]);
  expect(results.filter((result) => !result.isError)).toHaveLength(1);
  expect(await comments(harness)).toHaveLength(1);
  expect(sentToManager(harness)).toHaveLength(1);
  expect((await getRun(harness, runId)).steps).toHaveLength(1);
});

test("report, transition and finish from threads outside the run are refused", async () => {
  const harness = await activate();
  const { runId, scout } = await scoutRun(harness);
  const stranger = roleCtx("stranger");
  writeArtifact("scout");
  const before = await getRun(harness, runId);
  const refused = [
    await tool(harness, "orch_report", { verdict: { status: "ok", summary: "x" } }, stranger),
    await tool(harness, "orch_report", { verdict: { status: "ok", summary: "x" } }, { threadId: "thr-1", projectId: LAUNCHER_PROJECT }),
    await tool(harness, "orch_transition", { runId, to: "planner" }, stranger),
    await tool(harness, "orch_transition", { runId, to: "planner" }, roleCtx(scout)),
    await tool(harness, "orch_finish", { runId, status: "blocked", reason: "x" }, stranger),
    await tool(harness, "orch_finish", { runId, status: "blocked", reason: "x" }, roleCtx(scout)),
  ];
  for (const result of refused) expect(result.isError).toBe(true);
  expect(await getRun(harness, runId)).toEqual(before);
  expect(await comments(harness)).toEqual([]);
});

test("another task's Manager cannot drive this run", async () => {
  const harness = await activate();
  const { runId, scout } = await scoutRun(harness);
  await reportRole(harness, scout, "scout");
  await harness.runCli(["task", "create", "--project", "OR", "--title", "Other", "--description", "d"]);
  const started = await harness.runCli(["start", "OR-2"], { threadId: "launcher", projectId: LAUNCHER_PROJECT });
  const other = { threadId: JSON.parse(started.stdout!.trim().split("\n").at(-1)!).threadId as string, projectId: LAUNCHER_PROJECT };
  const before = await getRun(harness, runId);
  expect((await tool(harness, "orch_transition", { runId, to: "planner" }, other)).isError).toBe(true);
  expect((await tool(harness, "orch_finish", { runId, status: "blocked", reason: "x" }, other)).isError).toBe(true);
  expect((await tool(harness, "orch_spawn_role", { runId, role: "planner" }, other)).isError).toBe(true);
  expect(await getRun(harness, runId)).toEqual(before);
});
