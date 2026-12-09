import { expect, test, vi } from "vitest";

const flags = vi.hoisted(() => ({ failUpdate: false }));

vi.mock("../tracker/register", async (importActual) => {
  const actual = await importActual<typeof import("../tracker/register")>();
  return {
    ...actual,
    registerTracker: async (bb: Parameters<typeof actual.registerTracker>[0]) => {
      const tracker = await actual.registerTracker(bb);
      return {
        ...tracker,
        call: (method: string, input: unknown) =>
          method === "updateTask" && flags.failUpdate
            ? Promise.reject(new Error("tracker is down"))
            : tracker.call(method, input),
      };
    },
  };
});

import { failedCheck, failedStatus } from "./support/fake-gh";
import {
  activate,
  comments,
  driveTo,
  gh,
  getRun,
  pass,
  PR_URL,
  reportRole,
  spawnRole,
  startRun,
  task,
  tool,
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

async function needsYou(harness: Harness): Promise<number> {
  return ((await harness.callRpc("attention")) as { needsYou: number }).needsYou;
}

test("a merged PR records the merge time and finishes the run", async () => {
  const harness = await activate();
  const { runId, watcher } = await watching(harness);
  const managerBefore = sentTo(harness, "thr-1").length;
  gh.pr({ state: "MERGED", mergedAt: "2026-12-09T12:00:00Z" });
  await pass(harness);
  const run = await getRun(harness, runId);
  expect(run).toMatchObject({ status: "done", state: "done", mergedAt: Date.parse("2026-12-09T12:00:00Z") });
  expect(run.finishedAt).not.toBeNull();
  expect((await task(harness)).status).toBe("in_review");
  expect((await comments(harness)).join("\n")).toContain(PR_URL);
  const toManager = sentTo(harness, "thr-1").slice(managerBefore);
  expect(toManager).toHaveLength(1);
  expect(toManager[0]).toContain("merged");
  expect(await eventsOf(harness, runId, "run_finished")).toMatchObject([{ status: "done", cause: "merged" }]);
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "reported", verdict: { status: "closed" } });
  expect(JSON.stringify(harness.inspection.sdk.callsTo("threads.send"))).not.toContain("ended without a report");
  expect(sentTo(harness, watcher!)).toHaveLength(0);
  const calls = gh.calls().length;
  await pass(harness);
  expect(gh.calls()).toHaveLength(calls);
});

test("a merge is completed on the next pass when the task update failed", async () => {
  const harness = await activate();
  const { runId } = await watching(harness);
  gh.pr({ state: "MERGED", mergedAt: "2026-12-09T12:00:00Z" });
  flags.failUpdate = true;
  try {
    await pass(harness);
    expect(await getRun(harness, runId)).toMatchObject({
      status: "active",
      state: "watcher",
      mergedAt: Date.parse("2026-12-09T12:00:00Z"),
    });
    flags.failUpdate = false;
    await pass(harness);
  } finally {
    flags.failUpdate = false;
  }
  expect(await getRun(harness, runId)).toMatchObject({ status: "done", state: "done" });
  expect((await task(harness)).status).toBe("in_review");
});

test("a PR closed without merge blocks the run", async () => {
  const harness = await activate();
  const { runId } = await watching(harness);
  const before = await needsYou(harness);
  const managerBefore = sentTo(harness, "thr-1").length;
  gh.pr({ state: "CLOSED", mergedAt: null });
  await pass(harness);
  const run = await getRun(harness, runId);
  expect(run).toMatchObject({ status: "blocked", state: "blocked", mergedAt: null });
  expect(await needsYou(harness)).toBe(before + 1);
  expect((await comments(harness)).join("\n")).toContain("Run blocked");
  expect(sentTo(harness, "thr-1").slice(managerBefore)).toHaveLength(1);
  expect(sentTo(harness, "thr-1").at(-1)).toContain("closed without merge");
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "reported", verdict: { status: "closed" } });
  expect(await eventsOf(harness, runId, "run_finished")).toMatchObject([{ status: "blocked", cause: "pr_closed" }]);
});

test("orch_finish done passes once the merge is recorded and the completion failed", async () => {
  const harness = await activate();
  const { runId } = await watching(harness);
  gh.pr({ state: "MERGED", mergedAt: "2026-12-09T12:00:00Z" });
  flags.failUpdate = true;
  try {
    await pass(harness);
    const failed = await tool(harness, "orch_finish", { runId, status: "done" });
    expect(failed.isError).toBe(true);
    expect(failed.text).toContain("could not update the task");
    expect((await getRun(harness, runId)).status).toBe("active");
    flags.failUpdate = false;
    const finished = await tool(harness, "orch_finish", { runId, status: "done" });
    expect(finished.isError).toBe(false);
  } finally {
    flags.failUpdate = false;
  }
  const run = await getRun(harness, runId);
  expect(run).toMatchObject({ status: "done" });
  expect(run.steps.at(-1)).toMatchObject({ status: "reported", verdict: { status: "closed" } });
  expect((await task(harness)).status).toBe("in_review");
});

test("owner, repo and cursor go to gh as plain strings and only the number is typed", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "oneshot");
  await driveTo(harness, runId, "shipper");
  const shipper = await spawnRole(harness, runId, "shipper");
  const url = "https://github.com/@x/123/pull/7";
  expect((await reportRole(harness, shipper, "shipper", { status: "ok", summary: "pushed", pr_url: url })).isError).toBe(false);
  expect((await transition(harness, runId, "watcher")).isError).toBe(false);
  await pass(harness);
  const graphql = gh.calls().find((call) => call[0] === "api");
  expect(graphql).toBeDefined();
  const pairs = graphql!.map((arg, index) => [arg, graphql![index + 1]]);
  expect(pairs).toContainEqual(["-f", "owner=@x"]);
  expect(pairs).toContainEqual(["-f", "repo=123"]);
  expect(pairs).toContainEqual(["-F", "number=7"]);
  expect(pairs.filter(([flag]) => flag === "-F").map(([, value]) => value)).toEqual(["number=7"]);
});

test("a graphql failure does not hide a merge", async () => {
  const harness = await activate();
  const { runId } = await watching(harness);
  gh.pr({ state: "MERGED", mergedAt: "2026-12-09T12:00:00Z" });
  gh.failGraphql();
  await pass(harness);
  expect(await getRun(harness, runId)).toMatchObject({
    status: "done",
    mergedAt: Date.parse("2026-12-09T12:00:00Z"),
  });
  expect((await task(harness)).status).toBe("in_review");
});

test("a graphql failure does not hide a closed PR", async () => {
  const harness = await activate();
  const { runId } = await watching(harness);
  gh.pr({ state: "CLOSED", mergedAt: null });
  gh.failGraphql();
  await pass(harness);
  expect(await getRun(harness, runId)).toMatchObject({ status: "blocked" });
});
