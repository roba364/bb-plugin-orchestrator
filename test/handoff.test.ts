import { expect, test, vi } from "vitest";

import {
  activate,
  allComments,
  getRun,
  reportRole,
  settle,
  spawnRole,
  startRun,
  tool,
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
