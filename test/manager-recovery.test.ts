import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { expect, test } from "vitest";

import { HANDOFF_BACKOFF_MS } from "../engine/handoff";
import { MANAGER_GRACE_MS, MANAGER_IDLE_GRACE_MS, MAX_MANAGER_RECOVERIES } from "../engine/manager-recovery";
import {
  activate,
  driveTo,
  getRun,
  LAUNCHER_PROJECT,
  reportRole,
  seedEpic,
  settle,
  spawnRole,
  startRun,
  tool,
  transition,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { advance, brokenLink, clock, MINUTE, needsYouCount, workingLink } from "./support/handoff";

useEngineHarness();

type Managed = { status: string; updatedAt: number; missing?: boolean; unreadable?: boolean };

function wire(h: Harness) {
  const threads = new Map<string, Managed>();
  const interrupted = new Map<string, number>();
  const questions = new Set<string>();
  const flags = { eventsFail: false, spawnFail: false };
  h.sdk.stub("threads.get", ({ threadId }: { threadId: string }) => {
    const known = threads.get(threadId);
    if (known?.missing) throw Object.assign(new Error("not found"), { status: 404 });
    if (known?.unreadable) throw new Error("host unavailable");
    return makeThreadResponse({
      id: threadId,
      status: (known?.status ?? "active") as never,
      updatedAt: known?.updatedAt ?? Date.now(),
      parentThreadId: "launcher",
    });
  });
  h.sdk.stub("threads.events.list", ({ threadId, types }: { threadId: string; types?: string[] }) => {
    if (flags.eventsFail) throw new Error("events unavailable");
    const at = interrupted.get(threadId);
    return at !== undefined && types?.includes("system/thread/interrupted")
      ? [{ type: "system/thread/interrupted", createdAt: at, seq: 1, id: "e1", threadId, scope: "thread", data: {} }]
      : [];
  });
  h.sdk.stub("threads.interactions.list", ({ threadId }: { threadId: string }) =>
    questions.has(threadId) ? [{ id: "q1", createdAt: Date.now() }] : [],
  );
  const original = h.inspection.sdk;
  void original;
  return {
    flags,
    lose(threadId: string, extra: Partial<Managed> = {}) {
      threads.set(threadId, { status: "error", updatedAt: Date.now(), ...extra });
    },
    interrupt(threadId: string) {
      interrupted.set(threadId, Date.now() + 1);
    },
    ask(threadId: string) {
      questions.add(threadId);
    },
  };
}

function managerSpawns(h: Harness) {
  return h.inspection.sdk
    .callsTo("threads.spawn")
    .map((call) => call[0] as { prompt: string; parentThreadId?: string; pluginMetadata: Record<string, string> })
    .filter((input) => input.pluginMetadata.role === "manager");
}

async function kinds(h: Harness, runId: string): Promise<string[]> {
  return (await getRun(h, runId)).events.map((event: { kind: string }) => event.kind);
}

async function expectUntouched(h: Harness, runId: string) {
  expect(managerSpawns(h)).toHaveLength(1);
  const run = await getRun(h, runId);
  expect(run).toMatchObject({ status: "active", managerThreadId: "thr-1" });
  return run;
}

const as = (threadId: string) => ({ threadId, projectId: LAUNCHER_PROJECT });

test("a Manager that failed before the first role is replaced and the run continues", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  world.lose("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await settle(h, "thr-1", "failed", "provider unavailable", { parentThreadId: "launcher" });
  await h.runService("orch-reconcile").done;
  const spawns = managerSpawns(h);
  expect(spawns).toHaveLength(2);
  expect(spawns[1]!.prompt).toContain(runId);
  expect(spawns[1]!.prompt).toContain("OR-1");
  expect(spawns[1]!.prompt).toContain("state: scout");
  expect(spawns[1]!.prompt).toContain("Do not call orch_start_run");
  expect(spawns[1]!.parentThreadId).toBe("launcher");
  const run = await getRun(h, runId);
  expect(run).toMatchObject({ id: runId, status: "active", managerThreadId: "thr-2" });
  const seen = await kinds(h, runId);
  expect(seen).toEqual(expect.arrayContaining(["manager_failed_seen", "manager_recovery_started", "manager_replaced"]));
  const next = await tool(h, "orch_spawn_role", { runId, role: "scout" }, as("thr-2"));
  expect(next.isError).toBe(false);
  const old = await tool(h, "orch_spawn_role", { runId, role: "scout" }, as("thr-1"));
  expect(old.isError).toBe(true);
  expect(old.text).toContain("this thread is not the Manager of that run");
});

test("a Manager that failed in the pause between a transition and the next spawn is replaced", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "implement");
  const scout = await spawnRole(h, runId, "scout");
  expect((await reportRole(h, scout, "scout")).isError).toBe(false);
  expect((await transition(h, runId, "planner")).isError).toBe(false);
  world.lose("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  const spawns = managerSpawns(h);
  expect(spawns).toHaveLength(2);
  expect(spawns[1]!.prompt).toContain("state: planner");
  expect(spawns[1]!.prompt).toContain("scout");
  expect(spawns[1]!.prompt).not.toContain("planner attempt");
  await h.runSchedule("orch-sweep");
  expect(managerSpawns(h)).toHaveLength(2);
});

test("a Manager that failed after an accepted report gets the pending message on its replacement once", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  brokenLink(h);
  expect((await reportRole(h, scout, "scout")).isError).toBe(false);
  world.lose("thr-1");
  const received = workingLink(h);
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  await h.runSchedule("orch-sweep");
  expect(received).toHaveLength(1);
  expect(received[0]).toContain("thr-3");
  expect(received[0]).toContain("scout reported ok");
  expect((await getRun(h, runId)).delivery.state).toBe("ok");
});

test("the failure inside the grace window is left alone", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  world.lose("thr-1");
  advance(MANAGER_GRACE_MS - MINUTE);
  await h.runSchedule("orch-sweep");
  await expectUntouched(h, runId);
  advance(2 * MINUTE);
  await h.runSchedule("orch-sweep");
  expect(managerSpawns(h)).toHaveLength(2);
});

test("recovery stops after MAX_MANAGER_RECOVERIES and asks the owner", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  const before = await needsYouCount(h);
  let current = "thr-1";
  for (let round = 0; round < MAX_MANAGER_RECOVERIES; round += 1) {
    world.lose(current);
    advance(MANAGER_GRACE_MS + MINUTE);
    await h.runSchedule("orch-sweep");
    current = (await getRun(h, runId)).managerThreadId;
  }
  expect(managerSpawns(h)).toHaveLength(1 + MAX_MANAGER_RECOVERIES);
  world.lose(current);
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  await h.runSchedule("orch-sweep");
  expect(managerSpawns(h)).toHaveLength(1 + MAX_MANAGER_RECOVERIES);
  const run = await getRun(h, runId);
  expect(run.status).toBe("active");
  expect(run.attention).toMatchObject({ kind: "manager_lost", reason: expect.any(String), action: expect.any(String) });
  expect(run.recovery).toEqual({ count: MAX_MANAGER_RECOVERIES, max: MAX_MANAGER_RECOVERIES });
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await h.callRpc("orchResumeRun", { runId })).toEqual({ ok: true, reason: null });
  expect(managerSpawns(h)).toHaveLength(2 + MAX_MANAGER_RECOVERIES);
  const resumed = await getRun(h, runId);
  expect(resumed.recovery.count).toBe(1);
  expect(resumed.attention).toBeNull();
});

test("there is one acting Manager", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "implement");
  const scout = await spawnRole(h, runId, "scout");
  await reportRole(h, scout, "scout");
  world.lose("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  const old = await tool(h, "orch_transition", { runId, to: "planner" }, as("thr-1"));
  expect(old.isError).toBe(true);
  expect(old.text).toContain("not the Manager");
  const fresh = await tool(h, "orch_transition", { runId, to: "planner" }, as("thr-3"));
  expect(fresh.isError).toBe(false);
});

test("a replaced Manager is refused by every Manager tool", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  world.lose("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  const calls: [string, unknown][] = [
    ["orch_start_run", { taskKey: "OR-1", chain: "research", reason: "again" }],
    ["orch_next_task", { epicKey: "OR-1" }],
    ["orch_get_task", { taskKey: "OR-1" }],
    ["orch_record_decisions", { taskKey: "OR-1", decisions: "x" }],
    ["orch_spawn_role", { runId, role: "scout" }],
    ["orch_transition", { runId, to: "done" }],
    ["orch_finish", { runId, status: "blocked", reason: "x" }],
  ];
  for (const [name, input] of calls) {
    const refused = await tool(h, name, input, as("thr-1"));
    expect(refused.isError, name).toBe(true);
    expect(refused.text, name).toMatch(/not the (epic )?Manager/);
  }
  const record = await tool(h, "orch_record_decisions", { taskKey: "OR-1", decisions: "x" }, as("thr-2"));
  expect(record.isError).toBe(false);
});

test("a replaced epic Manager is refused by the epic tools", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { epic } = await seedEpic(h);
  expect(await h.runCli(["start", epic], { threadId: "launcher", projectId: LAUNCHER_PROJECT })).toMatchObject({ exitCode: 0 });
  const started = await tool(h, "orch_next_task", { epicKey: epic }, as("thr-1"));
  const next = JSON.parse(started.text).next.key as string;
  const run = await tool(h, "orch_start_run", { taskKey: next, chain: "research", reason: "go" }, as("thr-1"));
  expect(run.isError).toBe(false);
  world.lose("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  const nextTask = await tool(h, "orch_next_task", { epicKey: epic }, as("thr-1"));
  expect(nextTask.isError).toBe(true);
  expect(nextTask.text).toContain("not the epic Manager");
  const decisions = await tool(h, "orch_record_decisions", { taskKey: next, decisions: "x" }, as("thr-1"));
  expect(decisions.isError).toBe(true);
  const fresh = await tool(h, "orch_next_task", { epicKey: epic }, as("thr-2"));
  expect(fresh.isError).toBe(false);
});

test("a stalled delivery does not raise a second card while the Manager is lost", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  brokenLink(h);
  await reportRole(h, scout, "scout");
  const before = await needsYouCount(h);
  world.lose("thr-1", { missing: true });
  for (const wait of HANDOFF_BACKOFF_MS) {
    advance(wait);
    await h.runSchedule("orch-sweep");
  }
  const run = await getRun(h, runId);
  expect(run.delivery.state).toBe("stalled");
  expect(run.attention.kind).toBe("manager_lost");
  expect(await needsYouCount(h)).toBe(before + 1);
});

test("a raised Manager attention stops the classification until the owner or the run moves", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  world.lose("thr-1", { missing: true });
  await h.runSchedule("orch-sweep");
  expect((await getRun(h, runId)).attention.kind).toBe("manager_lost");
  const reads = () => h.inspection.sdk.callsTo("threads.get").length;
  const before = reads();
  advance(MINUTE);
  await h.runSchedule("orch-sweep");
  await h.runSchedule("orch-sweep");
  expect(reads()).toBe(before);
  await h.callRpc("orchResumeRun", { runId });
  expect(reads()).toBeGreaterThan(before);
});

test("a replacement that cannot be spawned counts as an attempt", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  world.lose("thr-1");
  h.sdk.stub("threads.spawn", () => {
    throw new Error("provider unavailable");
  });
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  expect((await getRun(h, runId)).recovery.count).toBe(1);
  advance(MINUTE);
  await h.runSchedule("orch-sweep");
  const run = await getRun(h, runId);
  expect(run.recovery.count).toBe(MAX_MANAGER_RECOVERIES);
  expect(run.status).toBe("active");
  expect(run.attention).toMatchObject({ kind: "manager_lost" });
  const attempts = h.inspection.sdk.callsTo("threads.spawn").length;
  advance(MINUTE);
  await h.runSchedule("orch-sweep");
  expect(h.inspection.sdk.callsTo("threads.spawn")).toHaveLength(attempts);
});

test("a user stop does not start recovery", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  world.lose("thr-1");
  world.interrupt("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  expect((await expectUntouched(h, runId)).attention).toBeNull();
});

test("a pending question does not start recovery", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  world.lose("thr-1");
  world.ask("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  expect((await expectUntouched(h, runId)).attention).toBeNull();
});

test("a running role does not start recovery", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  await spawnRole(h, runId, "scout");
  world.lose("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  const run = await expectUntouched(h, runId);
  expect(run.steps).toMatchObject([{ status: "running" }]);
});

test("waiting for the merge does not start recovery", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "oneshot");
  await driveTo(h, runId, "watcher");
  await spawnRole(h, runId, "watcher");
  world.lose("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  const run = await expectUntouched(h, runId);
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "running" });
});

test("an idle Manager gets one owner card and no replacement", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  const before = await needsYouCount(h);
  world.lose("thr-1", { status: "idle" });
  advance(MANAGER_IDLE_GRACE_MS - MINUTE);
  await h.runSchedule("orch-sweep");
  expect(await needsYouCount(h)).toBe(before);
  advance(2 * MINUTE);
  await h.runSchedule("orch-sweep");
  await h.runSchedule("orch-sweep");
  const run = await expectUntouched(h, runId);
  expect(run.attention).toMatchObject({ kind: "manager_idle" });
  expect(await needsYouCount(h)).toBe(before + 1);
});

test("an unreadable Manager state is left alone", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  world.lose("thr-1", { unreadable: true });
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  expect((await expectUntouched(h, runId)).attention).toBeNull();
  world.lose("thr-1");
  world.flags.eventsFail = true;
  await h.runSchedule("orch-sweep");
  expect((await expectUntouched(h, runId)).attention).toBeNull();
});

test("an archived or deleted Manager gets an owner card and no replacement", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  const before = await needsYouCount(h);
  world.lose("thr-1", { missing: true });
  advance(MANAGER_GRACE_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  await h.runSchedule("orch-sweep");
  const run = await expectUntouched(h, runId);
  expect(run.attention).toMatchObject({ kind: "manager_lost" });
  expect(await needsYouCount(h)).toBe(before + 1);
});

test("a Manager failed event and the recovery sweep replace the Manager once", async () => {
  clock();
  const h = await activate();
  const world = wire(h);
  const { runId } = await startRun(h, "research");
  world.lose("thr-1");
  advance(MANAGER_GRACE_MS + MINUTE);
  await Promise.all([
    settle(h, "thr-1", "failed", "provider unavailable", { parentThreadId: "launcher" }),
    h.runSchedule("orch-sweep"),
    h.runSchedule("orch-sweep"),
  ]);
  expect(managerSpawns(h)).toHaveLength(2);
  expect((await getRun(h, runId)).managerThreadId).toBe("thr-2");
});
