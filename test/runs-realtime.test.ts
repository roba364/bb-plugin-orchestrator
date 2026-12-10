import { expect, test, vi } from "vitest";

import {
  activate,
  driveToWorker,
  getRun,
  host,
  reportRole,
  roleCtx,
  settle,
  spawnRole,
  startRun,
  tool,
  transition,
  useEngineHarness,
  writeArtifact,
  type Harness,
} from "./support/engine-harness";
import { stubUsage, usageRow } from "./support/usage";

useEngineHarness();

const CHANNEL = "orch-runs";

function signals(harness: Harness) {
  return harness.inspection.realtimeSignals.filter((signal) => signal.channel === CHANNEL).map((signal) => signal.payload);
}

test("every journal event is published once", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveToWorker(harness, runId);
  const worker = await spawnRole(harness, runId, "worker");
  writeArtifact("worker", "# Work\n\nDone.\n");
  expect((await tool(harness, "orch_report", { verdict: { status: "ok", summary: "done" } }, roleCtx(worker))).isError).toBe(false);
  expect((await transition(harness, runId, "reviewer")).isError).toBe(false);
  const reviewer = await spawnRole(harness, runId, "reviewer");
  expect(
    (await reportRole(harness, reviewer, "reviewer", { status: "rework", summary: "again", findings: ["f"] })).isError,
  ).toBe(false);
  expect((await transition(harness, runId, "worker", "fix it")).isError).toBe(false);
  const retry = await spawnRole(harness, runId, "worker");
  await settle(harness, retry, "idle");
  expect((await tool(harness, "orch_finish", { runId, status: "blocked", reason: "stop" })).isError).toBe(false);
  const run = await getRun(harness, runId);
  expect(run.events.length).toBeGreaterThan(8);
  expect(signals(harness)).toEqual(run.events.map((event: any) => ({ runId, eventId: event.id, kind: event.kind })));
});

test("a repeated thread.idle publishes nothing new", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId } = await startRun(harness, "research");
  const scout = await spawnRole(harness, runId, "scout");
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  rows[scout] = [usageRow(scout, { inputTokens: 1, outputTokens: 2, cachedInputTokens: 3 })];
  await settle(harness, scout, "idle");
  const once = signals(harness).length;
  const events = (await getRun(harness, runId)).events.length;
  await settle(harness, scout, "idle");
  expect(signals(harness)).toHaveLength(once);
  expect((await getRun(harness, runId)).events).toHaveLength(events);
});

test("usage_recorded is published when usage arrives", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId } = await startRun(harness, "research");
  const scout = await spawnRole(harness, runId, "scout");
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  const before = signals(harness).length;
  rows[scout] = [usageRow(scout, { inputTokens: 1, outputTokens: 2, cachedInputTokens: 3 })];
  await settle(harness, scout, "idle");
  const fresh = signals(harness).slice(before);
  expect(fresh).toEqual([{ runId, eventId: expect.any(Number), kind: "usage_recorded" }]);
});

test("a throwing realtime publish does not break the engine or lose the event", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "research");
  const scout = await spawnRole(harness, runId, "scout");
  const publish = vi.spyOn(host!.bb.realtime, "publish").mockImplementation(() => {
    throw new Error("realtime down");
  });
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  expect(publish).toHaveBeenCalled();
  const run = await getRun(harness, runId);
  expect(run.steps[0]).toMatchObject({ status: "reported" });
  expect(run.events.map((event: any) => event.kind)).toContain("step_reported");
});
