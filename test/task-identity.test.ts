import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { expect, test, vi } from "vitest";

import { MANAGER_GRACE_MS } from "../engine/manager-recovery";
import {
  activate,
  allComments,
  driveToWorker,
  envDir,
  gh,
  getRun,
  LAUNCHER,
  launch,
  pass,
  PR_URL,
  reportRole,
  runCreates,
  seedEpic,
  seedProject,
  spawnRole,
  startRun,
  taskByKey,
  tick,
  tool,
  transition,
  useEngineHarness,
  driveTo,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const OTHER = "proj_other";

async function cli(h: Harness, argv: string[]) {
  return h.runCli(argv, LAUNCHER);
}

async function moveToNew(h: Harness, key = "OR-1") {
  await seedProject(h, "NEW", OTHER);
  expect(await cli(h, ["task", "move", key, "--project", "NEW"])).toMatchObject({ exitCode: 0 });
}

async function renamePrefix(h: Harness, from: string, to: string) {
  const { projects } = (await h.callRpc("listProjects", {})) as { projects: { id: string; prefix: string }[] };
  const project = projects.find((entry) => entry.prefix === from)!;
  const renamed = (await h.callRpc("renameProjectPrefix", { projectId: project.id, prefix: to })) as { ok: boolean };
  expect(renamed.ok).toBe(true);
}

async function secondManager(h: Harness, key: string) {
  const started = await cli(h, ["start", key]);
  expect(started.exitCode).toBe(0);
  const threadId = JSON.parse(started.stdout!.trim().split("\n").at(-1)!).threadId as string;
  return { threadId, projectId: "proj_launcher" };
}

const start = (h: Harness, taskKey: string, ctx?: { threadId: string; projectId: string }) =>
  tool(h, "orch_start_run", { taskKey, chain: "research", reason: "test" }, ctx);

async function runs(h: Harness) {
  return ((await h.callRpc("orchListRuns", {})) as { runs: { id: string; status: string; taskKey: string }[] }).runs;
}

function spawns(h: Harness) {
  return h.inspection.sdk.callsTo("threads.spawn").length;
}

test("a task moved between tracker projects keeps one active run for both keys", async () => {
  const h = await activate();
  await launch(h);
  const second = await secondManager(h, "OR-1");
  const first = await start(h, "OR-1");
  expect(first.isError).toBe(false);
  const { runId } = JSON.parse(first.text) as { runId: string };
  await moveToNew(h);
  const before = spawns(h);
  for (const [ctx, key] of [
    [undefined, "NEW-1"],
    [undefined, "OR-1"],
    [second, "NEW-1"],
    [second, "OR-1"],
  ] as const) {
    const refused = await start(h, key, ctx);
    expect(refused.isError, `${ctx?.threadId ?? "thr-1"} ${key}`).toBe(true);
    expect(refused.text).toContain("already has an active run");
    expect(refused.text).toContain(runId);
    expect(refused.text).toContain("NEW-1");
    expect(refused.text).not.toContain("not the Manager");
  }
  expect(runCreates(h)).toHaveLength(1);
  expect((await runs(h)).filter((run) => run.status === "active")).toHaveLength(1);
  expect(spawns(h)).toBe(before);
});

test("the same holds after the tracker project prefix is renamed", async () => {
  const h = await activate();
  await launch(h);
  const first = await start(h, "OR-1");
  const { runId } = JSON.parse(first.text) as { runId: string };
  await renamePrefix(h, "OR", "ZZ");
  const refused = await start(h, "ZZ-1");
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("already has an active run");
  expect(refused.text).toContain(runId);
  expect(runCreates(h)).toHaveLength(1);
});

test("the epic sees the active run of a sub-task after the prefix is renamed", async () => {
  const h = await activate();
  const { epic, children } = await seedEpic(h, { children: 2 });
  expect((await cli(h, ["start", epic])).exitCode).toBe(0);
  const started = await start(h, children[0]!);
  expect(started.isError).toBe(false);
  const { runId } = JSON.parse(started.text) as { runId: string };
  await renamePrefix(h, "OR", "ZZ");
  const next = await tool(h, "orch_next_task", { epicKey: "ZZ-1" });
  expect(next.isError).toBe(false);
  expect(JSON.parse(next.text).next).toMatchObject({ key: "ZZ-2", activeRunId: runId });
});

test("two parallel starts for the old and the new key create one run", async () => {
  const h = await activate();
  await launch(h);
  await moveToNew(h);
  const second = await secondManager(h, "NEW-1");
  h.sdk.stub("environments.experimental_create", async () => {
    await tick();
    return { id: "env-1", path: envDir, branchName: "bb/orch/NEW-1", hostId: "host-1", status: "ready" };
  });
  const results = await Promise.all([start(h, "OR-1"), start(h, "NEW-1", second)]);
  expect(results.filter((result) => !result.isError)).toHaveLength(1);
  const refused = results.find((result) => result.isError)!;
  expect(refused.text).toMatch(/already has a run starting|already has an active run/);
  expect(runCreates(h)).toHaveLength(1);
  expect((await runs(h)).filter((run) => run.status === "active")).toHaveLength(1);
});

test("a run keeps its checkout and artifact paths after the task moves to another bb project", async () => {
  const h = await activate();
  const { runId } = await startRun(h, "implement");
  await driveToWorker(h, runId);
  await moveToNew(h);
  const creates = runCreates(h).length;
  const worker = await tool(h, "orch_spawn_role", { runId, role: "worker" });
  expect(worker.isError).toBe(false);
  const call = h.inspection.sdk.callsTo("threads.spawn").at(-1)![0] as any;
  expect(call.projectId).toBe("proj_linked");
  expect(call.environment).toEqual({ type: "reuse", environmentId: "env-orch/OR-1" });
  expect(call.prompt).toContain("docs/orch/OR-1/work.md");
  expect(call.prompt).toContain("NEW-1");
  expect(runCreates(h)).toHaveLength(creates);
  expect(JSON.stringify(h.inspection.sdk.callsTo("threads.spawn"))).not.toContain(OTHER);
});

test("the report comment and the in_review status land on the moved task by id", async () => {
  const h = await activate();
  const { runId } = await startRun(h);
  await renamePrefix(h, "OR", "ZZ");
  const scout = await spawnRole(h, runId, "scout");
  expect((await reportRole(h, scout, "scout")).isError).toBe(false);
  expect((await tool(h, "orch_finish", { runId, status: "done" })).isError).toBe(false);
  expect((await taskByKey(h, "ZZ-1")).status).toBe("in_review");
  expect((await allComments(h, "ZZ-1")).join("\n")).toContain("scout · attempt 1");
});

test("a blocked run comments on the moved task", async () => {
  const h = await activate();
  const { runId } = await startRun(h);
  await renamePrefix(h, "OR", "ZZ");
  const cards = ((await h.callRpc("attention")) as { needsYou: number }).needsYou;
  expect((await tool(h, "orch_finish", { runId, status: "blocked", reason: "stuck" })).isError).toBe(false);
  expect((await allComments(h, "ZZ-1")).join("\n")).toContain("Run blocked");
  expect(((await h.callRpc("attention")) as { needsYou: number }).needsYou).toBe(cards + 1);
});

async function vanish(h: Harness, key = "OR-1") {
  const { id } = await taskByKey(h, key);
  await h.callRpc("deleteTask", { taskId: id });
}

test("a vanished task gives an explainable refusal, not a crash", async () => {
  const h = await activate();
  const { runId } = await startRun(h);
  await vanish(h);
  const spawn = await tool(h, "orch_spawn_role", { runId, role: "scout" });
  expect(spawn.isError).toBe(true);
  expect(spawn.text).toContain(runId);
  expect(spawn.text).toContain("OR-1");
  expect(spawn.text).toContain("no longer exists");
  expect(spawn.text).toContain("orch_finish");
  expect(spawn.text).toContain("blocked");
});

test("a vanished task refuses done but lets the Manager block the run", async () => {
  const h = await activate();
  const { runId } = await startRun(h);
  const scout = await spawnRole(h, runId, "scout");
  expect((await reportRole(h, scout, "scout")).isError).toBe(false);
  await vanish(h);
  const cards = ((await h.callRpc("attention")) as { needsYou: number }).needsYou;
  const done = await tool(h, "orch_finish", { runId, status: "done" });
  expect(done.isError).toBe(true);
  expect(done.text).toContain("no longer exists");
  expect(await getRun(h, runId)).toMatchObject({ status: "active" });
  const blocked = await tool(h, "orch_finish", { runId, status: "blocked", reason: "the task was deleted" });
  expect(blocked.isError).toBe(false);
  const run = await getRun(h, runId);
  expect(run.status).toBe("blocked");
  expect(run.events.map((event: { kind: string }) => event.kind)).toContain("task_missing");
  expect(((await h.callRpc("attention")) as { needsYou: number }).needsYou).toBe(cards + 1);
});

test("a report of a vanished task is accepted and says the task is gone", async () => {
  const h = await activate();
  const { runId } = await startRun(h);
  const scout = await spawnRole(h, runId, "scout");
  await vanish(h);
  const reported = await reportRole(h, scout, "scout");
  expect(reported.isError).toBe(false);
  expect(JSON.parse(reported.text).problems.join("\n")).toMatch(/no longer exists/);
  expect((await getRun(h, runId)).steps[0]).toMatchObject({ status: "reported" });
});

test("a merged PR of a vanished task finishes the run", async () => {
  const h = await activate();
  const { runId } = await startRun(h, "oneshot");
  await driveTo(h, runId, "watcher");
  await spawnRole(h, runId, "watcher");
  await vanish(h);
  gh.pr({ state: "MERGED", mergedAt: "2026-12-09T12:00:00Z" });
  await pass(h);
  const run = await getRun(h, runId);
  expect(run).toMatchObject({ status: "done" });
  const kinds = run.events.map((event: { kind: string }) => event.kind);
  expect(kinds).toContain("task_missing");
  expect(kinds).not.toContain("merge_finish_failed");
  const sent = JSON.stringify(h.inspection.sdk.callsTo("threads.send"));
  expect(sent).toContain(PR_URL);
});

test("a new run starts after the first one is done", async () => {
  const h = await activate();
  const { runId } = await startRun(h);
  const scout = await spawnRole(h, runId, "scout");
  expect((await reportRole(h, scout, "scout")).isError).toBe(false);
  expect((await tool(h, "orch_finish", { runId, status: "done" })).isError).toBe(false);
  await moveToNew(h);
  const again = await start(h, "NEW-1");
  expect(again.isError).toBe(false);
  expect(JSON.parse(again.text).runId).not.toBe(runId);
  expect(runCreates(h).map((create) => create.name)).toEqual(["orch/OR-1", "orch/NEW-1"]);
  const listed = await runs(h);
  expect(listed.filter((run) => run.status === "active")).toHaveLength(1);
  expect(listed.filter((run) => run.status === "done")).toHaveLength(1);
});

test("a new run starts after the first one is blocked", async () => {
  const h = await activate();
  const { runId } = await startRun(h);
  expect((await tool(h, "orch_finish", { runId, status: "blocked", reason: "stuck" })).isError).toBe(false);
  await moveToNew(h);
  const again = await start(h, "NEW-1");
  expect(again.isError).toBe(false);
  const listed = await runs(h);
  expect(listed.filter((run) => run.status === "active")).toHaveLength(1);
  expect(listed.filter((run) => run.status === "blocked")).toHaveLength(1);
});

test("bb orchestrator start refuses a task with an active run for the old and the new key", async () => {
  const h = await activate();
  await launch(h);
  const { runId } = JSON.parse((await start(h, "OR-1")).text) as { runId: string };
  await moveToNew(h);
  const managers = () =>
    h.inspection.sdk.callsTo("environments.experimental_create").filter((call) => (call[0] as any).name.startsWith("orch-manager/")).length;
  const before = { managers: managers(), spawns: spawns(h), creates: runCreates(h).length };
  for (const key of ["NEW-1", "OR-1"]) {
    const refused = await cli(h, ["start", key]);
    expect(refused.exitCode, key).not.toBe(0);
    expect(refused.stderr).toContain("already has an active run");
    expect(refused.stderr).toContain(runId);
  }
  expect({ managers: managers(), spawns: spawns(h), creates: runCreates(h).length }).toEqual(before);
});

test("a replaced Manager keeps the task identity after the prefix is renamed", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now());
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const lostAt = Date.now();
  h.sdk.stub("threads.events.list", () => []);
  h.sdk.stub("threads.interactions.list", () => []);
  h.sdk.stub("threads.get", ({ threadId }: { threadId: string }) =>
    makeThreadResponse({
      id: threadId,
      status: threadId === "thr-1" ? "error" : "active",
      updatedAt: threadId === "thr-1" ? lostAt : Date.now(),
      parentThreadId: "launcher",
    }),
  );
  vi.setSystemTime(Date.now() + MANAGER_GRACE_MS + 60_000);
  await h.runSchedule("orch-sweep");
  expect(await getRun(h, runId)).toMatchObject({ managerThreadId: "thr-2" });
  await renamePrefix(h, "OR", "ZZ");
  const read = await tool(h, "orch_get_task", { taskKey: "ZZ-1" }, { threadId: "thr-2", projectId: "proj_launcher" });
  expect(read.isError).toBe(false);
  expect(JSON.parse(read.text)).toMatchObject({ key: "ZZ-1" });
  expect((await transition(h, runId, "done")).isError).toBe(true);
});
