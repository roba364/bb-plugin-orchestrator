import { expect, test, vi } from "vitest";

import plugin from "../server";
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

useEngineHarness();

const START = new Date("2026-12-10T10:00:00Z").getTime();
const MINUTE = 60_000;

function clock() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
}

function advance(ms: number) {
  vi.setSystemTime(Date.now() + ms);
}

function managerLine(input: unknown): string {
  const request = input as { threadId: string; input: { text: string }[] };
  return `${request.threadId}\n${request.input.map((part) => part.text).join("")}`;
}

function brokenLink(harness: Harness, message = "temporarily unavailable") {
  const received: string[] = [];
  harness.sdk.stub("threads.send", (input: unknown) => {
    received.push(managerLine(input));
    throw new Error(message);
  });
  return received;
}

function workingLink(harness: Harness) {
  const received: string[] = [];
  harness.sdk.stub("threads.send", (input: unknown) => {
    received.push(managerLine(input));
    return {};
  });
  return received;
}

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
