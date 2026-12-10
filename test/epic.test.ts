import { expect, test } from "vitest";

import {
  activate,
  driveTo,
  finishResearch,
  gh,
  getRun,
  LAUNCHER,
  pass,
  runCreates,
  seedEpic,
  setStatus,
  spawnRole,
  taskByKey,
  tool,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

async function startEpic(harness: Harness, argv: string[] = ["start", "OR-1"]) {
  const seeded = await seedEpic(harness, { children: 3, closed: { "OR-2": "done" } });
  const result = await harness.runCli(argv, LAUNCHER);
  expect(result.exitCode).toBe(0);
  return seeded;
}

async function nextTask(harness: Harness, epicKey = "OR-1") {
  const result = await tool(harness, "orch_next_task", { epicKey });
  expect(result.isError).toBe(false);
  return JSON.parse(result.text) as { epicKey: string; next: { key: string; activeRunId: string | null; status: string } | null; remaining: number; closed: string[] };
}

const start = (harness: Harness, taskKey: string, chain = "research") =>
  tool(harness, "orch_start_run", { taskKey, chain, reason: "test" });

test("an epic runs its first unclosed sub-task, then the next", async () => {
  const harness = await activate();
  await startEpic(harness);
  const spawn = harness.inspection.sdk.callsTo("threads.spawn")[0]?.[0] as any;
  expect(spawn.pluginMetadata).toMatchObject({ role: "manager", taskKey: "OR-1" });
  expect(spawn.prompt).toContain("Mode: epic");

  expect(await nextTask(harness)).toMatchObject({ epicKey: "OR-1", next: { key: "OR-3", activeRunId: null }, remaining: 2, closed: ["OR-2"] });
  const first = await start(harness, "OR-3");
  expect(first.isError).toBe(false);
  const firstRun = JSON.parse(first.text).runId as string;
  expect(runCreates(harness).map((input) => input.name)).toEqual(["orch/OR-3"]);
  expect(await getRun(harness, firstRun)).toMatchObject({ taskKey: "OR-3", chain: "research" });
  expect((await finishResearch(harness, firstRun, "OR-3")).isError).toBe(false);
  expect((await taskByKey(harness, "OR-3")).status).toBe("in_review");
  expect(await nextTask(harness)).toMatchObject({ next: { key: "OR-4" }, remaining: 1 });

  const second = await start(harness, "OR-4");
  expect(second.isError).toBe(false);
  const secondRun = JSON.parse(second.text).runId as string;
  expect(runCreates(harness).map((input) => input.name)).toEqual(["orch/OR-3", "orch/OR-4"]);
  expect(await getRun(harness, secondRun)).toMatchObject({ taskKey: "OR-4", worktreeEnvironmentId: "env-orch/OR-4" });
  expect((await getRun(harness, firstRun)).worktreeEnvironmentId).toBe("env-orch/OR-3");
  expect((await finishResearch(harness, secondRun, "OR-4")).isError).toBe(false);
  const threads = [firstRun, secondRun].flatMap(async (id) => (await getRun(harness, id)).steps.map((step: any) => step.threadId));
  const [one, two] = await Promise.all(threads);
  expect(one).toHaveLength(1);
  expect(two).toHaveLength(1);
  expect(one![0]).not.toBe(two![0]);
});

test("after the last sub-task next_task returns null", async () => {
  const harness = await activate();
  await startEpic(harness);
  for (const key of ["OR-3", "OR-4"]) {
    const started = await start(harness, key);
    expect(started.isError).toBe(false);
    expect((await finishResearch(harness, JSON.parse(started.text).runId, key)).isError).toBe(false);
  }
  expect(await nextTask(harness)).toMatchObject({ next: null, remaining: 0, closed: ["OR-2", "OR-3", "OR-4"] });
});

test("a sub-task in review or canceled counts as closed", async () => {
  const harness = await activate();
  await seedEpic(harness, { children: 4, closed: { "OR-2": "in_review", "OR-3": "canceled" } });
  expect((await harness.runCli(["start", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  expect(await nextTask(harness)).toMatchObject({ next: { key: "OR-4" }, remaining: 2, closed: ["OR-2", "OR-3"] });
});

test("start_run refuses a sub-task that is not the first unclosed", async () => {
  const harness = await activate();
  await startEpic(harness);
  const refused = await start(harness, "OR-4");
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("OR-3");
  expect(runCreates(harness)).toHaveLength(0);
});

test("start_run refuses the epic key itself", async () => {
  const harness = await activate();
  await startEpic(harness);
  const refused = await start(harness, "OR-1");
  expect(refused.isError).toBe(true);
  expect(runCreates(harness)).toHaveLength(0);
});

test("start_run refuses while the previous run of this Manager is active", async () => {
  const harness = await activate();
  await startEpic(harness);
  expect((await start(harness, "OR-3")).isError).toBe(false);
  await setStatus(harness, "OR-3", "in_review");
  const refused = await start(harness, "OR-4");
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("active");
  expect(runCreates(harness)).toHaveLength(1);
});

test("a blocked sub-task stops the epic", async () => {
  const harness = await activate();
  await startEpic(harness);
  const started = await start(harness, "OR-3");
  const runId = JSON.parse(started.text).runId as string;
  const blocked = await tool(harness, "orch_finish", { runId, status: "blocked", reason: "cannot reproduce" });
  expect(blocked.isError).toBe(false);
  expect(await nextTask(harness)).toMatchObject({ next: { key: "OR-3", activeRunId: null, status: "backlog" } });
  const skipped = await start(harness, "OR-4");
  expect(skipped.isError).toBe(true);
  const again = await start(harness, "OR-3");
  expect(again.isError).toBe(false);
  expect(JSON.parse(again.text).runId).not.toBe(runId);
});

test("a Manager cannot take another epic's sub-task", async () => {
  const harness = await activate();
  await startEpic(harness);
  const other = await seedEpic(harness, { children: 2, prefix: "OT" });
  const refused = await start(harness, other.children[0]!);
  expect(refused.isError).toBe(true);
  const foreign = await tool(harness, "orch_next_task", { epicKey: other.epic });
  expect(foreign.isError).toBe(true);
  expect(runCreates(harness)).toHaveLength(0);
});

test("a single-task Manager has no next_task", async () => {
  const harness = await activate();
  await seedEpic(harness, { children: 1 });
  expect((await harness.runCli(["start", "OR-2"], LAUNCHER)).exitCode).toBe(0);
  expect((await tool(harness, "orch_next_task", { epicKey: "OR-2" })).isError).toBe(true);
  expect((await tool(harness, "orch_next_task", { epicKey: "OR-1" })).isError).toBe(true);
});

test("a sub-task with an active run of another Manager is reported as active, not started", async () => {
  const harness = await activate();
  await startEpic(harness);
  expect((await harness.runCli(["start", "OR-3"], LAUNCHER)).exitCode).toBe(0);
  const otherCtx = { threadId: "thr-2", projectId: "proj_launcher" };
  const taken = await tool(harness, "orch_start_run", { taskKey: "OR-3", chain: "research", reason: "test" }, otherCtx);
  expect(taken.isError).toBe(false);
  const runId = JSON.parse(taken.text).runId as string;
  expect(await nextTask(harness)).toMatchObject({ next: { key: "OR-3", activeRunId: runId } });
  const refused = await start(harness, "OR-3");
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("active run");
  expect(runCreates(harness)).toHaveLength(1);
});

test("a fixed chain applies to every sub-task of an epic", async () => {
  const harness = await activate();
  await startEpic(harness, ["start", "--chain", "implement", "OR-1"]);
  expect(((harness.inspection.sdk.callsTo("threads.spawn")[0]?.[0]) as any).prompt).toContain("Chain: implement (fixed by the user)");
  const wrong = await start(harness, "OR-3", "research");
  expect(wrong.isError).toBe(true);
  expect(wrong.text).toContain("implement");
  const right = await start(harness, "OR-3", "implement");
  expect(right.isError).toBe(false);
  const runId = JSON.parse(right.text).runId as string;
  expect(await tool(harness, "orch_finish", { runId, status: "blocked", reason: "stop" })).toMatchObject({ isError: false });
  const next = await start(harness, "OR-4", "research");
  expect(next.isError).toBe(true);
});

test("a merged PR hands the epic to the next sub-task", async () => {
  const harness = await activate();
  await startEpic(harness);
  const first = await start(harness, "OR-3", "oneshot");
  const runId = JSON.parse(first.text).runId as string;
  await driveTo(harness, runId, "watcher", "OR-3");
  await spawnRole(harness, runId, "watcher");
  const early = await tool(harness, "orch_finish", { runId, status: "done" });
  expect(early.isError).toBe(true);
  gh.pr({ state: "MERGED", mergedAt: "2026-12-09T12:00:00Z" });
  await pass(harness);
  const sent = harness.inspection.sdk
    .callsTo("threads.send")
    .map((call) => JSON.stringify(call[0]))
    .filter((text) => text.includes('"thr-1"'));
  expect(sent.at(-1)).toContain("PR merged");
  expect(await getRun(harness, runId)).toMatchObject({ status: "done" });
  expect((await taskByKey(harness, "OR-3")).status).toBe("in_review");
  expect(await nextTask(harness)).toMatchObject({ next: { key: "OR-4" } });
});
