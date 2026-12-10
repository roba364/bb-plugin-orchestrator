import { expect, test } from "vitest";

import { PR_URL, failedCheck, failedStatus, passedCheck, pendingCheck, readyView, type FakePr } from "./support/fake-gh";
import {
  activate,
  driveTo,
  getRun,
  gh,
  host,
  LAUNCHER,
  pass,
  reportRole,
  runCreates,
  seedEpic,
  spawnRole,
  startRun,
  taskByKey,
  tool,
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

test("a PR with hooks on the merge state is ready after confirmation", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  gh.pr(readyView({ mergeStateStatus: "HAS_HOOKS" }));
  await pass(h);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toHaveLength(1);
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

async function confirmed(h: Harness) {
  gh.pr(readyView());
  await pass(h);
  await pass(h);
}

test("a new commit withdraws the card and a new confirmed readiness raises another", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  await confirmed(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  gh.pr(readyView({ headRefOid: "head-sha-2" }));
  await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_retracted")).toMatchObject([{ reason: "head_changed" }]);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toMatchObject([{ head: "head-sha-1" }, { head: "head-sha-2" }]);
});

test("a new unresolved thread withdraws the card", async () => {
  const h = await activate();
  const { runId, watcher } = await watching(h);
  const before = await needsYouCount(h);
  await confirmed(h);
  gh.threads([unresolved]);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_retracted")).toHaveLength(1);
  const toWatcher = h.inspection.sdk.callsTo("threads.send").filter((call) => (call[0] as { threadId: string }).threadId === watcher);
  expect(toWatcher).toHaveLength(1);
  gh.threads([{ ...unresolved, isResolved: true }]);
  await pass(h);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
});

test("a failing check withdraws the card", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  await confirmed(h);
  gh.pr(readyView({ statusCheckRollup: [failedCheck("ci")] }));
  await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_retracted")).toMatchObject([{ reason: "not_ready:checks" }]);
});

test("a draft flip withdraws the card", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  await confirmed(h);
  gh.pr(readyView({ isDraft: true, mergeStateStatus: "DRAFT" }));
  await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_retracted")).toMatchObject([{ reason: "not_ready:draft" }]);
});

test("an undefined reading keeps the state it had", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  await confirmed(h);
  gh.pr(readyView({ mergeStateStatus: "UNKNOWN" }));
  await pass(h);
  gh.failGraphql();
  gh.pr(readyView());
  await pass(h);
  gh.failGraphql(false);
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await eventsOf(h, runId, "pr_ready_retracted")).toEqual([]);
  await pass(h);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toHaveLength(1);
});

test("a candidate is dropped by an undefined reading", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  gh.pr(readyView());
  await pass(h);
  gh.pr(readyView({ mergeStateStatus: "UNKNOWN" }));
  await pass(h);
  gh.pr(readyView());
  await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toHaveLength(1);
});

test("a pending watcher fix is not ready", async () => {
  const h = await activate();
  const { runId, watcher } = await watching(h);
  const before = await needsYouCount(h);
  const reported = await reportRole(h, watcher, "watcher", { status: "fix", summary: "needs changes", findings: ["PRRT_1: guard"] });
  expect(reported.isError).toBe(false);
  expect(await getRun(h, runId)).toMatchObject({ status: "active", state: "watcher" });
  gh.pr(readyView());
  for (let i = 0; i < 3; i += 1) await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toEqual([]);
});

async function openItems(h: Harness) {
  return ((await h.callRpc("list", null)) as { open: { id: string; question: string }[] }).open;
}

test("a card that the owner dismissed does not come back while the PR stays ready", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  await confirmed(h);
  const card = (await openItems(h)).find((item) => item.question.includes("ready for your merge"))!;
  const sends = h.inspection.sdk.callsTo("threads.send").length;
  expect(((await h.callRpc("dismiss", { id: card.id })) as { ok: boolean }).ok).toBe(true);
  expect(await needsYouCount(h)).toBe(before);
  await pass(h);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toHaveLength(1);
  expect(h.inspection.sdk.callsTo("threads.send")).toHaveLength(sends);
});

test("a failing card insert is retried and raises one card", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  const db = host!.bb.storage.database();
  const prepare = db.prepare.bind(db);
  let failed = false;
  (db as any).prepare = (sql: string) => {
    if (!failed && sql.includes("INSERT INTO items")) {
      failed = true;
      throw new Error("disk is full");
    }
    return prepare(sql);
  };
  gh.pr(readyView());
  await pass(h);
  await pass(h);
  expect(failed).toBe(true);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_notify_failed")).toMatchObject([{ reason: "disk is full" }]);
  expect(await eventsOf(h, runId, "pr_ready_notified")).toEqual([]);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before + 1);
});

test("the ready notice changes nothing in the run", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const stepsBefore = (await getRun(h, runId)).steps;
  const spawns = h.inspection.sdk.callsTo("threads.spawn").length;
  const sends = h.inspection.sdk.callsTo("threads.send").length;
  await confirmed(h);
  const run = await getRun(h, runId);
  expect(run).toMatchObject({ status: "active", state: "watcher" });
  expect(run.steps).toEqual(stepsBefore);
  expect(h.inspection.sdk.callsTo("threads.spawn")).toHaveLength(spawns);
  expect(h.inspection.sdk.callsTo("threads.send")).toHaveLength(sends);
  expect((await taskByKey(h, "OR-1")).status).not.toBe("in_review");
  expect((await tool(h, "orch_finish", { runId, status: "done" })).isError).toBe(true);
});

test("a ready PR of an epic sub-task does not start the next one", async () => {
  const h = await activate();
  await seedEpic(h, { children: 3, closed: { "OR-2": "done" } });
  expect((await h.runCli(["start", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  const started = await tool(h, "orch_start_run", { taskKey: "OR-3", chain: "oneshot", reason: "test" });
  const runId = JSON.parse(started.text).runId as string;
  await driveTo(h, runId, "watcher", "OR-3");
  await spawnRole(h, runId, "watcher");
  const creates = runCreates(h).length;
  await confirmed(h);
  const next = JSON.parse((await tool(h, "orch_next_task", { epicKey: "OR-1" })).text);
  expect(next.next).toMatchObject({ key: "OR-3", activeRunId: runId });
  expect(runCreates(h)).toHaveLength(creates);
});

test("the owner merge continues the epic as before and clears the card", async () => {
  const h = await activate();
  await seedEpic(h, { children: 3, closed: { "OR-2": "done" } });
  expect((await h.runCli(["start", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  const started = await tool(h, "orch_start_run", { taskKey: "OR-3", chain: "oneshot", reason: "test" });
  const runId = JSON.parse(started.text).runId as string;
  await driveTo(h, runId, "watcher", "OR-3");
  await spawnRole(h, runId, "watcher");
  const before = await needsYouCount(h);
  await confirmed(h);
  expect(await needsYouCount(h)).toBe(before + 1);
  gh.pr({ state: "MERGED", mergedAt: "2026-12-09T12:00:00Z" });
  await pass(h);
  const sent = h.inspection.sdk.callsTo("threads.send").map((call) => JSON.stringify(call[0])).filter((text) => text.includes('"thr-1"'));
  expect(sent.at(-1)).toContain("PR merged");
  expect(await getRun(h, runId)).toMatchObject({ status: "done" });
  expect((await taskByKey(h, "OR-3")).status).toBe("in_review");
  expect(await needsYouCount(h)).toBe(before);
  expect(JSON.parse((await tool(h, "orch_next_task", { epicKey: "OR-1" })).text).next).toMatchObject({ key: "OR-4" });
});

test("a closed PR withdraws the card", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  await confirmed(h);
  gh.pr({ state: "CLOSED" });
  await pass(h);
  expect(await getRun(h, runId)).toMatchObject({ status: "blocked" });
  expect(await needsYouCount(h)).toBe(before + 1);
  const open = await openItems(h);
  expect(open.filter((item) => item.question.includes("ready for your merge"))).toEqual([]);
});

test("a blocked run withdraws the card on the next pass", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const base = await needsYouCount(h);
  await confirmed(h);
  expect(await needsYouCount(h)).toBe(base + 1);
  expect((await tool(h, "orch_finish", { runId, status: "blocked", reason: "give up" })).isError).toBe(false);
  expect(await needsYouCount(h)).toBe(base + 2);
  await pass(h);
  expect(await needsYouCount(h)).toBe(base + 1);
  expect((await openItems(h)).filter((item) => item.question.includes("ready for your merge"))).toEqual([]);
  expect(await eventsOf(h, runId, "pr_ready_retracted")).toMatchObject([{ reason: "run_left" }]);
});

test("a failing withdraw is retried on the next pass", async () => {
  const h = await activate();
  const { runId } = await watching(h);
  const before = await needsYouCount(h);
  await confirmed(h);
  const db = host!.bb.storage.database();
  const prepare = db.prepare.bind(db);
  let failed = false;
  (db as any).prepare = (sql: string) => {
    if (!failed && sql.includes("notify = 0")) {
      failed = true;
      throw new Error("disk is full");
    }
    return prepare(sql);
  };
  gh.pr(readyView({ isDraft: true, mergeStateStatus: "DRAFT" }));
  await pass(h);
  expect(failed).toBe(true);
  expect(await needsYouCount(h)).toBe(before + 1);
  expect(await eventsOf(h, runId, "pr_ready_withdraw_failed")).toMatchObject([{ reason: "disk is full" }]);
  expect(await eventsOf(h, runId, "pr_ready_retracted")).toEqual([]);
  await pass(h);
  expect(await needsYouCount(h)).toBe(before);
  expect(await eventsOf(h, runId, "pr_ready_retracted")).toHaveLength(1);
  await pass(h);
  expect(await eventsOf(h, runId, "pr_ready_retracted")).toHaveLength(1);
});
