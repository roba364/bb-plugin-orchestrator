import { expect, test, vi } from "vitest";

import plugin from "../server";
import { HANDOFF_BACKOFF_MS, MAX_HANDOFF_ATTEMPTS } from "../engine/handoff";
import {
  activate,
  adopt,
  allComments,
  getRun,
  reportRole,
  settle,
  spawnRole,
  startRun,
  stubSdk,
  tick,
  tool,
  transition,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { advance, brokenLink, clock, MINUTE, needsYouCount, stallDelivery, workingLink } from "./support/handoff";

useEngineHarness();

async function kinds(harness: Harness, runId: string): Promise<string[]> {
  return (await getRun(harness, runId)).events.map((event: { kind: string }) => event.kind);
}

test("a report whose delivery failed reaches the Manager when the connection is back", async () => {
  clock();
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  brokenLink(h);
  const reported = await reportRole(h, scout, "scout");
  expect(reported.isError).toBe(false);
  let run = await getRun(h, runId);
  expect(run.steps[0].status).toBe("reported");
  expect(await kinds(h, runId)).toContain("manager_notify_failed");
  expect(run.delivery).toMatchObject({ state: "retrying", attempts: 1, lastError: "temporarily unavailable" });
  const received = workingLink(h);
  advance(2 * MINUTE);
  await h.runSchedule("orch-sweep");
  expect(received).toHaveLength(1);
  expect(received[0]).toContain("thr-1");
  expect(received[0]).toContain("[orchestrator] OR-1 · scout reported ok");
  expect(received[0]).toContain("scout done");
  expect(received[0]).toContain("docs/orch/OR-1/research.md");
  expect(received[0]).toContain("Allowed next:");
  run = await getRun(h, runId);
  expect(run.delivery.state).toBe("ok");
  expect(await kinds(h, runId)).toContain("handoff_delivered");
  const finished = await tool(h, "orch_finish", { runId, status: "done" });
  expect(finished.isError).toBe(false);
  expect((await getRun(h, runId)).status).toBe("done");
});

test("a failed step whose delivery failed reaches the Manager too", async () => {
  clock();
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  brokenLink(h);
  await settle(h, scout, "failed", "boom");
  expect((await getRun(h, runId)).steps[0].status).toBe("failed");
  expect(await kinds(h, runId)).toContain("manager_notify_failed");
  const received = workingLink(h);
  advance(2 * MINUTE);
  await h.runSchedule("orch-sweep");
  expect(received).toHaveLength(1);
  expect(received[0]).toContain("scout ended without a report");
  expect(received[0]).toMatch(/rework 1 of \d+/);
  expect((await getRun(h, runId)).delivery.state).toBe("ok");
  expect(await allComments(h)).toHaveLength(1);
});

async function reloadHost(harness: Harness) {
  const next = await harness.lifecycle.reload(plugin);
  adopt(next);
  stubSdk(next.harness, 50);
  return next.harness;
}

test("a report accepted before a reload is delivered by the sweep after it", async () => {
  clock();
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  brokenLink(h);
  expect((await reportRole(h, scout, "scout")).isError).toBe(false);
  const next = await reloadHost(h);
  const received = workingLink(next);
  advance(2 * MINUTE);
  await next.runService("orch-reconcile").done;
  await next.runSchedule("orch-sweep");
  expect(received).toHaveLength(1);
  expect(received[0]).toContain("scout reported ok");
  expect(await getRun(next, runId)).toMatchObject({ status: "active", steps: [{ status: "reported" }], delivery: { state: "ok" } });
});

test("a report accepted before a reload is delivered also when the plugin died before the send returned", async () => {
  clock();
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  let reached = false;
  h.sdk.stub("threads.send", () => {
    reached = true;
    return new Promise(() => {});
  });
  void reportRole(h, scout, "scout");
  while (!reached) await tick();
  const next = await reloadHost(h);
  const received = workingLink(next);
  await next.runService("orch-reconcile").done;
  await next.runSchedule("orch-sweep");
  expect(received).toHaveLength(1);
  expect(received[0]).toContain("scout reported ok");
  expect((await getRun(next, runId)).steps).toHaveLength(1);
});

test("a handoff is not delivered after the Manager moved on", async () => {
  clock();
  const h = await activate();
  const { runId } = await startRun(h, "implement");
  const scout = await spawnRole(h, runId, "scout");
  brokenLink(h);
  expect((await reportRole(h, scout, "scout")).isError).toBe(false);
  expect((await transition(h, runId, "planner")).isError).toBe(false);
  const received = workingLink(h);
  advance(2 * MINUTE);
  await h.runSchedule("orch-sweep");
  expect(received).toHaveLength(0);
  const run = await getRun(h, runId);
  expect(run.events.map((event: { kind: string }) => event.kind)).toContain("handoff_superseded");
  expect(run.delivery.state).toBe("ok");
});

test("a redelivered handoff adds no task comment and does not start a step twice", async () => {
  clock();
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  brokenLink(h);
  expect((await reportRole(h, scout, "scout")).isError).toBe(false);
  const received = workingLink(h);
  advance(2 * MINUTE);
  await h.runSchedule("orch-sweep");
  await h.runSchedule("orch-sweep");
  const next = await reloadHost(h);
  await next.runService("orch-reconcile").done;
  await next.runSchedule("orch-sweep");
  expect(received).toHaveLength(1);
  const reported = (await allComments(next)).filter((body) => body.startsWith("**scout · attempt 1"));
  expect(reported).toHaveLength(1);
  const spawns = next.inspection.sdk.callsTo("threads.spawn").length;
  const again = await tool(next, "orch_spawn_role", { runId, role: "scout" });
  expect(again.isError).toBe(true);
  expect((await getRun(next, runId)).steps).toHaveLength(1);
  expect(next.inspection.sdk.callsTo("threads.spawn")).toHaveLength(spawns);
});

test("two sweeps in a row send one message", async () => {
  clock();
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  brokenLink(h);
  expect((await reportRole(h, scout, "scout")).isError).toBe(false);
  const received = workingLink(h);
  advance(2 * MINUTE);
  await Promise.all([h.runSchedule("orch-sweep"), h.runSchedule("orch-sweep")]);
  expect(received).toHaveLength(1);
});

test("an undeliverable handoff stops after the retry limit and shows the reason and one action", async () => {
  clock();
  const h = await activate();
  const before = await needsYouCount(h);
  const { runId, received } = await stallDelivery(h);
  expect(received).toHaveLength(MAX_HANDOFF_ATTEMPTS);
  const run = await getRun(h, runId);
  expect(run.delivery).toEqual({
    state: "stalled",
    attempts: 5,
    lastError: "temporarily unavailable",
    nextAttemptAt: null,
    ownerAction: expect.any(String),
  });
  expect(run.delivery.ownerAction).not.toContain("\n");
  expect(run.attention).toMatchObject({
    kind: "delivery_stalled",
    reason: expect.stringContaining("temporarily unavailable"),
    action: run.delivery.ownerAction,
  });
  expect(run.events.map((event: { kind: string }) => event.kind)).toContain("delivery_stalled");
  const list = (await h.callRpc("orchListRuns", {})) as { runs: { id: string; needsAttention: boolean }[] };
  expect(list.runs.find((entry) => entry.id === runId)!.needsAttention).toBe(true);
  expect(await needsYouCount(h)).toBe(before + 1);
  const board = (await h.callRpc("board")) as { cards: { lane: string; question?: { question: string } }[] };
  const cards = board.cards.filter((card) => card.lane === "needs_you" && card.question?.question.includes(runId.slice(0, 8)));
  expect(cards).toHaveLength(1);
  expect(cards[0]!.question!.question).toContain("temporarily unavailable");
  expect(cards[0]!.question!.question).toContain(run.delivery.ownerAction);
  advance(HANDOFF_BACKOFF_MS.at(-1)! * 4);
  await h.runSchedule("orch-sweep");
  expect(received).toHaveLength(MAX_HANDOFF_ATTEMPTS);
  expect(await needsYouCount(h)).toBe(before + 1);
});

test("orchResumeRun restarts delivery", async () => {
  clock();
  const h = await activate();
  const { runId } = await stallDelivery(h);
  const before = await needsYouCount(h);
  const received = workingLink(h);
  expect(await h.callRpc("orchResumeRun", { runId })).toEqual({ ok: true, reason: null });
  expect(received).toHaveLength(1);
  expect(received[0]).toContain("scout reported ok");
  const run = await getRun(h, runId);
  expect(run.attention).toBeNull();
  expect(run.delivery.state).toBe("ok");
  expect(await needsYouCount(h)).toBe(before);
  expect(await h.callRpc("orchResumeRun", { runId: "missing" })).toMatchObject({ ok: false });
});
