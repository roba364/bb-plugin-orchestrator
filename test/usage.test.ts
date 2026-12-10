import { expect, test } from "vitest";

import {
  activate,
  driveTo,
  getRun,
  reportRole,
  settle,
  spawnRole,
  startRun,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

type Total = { inputTokens: number; outputTokens: number; cachedInputTokens: number };

function usageRow(threadId: string, total: Total, seq = 1) {
  const full = { ...total, reasoningOutputTokens: 0, totalTokens: total.inputTokens + total.outputTokens + total.cachedInputTokens };
  return {
    id: `evt-${threadId}-${seq}`,
    scope: { kind: "turn", turnId: "t" },
    threadId,
    seq,
    createdAt: "2026-12-10T10:00:00Z",
    type: "thread/tokenUsage/updated",
    data: { tokenUsage: { total: full, last: full, modelContextWindow: 1000000 } },
  };
}

function stubUsage(harness: Harness) {
  const rows: Record<string, unknown[]> = {};
  harness.sdk.stub("threads.events.list", ({ threadId }: { threadId: string }) => rows[threadId] ?? []);
  return rows;
}

const stepOf = (run: any, role: string, attempt = 1) =>
  run.steps.find((step: any) => step.role === role && step.attempt === attempt);
const usageEvents = (run: any) => run.events.filter((event: any) => event.kind === "usage_recorded");
const REAL: Total = { inputTokens: 16, outputTokens: 3249, cachedInputTokens: 475103 };

async function scoutRun(harness: Harness) {
  const { runId } = await startRun(harness, "research");
  const scout = await spawnRole(harness, runId, "scout");
  return { runId, scout };
}

test("non-zero usage lands on the attempt of the thread", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId, scout } = await scoutRun(harness);
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  rows[scout] = [usageRow(scout, REAL)];
  await settle(harness, scout, "idle");
  const run = await getRun(harness, runId);
  expect(stepOf(run, "scout").usage).toMatchObject({ inputTokens: 16, outputTokens: 3249, cachedInputTokens: 475103 });
  expect(run.usage).toEqual({ inputTokens: 16, outputTokens: 3249, cachedInputTokens: 475103, knownSteps: 1, unknownSteps: 0 });
  expect(usageEvents(run)).toHaveLength(1);
});

test("usage arriving after the report is recorded on the reported step", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId, scout } = await scoutRun(harness);
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  expect(stepOf(await getRun(harness, runId), "scout")).toMatchObject({ status: "reported", usage: null });
  rows[scout] = [usageRow(scout, REAL)];
  await settle(harness, scout, "idle");
  expect(stepOf(await getRun(harness, runId), "scout")).toMatchObject({ status: "reported", usage: { outputTokens: 3249 } });
});

test("no usage data is unknown, not zero", async () => {
  const harness = await activate();
  const { runId, scout } = await scoutRun(harness);
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  await settle(harness, scout, "idle");
  harness.sdk.stub("threads.events.list", () => []);
  await settle(harness, scout, "idle");
  harness.sdk.stub("threads.events.list", () => {
    throw new Error("sdk down");
  });
  await settle(harness, scout, "idle");
  harness.sdk.stub("threads.events.list", () => [
    { ...usageRow(scout, REAL), data: { tokenUsage: { total: { inputTokens: "many" } } } },
  ]);
  await settle(harness, scout, "idle");
  const run = await getRun(harness, runId);
  expect(stepOf(run, "scout").usage).toBeNull();
  expect(run.usage).toEqual({ inputTokens: null, outputTokens: null, cachedInputTokens: null, knownSteps: 0, unknownSteps: 1 });
  expect(usageEvents(run)).toHaveLength(0);
});

test("real zeros are zeros", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId, scout } = await scoutRun(harness);
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  rows[scout] = [usageRow(scout, { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 })];
  await settle(harness, scout, "idle");
  const run = await getRun(harness, runId);
  expect(stepOf(run, "scout").usage).toMatchObject({ inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 });
  expect(run.usage).toMatchObject({ inputTokens: 0, knownSteps: 1, unknownSteps: 0 });
});

test("a redelivered idle does not count twice", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId, scout } = await scoutRun(harness);
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  rows[scout] = [usageRow(scout, REAL)];
  await settle(harness, scout, "idle");
  await settle(harness, scout, "idle");
  await harness.runService("orch-reconcile").done;
  const run = await getRun(harness, runId);
  expect(run.usage).toMatchObject({ inputTokens: 16, outputTokens: 3249, cachedInputTokens: 475103 });
  expect(usageEvents(run)).toHaveLength(1);
});

test("growing totals replace, they do not add", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId, scout } = await scoutRun(harness);
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  rows[scout] = [usageRow(scout, { inputTokens: 100, outputTokens: 10, cachedInputTokens: 0 })];
  await settle(harness, scout, "idle");
  rows[scout] = [usageRow(scout, { inputTokens: 250, outputTokens: 30, cachedInputTokens: 5 }, 2)];
  await settle(harness, scout, "idle");
  const run = await getRun(harness, runId);
  expect(stepOf(run, "scout").usage).toMatchObject({ inputTokens: 250, outputTokens: 30, cachedInputTokens: 5 });
  expect(usageEvents(run)).toHaveLength(2);
});

test("attempts are attributed separately", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId, scout: first } = await scoutRun(harness);
  rows[first] = [usageRow(first, { inputTokens: 10, outputTokens: 20, cachedInputTokens: 30 })];
  await settle(harness, first, "failed");
  const second = await spawnRole(harness, runId, "scout");
  expect((await reportRole(harness, second, "scout")).isError).toBe(false);
  rows[second] = [usageRow(second, { inputTokens: 1, outputTokens: 2, cachedInputTokens: 3 })];
  await settle(harness, second, "idle");
  const run = await getRun(harness, runId);
  expect(stepOf(run, "scout", 1)).toMatchObject({ status: "failed", usage: { inputTokens: 10, outputTokens: 20 } });
  expect(stepOf(run, "scout", 2).usage).toMatchObject({ inputTokens: 1, outputTokens: 2, cachedInputTokens: 3 });
  expect(run.usage).toEqual({ inputTokens: 11, outputTokens: 22, cachedInputTokens: 33, knownSteps: 2, unknownSteps: 0 });
});

test("a long-lived watcher keeps refreshing on idle", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "watcher");
  const watcher = await spawnRole(harness, runId, "watcher");
  rows[watcher] = [usageRow(watcher, { inputTokens: 100, outputTokens: 10, cachedInputTokens: 0 })];
  await settle(harness, watcher, "idle");
  rows[watcher] = [usageRow(watcher, { inputTokens: 250, outputTokens: 40, cachedInputTokens: 0 }, 2)];
  await settle(harness, watcher, "idle");
  const step = stepOf(await getRun(harness, runId), "watcher");
  expect(step).toMatchObject({ status: "running", usage: { inputTokens: 250, outputTokens: 40 } });
});

test("reconcile backfills usage missed while the plugin was down", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId, scout } = await scoutRun(harness);
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  expect(stepOf(await getRun(harness, runId), "scout").usage).toBeNull();
  rows[scout] = [usageRow(scout, REAL)];
  await harness.runService("orch-reconcile").done;
  const run = await getRun(harness, runId);
  expect(stepOf(run, "scout").usage).toMatchObject({ outputTokens: 3249 });
  expect(usageEvents(run)).toHaveLength(1);
});

test("usage and role settings are exposed per step for retro and model comparison", async () => {
  const harness = await activate();
  const rows = stubUsage(harness);
  const { runId, scout } = await scoutRun(harness);
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  rows[scout] = [usageRow(scout, REAL)];
  await settle(harness, scout, "idle");
  const step = stepOf(await getRun(harness, runId), "scout");
  expect(step.usage).toMatchObject({ inputTokens: 16, outputTokens: 3249, cachedInputTokens: 475103 });
  expect(step.usage.readAt).toEqual(expect.any(Number));
  expect(step.settings).toEqual({ provider: "claude-code", model: expect.any(String), reasoning: expect.any(String) });
});
