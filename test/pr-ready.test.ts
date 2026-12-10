import { expect, test } from "vitest";

import { PR_URL, failedCheck, failedStatus, passedCheck, pendingCheck, readyView, type FakePr } from "./support/fake-gh";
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

const unresolved = {
  id: "PRRT_1",
  isResolved: false,
  path: "src/a.ts",
  line: 3,
  comments: [{ author: "bot", body: "problem", url: `${PR_URL}#PRRT_1` }],
};

type Row = { name: string; view: Partial<FakePr>; threads?: boolean; feedback?: number; drop?: (keyof FakePr)[] };

const NOT_READY: Row[] = [
  { name: "draft flag", view: { isDraft: true } },
  { name: "draft merge state", view: { mergeStateStatus: "DRAFT" } },
  { name: "conflicting", view: { mergeable: "CONFLICTING" } },
  { name: "dirty", view: { mergeStateStatus: "DIRTY" } },
  { name: "blocked by repository rules with green CI", view: { mergeStateStatus: "BLOCKED" } },
  { name: "behind", view: { mergeStateStatus: "BEHIND" } },
  { name: "unstable", view: { mergeStateStatus: "UNSTABLE" } },
  { name: "changes requested", view: { reviewDecision: "CHANGES_REQUESTED" } },
  { name: "review required", view: { reviewDecision: "REVIEW_REQUIRED" } },
  { name: "failed check", view: { statusCheckRollup: [passedCheck("a"), failedCheck("b")] }, feedback: 1 },
  { name: "cancelled check", view: { statusCheckRollup: [failedCheck("b", "CANCELLED")] } },
  { name: "action required check", view: { statusCheckRollup: [failedCheck("b", "ACTION_REQUIRED")] } },
  { name: "check in progress", view: { statusCheckRollup: [passedCheck("a"), pendingCheck("b")] } },
  { name: "pending status context", view: { statusCheckRollup: [{ __typename: "StatusContext", context: "s", state: "PENDING" }] } },
  { name: "failed status context", view: { statusCheckRollup: [failedStatus("s")] }, feedback: 1 },
  { name: "unresolved review thread", view: {}, threads: true, feedback: 1 },
  { name: "mergeable unknown", view: { mergeable: "UNKNOWN" } },
  { name: "merge state unknown", view: { mergeStateStatus: "UNKNOWN" } },
  { name: "unknown merge state value", view: { mergeStateStatus: "SOMETHING_NEW" } },
  { name: "unknown review decision value", view: { reviewDecision: "SOMETHING_NEW" } },
  { name: "no draft flag", view: {}, drop: ["isDraft"] },
  { name: "no mergeable", view: {}, drop: ["mergeable"] },
  { name: "no merge state", view: {}, drop: ["mergeStateStatus"] },
  { name: "no review decision", view: {}, drop: ["reviewDecision"] },
  { name: "no check list", view: {}, drop: ["statusCheckRollup"] },
  { name: "unreadable check entry", view: { statusCheckRollup: [{ __typename: "Mystery" }] } },
];

test.each(NOT_READY)("a PR is ready only when every condition holds: not with $name", async (row) => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  const sends = h.inspection.sdk.callsTo("threads.send").length;
  const view: Record<string, unknown> = { ...readyView(), ...row.view };
  for (const key of row.drop ?? []) delete view[key];
  gh.prRaw(view);
  if (row.threads) gh.threads([unresolved]);
  for (let i = 0; i < 3; i += 1) await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toEqual([]);
  expect(h.inspection.sdk.callsTo("threads.send").length - sends).toBe(row.feedback ?? 0);
});

test.each([
  ["a blocked merge state with a green check", readyView({ mergeStateStatus: "BLOCKED" })],
  ["a green check and no readiness fields", { state: "OPEN", mergedAt: null, headRefOid: "head-sha-1", statusCheckRollup: [passedCheck("ci")] }],
])("one green check is not proof: %s", async (_name, view) => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  gh.prRaw(view as Record<string, unknown>);
  for (let i = 0; i < 3; i += 1) await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toEqual([]);
});

test("a PR with no reviews required and no checks is ready after confirmation", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  gh.pr(readyView({ statusCheckRollup: [], reviewDecision: "" }));
  await pass(h);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toHaveLength(1);
});
