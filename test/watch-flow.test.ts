import { experimental_BbHttpError as BbHttpError } from "@get-bb/plugin-sdk";
import { expect, test } from "vitest";

import plugin from "../server";
import {
  activate,
  adopt,
  comments,
  driveTo,
  gh,
  getRun,
  pass,
  PR_URL,
  reportRole,
  settle,
  spawnRole,
  startRun,
  stubSdk,
  tool,
  transition,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const thread = (id: string) => ({
  id,
  isResolved: false,
  path: "src/a.ts",
  line: 3,
  comments: [{ author: "bot", body: `problem ${id}`, url: `https://github.com/acme/widgets/pull/7#${id}` }],
});

async function atWatcher(harness: Harness, chain = "oneshot") {
  const { runId } = await startRun(harness, chain);
  await driveTo(harness, runId, "watcher");
  const watcher = await spawnRole(harness, runId, "watcher");
  return { runId, watcher };
}

async function eventsOf(harness: Harness, runId: string, kind: string) {
  const run = await getRun(harness, runId);
  return run.events.filter((event: { kind: string }) => event.kind === kind).map((event: any) => event.payload);
}

function sentTo(harness: Harness, threadId: string): string[] {
  return harness.inspection.sdk
    .callsTo("threads.send")
    .map((call) => call[0] as { threadId: string; input: { text: string }[] })
    .filter((call) => call.threadId === threadId)
    .map((call) => call.input.map((part) => part.text).join("\n"));
}

async function needsYou(harness: Harness): Promise<number> {
  return ((await harness.callRpc("attention")) as { needsYou: number }).needsYou;
}

const FIX = { status: "fix", summary: "needs code changes", findings: ["PRRT_1: guard the null"] };

async function reship(harness: Harness, runId: string, reason = "fix the findings", url = PR_URL) {
  expect((await transition(harness, runId, "worker", reason)).isError).toBe(false);
  const worker = await spawnRole(harness, runId, "worker");
  expect((await reportRole(harness, worker, "worker")).isError).toBe(false);
  expect((await transition(harness, runId, "shipper")).isError).toBe(false);
  const shipper = await spawnRole(harness, runId, "shipper");
  expect((await reportRole(harness, shipper, "shipper", { status: "ok", summary: "pushed", pr_url: url })).isError).toBe(false);
  expect((await transition(harness, runId, "watcher")).isError).toBe(false);
  return spawnRole(harness, runId, "watcher");
}

test("an idle watcher thread is not failed", async () => {
  const harness = await activate();
  const { runId, watcher } = await atWatcher(harness);
  const before = harness.inspection.sdk.callsTo("threads.send").length;
  expect((await settle(harness, watcher, "idle")).errors).toEqual([]);
  const run = await getRun(harness, runId);
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "running" });
  expect(harness.inspection.sdk.callsTo("threads.send")).toHaveLength(before);
  expect(await eventsOf(harness, runId, "step_failed")).toEqual([]);
});

const runtime = (displayStatus: string) => ({ displayStatus, failure: null });

test("after a reload an idle watcher thread stays running and a missing one is failed", async () => {
  const harness = await activate();
  const { runId, watcher } = await atWatcher(harness);
  let next = await harness.lifecycle.reload(plugin);
  adopt(next);
  stubSdk(next.harness, 50);
  next.harness.sdk.stub("threads.get", ({ threadId }: { threadId: string }) => ({
    id: threadId,
    status: "idle",
    runtime: runtime("idle"),
  }));
  await next.harness.runService("orch-reconcile").done;
  expect((await getRun(next.harness, runId)).steps.at(-1)).toMatchObject({ role: "watcher", status: "running" });
  expect(await eventsOf(next.harness, runId, "step_failed")).toEqual([]);
  next = await next.harness.lifecycle.reload(plugin);
  adopt(next);
  stubSdk(next.harness, 60);
  next.harness.sdk.stub("threads.get", () => {
    throw new BbHttpError({ message: "thread not found", status: 404, code: "thread_not_found", body: null });
  });
  await next.harness.runService("orch-reconcile").done;
  const run = await getRun(next.harness, runId);
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "failed", threadId: watcher });
  expect(sentTo(next.harness, "thr-1").at(-1)).toContain("Re-spawn watcher");
});

test("a failed watcher thread frees its feedback", async () => {
  const harness = await activate();
  const { runId, watcher } = await atWatcher(harness);
  gh.threads([thread("PRRT_1")]);
  await pass(harness);
  expect(sentTo(harness, watcher)).toHaveLength(1);
  await settle(harness, watcher, "failed", "provider crashed");
  const run = await getRun(harness, runId);
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "failed" });
  expect(sentTo(harness, "thr-1").at(-1)).toContain("Re-spawn watcher");
  expect((await eventsOf(harness, runId, "step_failed"))[0]).toMatchObject({ loop: "watcher>watcher", count: 1 });
  await pass(harness);
  expect(sentTo(harness, watcher)).toHaveLength(1);
  const next = await spawnRole(harness, runId, "watcher");
  await pass(harness);
  expect(sentTo(harness, next)).toHaveLength(1);
  expect(sentTo(harness, next)[0]).toContain("PRRT_1");
  for (let round = 0; round < 3; round += 1) {
    const current = (await getRun(harness, runId)).steps.at(-1).threadId as string;
    await settle(harness, current, "failed");
    if (round < 2) await spawnRole(harness, runId, "watcher");
  }
  expect(await getRun(harness, runId)).toMatchObject({ status: "blocked" });
});

test("a watcher fix report goes to the worker as a rework", async () => {
  const harness = await activate();
  const { runId, watcher } = await atWatcher(harness);
  expect((await reportRole(harness, watcher, "watcher", FIX)).isError).toBe(false);
  const run = await getRun(harness, runId);
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "reported" });
  const message = sentTo(harness, "thr-1").at(-1)!;
  expect(message).toContain("Allowed next: worker (rework), blocked");
  expect(message).not.toContain("done");
  expect((await transition(harness, runId, "worker")).isError).toBe(true);
  expect((await transition(harness, runId, "worker", "guard the null in a.ts")).isError).toBe(false);
  expect((await eventsOf(harness, runId, "transition")).at(-1)).toMatchObject({ loop: "watcher>worker", count: 1, rework: true });
  await spawnRole(harness, runId, "worker");
  const brief = (harness.inspection.sdk.callsTo("threads.spawn").at(-1)?.[0] as { prompt: string }).prompt;
  expect(brief).toContain("guard the null in a.ts");
  expect(brief).toContain("docs/orch/OR-1/watch.md");
});

test("a fix report without findings is refused", async () => {
  const harness = await activate();
  const { runId, watcher } = await atWatcher(harness);
  const refused = await reportRole(harness, watcher, "watcher", { status: "fix", summary: "needs changes" });
  expect(refused.isError).toBe(true);
  const empty = await reportRole(harness, watcher, "watcher", { status: "fix", summary: "needs changes", findings: [] });
  expect(empty.isError).toBe(true);
  expect((await getRun(harness, runId)).steps.at(-1)).toMatchObject({ role: "watcher", status: "running" });
  expect(await eventsOf(harness, runId, "report_invalid")).toHaveLength(2);
  expect((await reportRole(harness, watcher, "watcher", FIX)).isError).toBe(false);
});

test("the fourth watcher to worker rework blocks the run", async () => {
  const harness = await activate();
  const { runId, watcher } = await atWatcher(harness);
  let current = watcher;
  for (let round = 0; round < 3; round += 1) {
    expect((await reportRole(harness, current, "watcher", FIX)).isError).toBe(false);
    current = await reship(harness, runId);
  }
  expect((await reportRole(harness, current, "watcher", FIX)).isError).toBe(false);
  const before = await needsYou(harness);
  const fourth = await transition(harness, runId, "worker", "again");
  expect(fourth.isError).toBe(true);
  expect(await getRun(harness, runId)).toMatchObject({ status: "blocked", state: "blocked" });
  expect(await eventsOf(harness, runId, "rework_limit")).toMatchObject([{ loop: "watcher>worker", count: 4 }]);
  expect(await needsYou(harness)).toBe(before + 1);
});

test("the next watcher starts after the re-ship and receives only new feedback", async () => {
  const harness = await activate();
  const { runId, watcher } = await atWatcher(harness);
  gh.threads([thread("PRRT_1")]);
  await pass(harness);
  expect(sentTo(harness, watcher)).toHaveLength(1);
  expect((await reportRole(harness, watcher, "watcher", FIX)).isError).toBe(false);
  expect((await transition(harness, runId, "worker", "fix it")).isError).toBe(false);
  const worker = await spawnRole(harness, runId, "worker");
  await reportRole(harness, worker, "worker");
  expect((await transition(harness, runId, "shipper")).isError).toBe(false);
  await spawnRole(harness, runId, "shipper");
  const brief = (harness.inspection.sdk.callsTo("threads.spawn").at(-1)?.[0] as { prompt: string }).prompt;
  expect(brief).toContain(`\n## Pull request\n${PR_URL}\n`);
  const shipper = (await getRun(harness, runId)).steps.at(-1).threadId as string;
  const other = "https://github.com/acme/widgets/pull/9";
  const refused = await reportRole(harness, shipper, "shipper", { status: "ok", summary: "pushed", pr_url: other });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("update the same pull request");
  expect(refused.text).toContain(PR_URL);
  const stillRunning = await getRun(harness, runId);
  expect(stillRunning.prUrl).toBe(PR_URL);
  expect(stillRunning.steps.at(-1)).toMatchObject({ role: "shipper", status: "running" });
  expect((await eventsOf(harness, runId, "report_invalid")).length).toBeGreaterThan(0);
  const again = PR_URL;
  expect((await reportRole(harness, shipper, "shipper", { status: "ok", summary: "pushed", pr_url: again })).isError).toBe(false);
  expect((await getRun(harness, runId)).prUrl).toBe(again);
  expect((await transition(harness, runId, "watcher")).isError).toBe(false);
  gh.threads([thread("PRRT_1"), thread("PRRT_2")]);
  const next = await spawnRole(harness, runId, "watcher");
  await pass(harness);
  expect(sentTo(harness, watcher)).toHaveLength(1);
  const messages = sentTo(harness, next);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("PRRT_2");
  expect(messages[0]).not.toContain("PRRT_1 ·");
  expect(messages[0]).toContain(again);
});

test("a first shipper brief has no pull request section", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "oneshot");
  await driveTo(harness, runId, "shipper");
  await spawnRole(harness, runId, "shipper");
  const brief = (harness.inspection.sdk.callsTo("threads.spawn").at(-1)?.[0] as { prompt: string }).prompt;
  expect(brief).not.toContain("\n## Pull request\n");
});

test("watcher to done needs the merge", async () => {
  const harness = await activate();
  const { runId } = await atWatcher(harness);
  const refused = await tool(harness, "orch_finish", { runId, status: "done" });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("the PR is not merged yet");
  expect(await getRun(harness, runId)).toMatchObject({ status: "active", state: "watcher" });
  expect(await eventsOf(harness, runId, "transition_rejected")).toMatchObject([{ reason: "merge_required" }]);
  const viaTransition = await transition(harness, runId, "done");
  expect(viaTransition.isError).toBe(true);
  expect((await getRun(harness, runId)).status).toBe("active");
});

test("a stuck watcher blocks the run", async () => {
  const harness = await activate();
  const { runId, watcher } = await atWatcher(harness);
  const before = await needsYou(harness);
  const reworks = (await eventsOf(harness, runId, "rework_limit")).length;
  const reported = await reportRole(harness, watcher, "watcher", { status: "stuck", summary: "the bot asks for a design decision" });
  expect(reported.isError).toBe(false);
  const run = await getRun(harness, runId);
  expect(run).toMatchObject({ status: "blocked", state: "blocked" });
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "reported" });
  expect(await needsYou(harness)).toBe(before + 1);
  expect(JSON.stringify(((await harness.callRpc("list", null)) as { open: unknown[] }).open)).toContain("the bot asks for a design decision");
  expect((await comments(harness)).join("\n")).toContain("Run blocked");
  expect((await comments(harness)).join("\n")).toContain("the bot asks for a design decision");
  const message = sentTo(harness, "thr-1").filter((text) => text.includes("run blocked"));
  expect(message).toHaveLength(1);
  expect(message[0]).toContain("the bot asks for a design decision");
  expect(await eventsOf(harness, runId, "run_finished")).toMatchObject([{ status: "blocked", cause: "watcher_stuck" }]);
  expect(await eventsOf(harness, runId, "rework_limit")).toHaveLength(reworks);
  const calls = gh.calls().length;
  gh.threads([thread("PRRT_1")]);
  await pass(harness);
  expect(gh.calls()).toHaveLength(calls);
  expect((await tool(harness, "orch_spawn_role", { runId, role: "watcher" })).isError).toBe(true);
  expect((await transition(harness, runId, "worker", "again")).isError).toBe(true);
});

test("a stuck report is accepted without findings", async () => {
  const harness = await activate();
  const { watcher } = await atWatcher(harness);
  expect((await reportRole(harness, watcher, "watcher", { status: "stuck", summary: "cannot go on" })).isError).toBe(false);
});

test("orch_finish blocked closes the running watcher step", async () => {
  const harness = await activate();
  const { runId } = await atWatcher(harness);
  const before = await needsYou(harness);
  const finished = await tool(harness, "orch_finish", { runId, status: "blocked", reason: "give up" });
  expect(finished.isError).toBe(false);
  const run = await getRun(harness, runId);
  expect(run).toMatchObject({ status: "blocked" });
  expect(run.steps.at(-1)).toMatchObject({ role: "watcher", status: "reported", verdict: { status: "closed" } });
  expect(await needsYou(harness)).toBe(before + 1);
});

