import { expect, test, vi } from "vitest";

import { activate, allComments, LAUNCHER_PROJECT, seedProject, tool, useEngineHarness, type Harness } from "./support/engine-harness";
import { CARD, enrollRetroThread, insertRun, mergeRun, RETRO_CTX } from "./support/retro-thread";

useEngineHarness();

const HOUR = 3_600_000;
const T0 = Date.parse("2026-12-10T09:00:00Z");
const TIME_CARD = { ...CARD, dedupKey: "pipeline:slow-merge", targetMetric: { metric: "timeToMerge" } };

function at(offsetHours: number) {
  vi.setSystemTime(T0 + offsetHours * HOUR);
}

async function setup() {
  vi.useFakeTimers({ toFake: ["Date"] });
  at(0);
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  enrollRetroThread();
  at(1);
  const source = insertRun("OR-9", "v1");
  mergeRun(source, T0 + 11 * HOUR);
  const filed = await tool(harness, "orch_retro_file", { ...TIME_CARD, runId: source }, RETRO_CTX);
  const cardKey = JSON.parse(filed.text).cardKey as string;
  return { harness, source, cardKey };
}

async function status(harness: Harness, key: string, value: string) {
  const { task } = (await harness.callRpc("getTaskByKey", { taskKey: key })) as any;
  expect(((await harness.callRpc("updateTask", { taskId: task.id, status: value })) as any).ok).toBe(true);
  return task.id as string;
}

async function metrics(harness: Harness) {
  const result = await tool(harness, "orch_metrics", {}, RETRO_CTX);
  expect(result.isError, result.text).toBe(false);
  return JSON.parse(result.text) as any;
}

async function improvedRun(hours: number, version = "v2", created = 20) {
  at(created);
  const run = insertRun("OR-12", version);
  mergeRun(run, T0 + created * HOUR + hours * HOUR);
  return run;
}

test("a card that is not yet in review is not pending", async () => {
  const { harness } = await setup();
  const result = await metrics(harness);
  expect(result.pendingChecks).toEqual([]);
  expect(result.cards).toEqual([expect.objectContaining({ cardKey: "OR-2", dedupKey: "pipeline:slow-merge", profileVersion: "v1", cases: [expect.any(String)] })]);
});

test("an in_review card lists comparable runs and the baseline against the new value", async () => {
  const { harness, source, cardKey } = await setup();
  await status(harness, cardKey, "in_review");
  const comparable = await improvedRun(4);
  at(21);
  const sameVersion = insertRun("OR-13", "v1");
  mergeRun(sameVersion, T0 + 25 * HOUR);
  vi.setSystemTime(T0 + 30 * HOUR);
  const pending = (await metrics(harness)).pendingChecks;
  expect(pending).toHaveLength(1);
  expect(pending[0]).toMatchObject({
    cardKey,
    profileVersion: "v1",
    targetMetric: { role: null, metric: "timeToMerge" },
    baseline: { text: CARD.baseline, value: 10 * HOUR, n: 1, runIds: [source] },
    current: { value: 4 * HOUR, n: 1 },
  });
  expect(pending[0].comparableRuns.map((entry: any) => entry.runId)).toEqual([comparable]);
  expect(pending[0].comparableRuns[0]).toMatchObject({ profileVersion: "v2" });
});

test("confirmed is recorded with links, version and decision, and does not close the card", async () => {
  const { harness, source, cardKey } = await setup();
  const taskId = await status(harness, cardKey, "in_review");
  const comparable = await improvedRun(4);
  const result = await tool(harness, "orch_retro_verify", { cardKey, outcome: "confirmed", runIds: [comparable], decision: "keep", evidence: "merge time fell from 10h to 4h" }, RETRO_CTX);
  expect(result.isError, result.text).toBe(false);
  expect(JSON.parse(result.text)).toMatchObject({
    status: "recorded",
    outcome: "confirmed",
    decision: "keep",
    original: { value: 10 * HOUR, n: 1, runIds: [source] },
    current: { value: 4 * HOUR, n: 1, runIds: [comparable] },
  });
  const note = (await allComments(harness, cardKey)).find((body) => body.startsWith("Retro · check"))!;
  expect(note).toContain("confirmed");
  expect(note).toContain("keep");
  expect(note).toContain(comparable);
  expect(note).toContain("v2");
  expect(note).toContain("merge time fell");
  const { task } = (await harness.callRpc("getTaskByKey", { taskKey: cardKey })) as any;
  expect(task.id).toBe(taskId);
  expect(task.status).toBe("in_review");
  expect((await metrics(harness)).pendingChecks).toEqual([]);
});

test("confirmed or worsened without a comparable run of another version is refused", async () => {
  const { harness, source, cardKey } = await setup();
  await status(harness, cardKey, "done");
  for (const outcome of ["confirmed", "worsened"]) {
    for (const runIds of [[], [source]]) {
      const refused = await tool(harness, "orch_retro_verify", { cardKey, outcome, runIds, decision: "keep", evidence: "merged" }, RETRO_CTX);
      expect(refused.isError, outcome).toBe(true);
      expect(refused.text).toContain("merge alone does not confirm an effect");
    }
  }
  expect((await allComments(harness, cardKey)).filter((body) => body.startsWith("Retro · check"))).toHaveLength(0);
});

test("insufficient data is always allowed and keeps the card pending", async () => {
  const { harness, cardKey } = await setup();
  await status(harness, cardKey, "done");
  const result = await tool(harness, "orch_retro_verify", { cardKey, outcome: "insufficient_data", runIds: [], decision: "iterate", evidence: "no new run yet" }, RETRO_CTX);
  expect(JSON.parse(result.text)).toMatchObject({ status: "recorded", outcome: "insufficient_data", current: { value: null, n: 0 } });
  expect((await metrics(harness)).pendingChecks).toHaveLength(1);
});

test("the same run set is not recorded twice", async () => {
  const { harness, cardKey } = await setup();
  await status(harness, cardKey, "in_review");
  const comparable = await improvedRun(4);
  const input = { cardKey, outcome: "confirmed", runIds: [comparable], decision: "keep", evidence: "ok" };
  await tool(harness, "orch_retro_verify", input, RETRO_CTX);
  const again = await tool(harness, "orch_retro_verify", input, RETRO_CTX);
  expect(JSON.parse(again.text)).toMatchObject({ status: "already_recorded" });
  expect((await allComments(harness, cardKey)).filter((body) => body.startsWith("Retro · check"))).toHaveLength(1);
});

test("a worsened outcome leaves the card open and pending", async () => {
  const { harness, cardKey } = await setup();
  await status(harness, cardKey, "in_review");
  const worse = await improvedRun(30);
  const result = await tool(harness, "orch_retro_verify", { cardKey, outcome: "worsened", runIds: [worse], decision: "revert", evidence: "slower" }, RETRO_CTX);
  expect(JSON.parse(result.text)).toMatchObject({ status: "recorded", outcome: "worsened", decision: "revert" });
  const { task } = (await harness.callRpc("getTaskByKey", { taskKey: cardKey })) as any;
  expect(task.status).toBe("in_review");
  expect((await metrics(harness)).pendingChecks).toEqual([]);
});

test("only the retro thread verifies, and the card must exist", async () => {
  const { harness, cardKey } = await setup();
  const other = await tool(harness, "orch_retro_verify", { cardKey, outcome: "insufficient_data", runIds: [], decision: "iterate", evidence: "x" }, { threadId: "thr-x", projectId: LAUNCHER_PROJECT });
  expect(other.isError).toBe(true);
  const missing = await tool(harness, "orch_retro_verify", { cardKey: "OR-99", outcome: "insufficient_data", runIds: [], decision: "iterate", evidence: "x" }, RETRO_CTX);
  expect(missing.isError).toBe(true);
  expect(missing.text).toContain("OR-99");
});
