import { expect, test } from "vitest";

import { PR_URL, passedCheck, readyView } from "./support/fake-gh";
import {
  activate,
  driveTo,
  getRun,
  gh,
  pass,
  spawnRole,
  startRun,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { needsYouCount, reloadHost } from "./support/handoff";

useEngineHarness();

async function watching(harness: Harness) {
  const { runId } = await startRun(harness, "oneshot");
  await driveTo(harness, runId, "watcher");
  const watcher = await spawnRole(harness, runId, "watcher");
  return { runId, watcher };
}

async function eventsOf(harness: Harness, runId: string, kind: string) {
  const run = await getRun(harness, runId);
  return run.events.filter((event: { kind: string }) => event.kind === kind).map((event: any) => event.payload);
}

async function readyCards(harness: Harness, runId: string) {
  const board = (await harness.callRpc("board")) as { cards: { lane: string; question?: { question: string } }[] };
  return board.cards.filter((card) => card.lane === "needs_you" && card.question?.question.includes("ready for your merge") && card.question.question.includes(runId.slice(0, 8)));
}

test("a confirmed ready PR raises one Needs you card", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  gh.pr(readyView());
  await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toEqual([]);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toMatchObject([{ head: "head-sha-1" }]);
  const cards = await readyCards(h, runId);
  expect(cards).toHaveLength(1);
  const text = cards[0]!.question!.question;
  expect(text).toContain("OR-1");
  expect(text).toContain(PR_URL);
  expect(text).toContain("merge");
  await pass(h);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toHaveLength(1);
});

test("a confirmed ready PR is not raised twice after a reload", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  gh.pr(readyView());
  await pass(h);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  const next = await reloadHost(h);
  await pass(next);
  await pass(next);
  expect(await needsYouCount(next)).toBe(before + 1);
  expect(await eventsOf(next, runId, "pr_ready_notified")).toHaveLength(1);
});

test("a reload between the two confirming polls still raises it once", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  gh.pr(readyView());
  await pass(h);
  const next = await reloadHost(h);
  await pass(next);
  expect(await needsYouCount(next)).toBe(before + 1);
  await pass(next);
  expect(await needsYouCount(next)).toBe(before + 1);
  expect(await eventsOf(next, runId, "pr_ready_notified")).toHaveLength(1);
});

test("passing checks on an open pull request produce no merge handoff from the watch service", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  const sends = h.inspection.sdk.callsTo("threads.send").length;
  gh.pr({ statusCheckRollup: [passedCheck("ci")] });
  for (let i = 0; i < 3; i += 1) await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(h.inspection.sdk.callsTo("threads.send")).toHaveLength(sends);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toEqual([]);
});
