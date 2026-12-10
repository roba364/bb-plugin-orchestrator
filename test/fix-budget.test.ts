import { expect, test } from "vitest";

import { activate, comments, getRun, reportRole, ship, spawnRole, transition, useEngineHarness, type Harness } from "./support/engine-harness";
import { completeFixRounds, openPullRequest, startFixRound } from "./support/rounds";

useEngineHarness();

async function eventsOf(harness: Harness, runId: string, kind: string) {
  const run = await getRun(harness, runId);
  return run.events.filter((event: { kind: string }) => event.kind === kind).map((event: any) => event.payload);
}

function sentToManager(harness: Harness): string[] {
  return harness.inspection.sdk
    .callsTo("threads.send")
    .map((call) => call[0] as { threadId: string; input: { text: string }[] })
    .filter((call) => call.threadId === "thr-1")
    .map((call) => call.input.map((part) => part.text).join("\n"));
}

function workerSpawns(harness: Harness): number {
  return harness.inspection.sdk
    .callsTo("threads.spawn")
    .filter((call) => (call[0] as { pluginMetadata?: { role?: string } }).pluginMetadata?.role === "worker").length;
}

test("only a push after the PR was opened is a fix push", async () => {
  const harness = await activate();
  const { runId, watcher } = await openPullRequest(harness);
  expect((await getRun(harness, runId)).fixPushes).toEqual({ used: 0, max: 3 });
  const started = await startFixRound(harness, runId, watcher);
  expect(started.isError).toBe(false);
  const worker = await spawnRole(harness, runId, "worker");
  expect((await reportRole(harness, worker, "worker")).isError).toBe(false);
  expect((await transition(harness, runId, "shipper")).isError).toBe(false);
  const shipper = await spawnRole(harness, runId, "shipper");
  await ship(harness, shipper);
  const same = await reportRole(harness, shipper, "shipper", undefined, "OR-1", { prepared: false });
  expect(same.isError).toBe(false);
  expect((await getRun(harness, runId)).fixPushes).toEqual({ used: 0, max: 3 });
});

test("a push of a new HEAD after the PR was opened counts", async () => {
  const harness = await activate();
  const { runId, watcher } = await openPullRequest(harness);
  await completeFixRounds(harness, runId, watcher, 1);
  expect((await getRun(harness, runId)).fixPushes).toEqual({ used: 1, max: 3 });
});

test("the round after the budget is spent does not start", async () => {
  const harness = await activate();
  const { runId, watcher } = await openPullRequest(harness);
  const last = await completeFixRounds(harness, runId, watcher, 3);
  expect((await getRun(harness, runId)).fixPushes).toEqual({ used: 3, max: 3 });
  const workers = workerSpawns(harness);
  const cards = ((await harness.callRpc("attention")) as { needsYou: number }).needsYou;
  const refused = await startFixRound(harness, runId, last);
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("fix-push budget 3 spent");
  expect(workerSpawns(harness)).toBe(workers);
  const run = await getRun(harness, runId);
  expect(run.status).toBe("blocked");
  expect(run.reworks).toContainEqual(expect.objectContaining({ loop: "watcher>worker", count: 3 }));
  expect(await eventsOf(harness, runId, "fix_budget_exhausted")).toEqual([{ pushes: 3, budget: 3 }]);
  expect(((await harness.callRpc("attention")) as { needsYou: number }).needsYou).toBe(cards + 1);
  expect(sentToManager(harness).at(-1)).toContain("fix-push budget 3 spent");
  expect((await comments(harness)).join("\n")).toContain("Run blocked");
  expect((await comments(harness)).join("\n")).toContain("https://github.com/acme/widgets/pull/7");
});
