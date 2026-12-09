import { expect, test } from "vitest";

import { failedCheck, failedStatus } from "./support/fake-gh";
import {
  activate,
  driveTo,
  gh,
  getRun,
  pass,
  PR_URL,
  reportRole,
  spawnRole,
  startRun,
  transition,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const thread = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  isResolved: false,
  path: "src/a.ts",
  line: 3,
  comments: [{ author: "bot", body: "null deref", url: `https://github.com/acme/widgets/pull/7#discussion_${id}` }],
  ...extra,
});

async function watching(harness: Harness, spawn = true) {
  const { runId } = await startRun(harness, "oneshot");
  await driveTo(harness, runId, "watcher");
  const watcher = spawn ? await spawnRole(harness, runId, "watcher") : null;
  return { runId, watcher };
}

function sentTo(harness: Harness, threadId: string): string[] {
  return harness.inspection.sdk
    .callsTo("threads.send")
    .map((call) => call[0] as { threadId: string; input: { text: string }[] })
    .filter((call) => call.threadId === threadId)
    .map((call) => call.input.map((part) => part.text).join("\n"));
}

function sendCount(harness: Harness): number {
  return harness.inspection.sdk.callsTo("threads.send").length;
}

function spawnCount(harness: Harness): number {
  return harness.inspection.sdk.callsTo("threads.spawn").length;
}

async function eventsOf(harness: Harness, runId: string, kind: string) {
  const run = await getRun(harness, runId);
  return run.events.filter((event: { kind: string }) => event.kind === kind).map((event: any) => event.payload);
}

test("a new unresolved thread is sent to the live watcher thread once", async () => {
  const harness = await activate();
  const { runId, watcher } = await watching(harness);
  const manager = "thr-1";
  const managerBefore = sentTo(harness, manager).length;
  const spawns = spawnCount(harness);
  gh.threads([thread("PRRT_1")]);
  await pass(harness);
  const messages = sentTo(harness, watcher!);
  expect(messages).toHaveLength(1);
  for (const part of ["PRRT_1", "src/a.ts:3", "null deref", PR_URL]) expect(messages[0]).toContain(part);
  expect(sentTo(harness, manager)).toHaveLength(managerBefore);
  expect(spawnCount(harness)).toBe(spawns);
  const run = await getRun(harness, runId);
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "running" });
  expect(await eventsOf(harness, runId, "pr_feedback_delivered")).toHaveLength(1);
});

test("two new threads in one pass share one message", async () => {
  const harness = await activate();
  const { watcher } = await watching(harness);
  gh.threads([thread("PRRT_1"), thread("PRRT_2", { path: "src/b.ts", line: 9 })]);
  await pass(harness);
  const messages = sentTo(harness, watcher!);
  expect(messages).toHaveLength(1);
  for (const part of ["PRRT_1", "PRRT_2", "src/b.ts:9"]) expect(messages[0]).toContain(part);
});

test("nothing is sent while no watcher step runs, and the thread goes out once the watcher starts", async () => {
  const harness = await activate();
  const { runId } = await watching(harness, false);
  gh.threads([thread("PRRT_1")]);
  const before = sendCount(harness);
  await pass(harness);
  expect(sendCount(harness)).toBe(before);
  expect(await eventsOf(harness, runId, "pr_feedback_delivered")).toHaveLength(0);
  const watcher = await spawnRole(harness, runId, "watcher");
  await pass(harness);
  expect(sentTo(harness, watcher)).toHaveLength(1);
});

test("a delivered thread is not sent again", async () => {
  const harness = await activate();
  const { watcher } = await watching(harness);
  gh.threads([thread("PRRT_1")]);
  await pass(harness);
  await pass(harness);
  await pass(harness);
  expect(sentTo(harness, watcher!)).toHaveLength(1);
});

test("a resolved thread is never sent", async () => {
  const harness = await activate();
  const { watcher } = await watching(harness);
  gh.threads([thread("PRRT_1", { isResolved: true })]);
  await pass(harness);
  expect(sentTo(harness, watcher!)).toHaveLength(0);
});

test("a failed send is retried and marks nothing", async () => {
  const harness = await activate();
  const { runId, watcher } = await watching(harness);
  let attempts = 0;
  harness.sdk.stub("threads.send", () => {
    attempts += 1;
    if (attempts <= 2) throw new Error("thread is busy");
    return {};
  });
  gh.threads([thread("PRRT_1")]);
  await pass(harness);
  await pass(harness);
  expect(await eventsOf(harness, runId, "pr_feedback_delivered")).toHaveLength(0);
  expect(await eventsOf(harness, runId, "pr_deliver_failed")).toHaveLength(1);
  await pass(harness);
  expect(await eventsOf(harness, runId, "pr_feedback_delivered")).toHaveLength(1);
  await pass(harness);
  const sends = harness.inspection.sdk
    .callsTo("threads.send")
    .filter((call) => (call[0] as { threadId: string }).threadId === watcher);
  expect(sends).toHaveLength(3);
});

test("a failed check is sent once per head", async () => {
  const harness = await activate();
  const { watcher } = await watching(harness);
  gh.pr({
    statusCheckRollup: [
      failedCheck("build"),
      failedStatus("ci/lint"),
      failedCheck("ok-one", "SUCCESS"),
      { ...failedCheck("pending-one", ""), status: "IN_PROGRESS" },
      failedCheck("skipped-one", "SKIPPED"),
      failedCheck("cancelled-one", "CANCELLED"),
      failedStatus("ci/pending", "PENDING"),
    ],
  });
  await pass(harness);
  const messages = sentTo(harness, watcher!);
  expect(messages).toHaveLength(1);
  for (const part of ["build", "FAILURE", "https://ci.example/build", "ci/lint", "https://ci.example/ci/lint"]) {
    expect(messages[0]).toContain(part);
  }
  for (const name of ["ok-one", "pending-one", "skipped-one", "cancelled-one", "ci/pending"]) {
    expect(messages[0]).not.toContain(name);
  }
  await pass(harness);
  expect(sentTo(harness, watcher!)).toHaveLength(1);
  gh.pr({ headRefOid: "head-sha-2", statusCheckRollup: [failedCheck("build")] });
  await pass(harness);
  const next = sentTo(harness, watcher!);
  expect(next).toHaveLength(2);
  expect(next[1]).toContain("head-sha-2");
  expect(next[1]).not.toContain("ci/lint");
});

test("the service only reads and only polls watcher runs", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "oneshot");
  gh.threads([thread("PRRT_1")]);
  await pass(harness);
  await driveTo(harness, runId, "shipper");
  await pass(harness);
  const shipper = await spawnRole(harness, runId, "shipper");
  await pass(harness);
  expect(gh.calls()).toEqual([]);
  expect((await reportRole(harness, shipper, "shipper")).isError).toBe(false);
  await pass(harness);
  expect(gh.calls()).toEqual([]);
  expect((await transition(harness, runId, "watcher")).isError).toBe(false);
  await pass(harness);
  const calls = gh.calls();
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    expect(["pr view", "api graphql"]).toContain(call.slice(0, 2).join(" "));
    expect(call.join(" ")).not.toContain("mutation");
  }
  expect(calls.some((call) => call.includes(PR_URL))).toBe(true);
});

test("a gh failure does not break the pass", async () => {
  const harness = await activate();
  const { runId, watcher } = await watching(harness);
  gh.threads([thread("PRRT_1")]);
  gh.fail();
  await pass(harness);
  await pass(harness);
  const before = await getRun(harness, runId);
  expect(before).toMatchObject({ status: "active", state: "watcher" });
  expect(await eventsOf(harness, runId, "pr_poll_failed")).toHaveLength(1);
  expect(sentTo(harness, watcher!)).toHaveLength(0);
  gh.fail(false);
  await pass(harness);
  expect(sentTo(harness, watcher!)).toHaveLength(1);
});
