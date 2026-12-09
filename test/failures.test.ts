import { expect, test } from "vitest";

import {
  activate,
  comments,
  getRun,
  reportRole,
  settle,
  spawnRole,
  startRun,
  tool,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

async function needsYou(harness: Harness): Promise<number> {
  return ((await harness.callRpc("attention")) as { needsYou: number }).needsYou;
}

function sentToManager(harness: Harness): string[] {
  return harness.inspection.sdk
    .callsTo("threads.send")
    .map((call) => JSON.stringify(call[0]))
    .filter((text) => text.includes('"thr-1"'));
}

test("idle without a report fails the step, tells the Manager and counts a rework", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const scout = await spawnRole(harness, runId, "scout");
  expect((await settle(harness, scout, "idle")).errors).toEqual([]);
  const run = await getRun(harness, runId);
  expect(run).toMatchObject({ status: "active", state: "scout" });
  expect(run.steps).toMatchObject([{ role: "scout", status: "failed", attempt: 1 }]);
  const messages = sentToManager(harness);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain("without a report");
  expect(messages[0]).toContain("1 of 3");
  expect(messages[0]).toContain("orch_spawn_role");
  expect(messages[0]).toContain("orch_finish");
  expect(messages[0]).not.toContain("orch_transition");
  const again = await tool(harness, "orch_spawn_role", { runId, role: "scout" });
  expect(again.isError).toBe(false);
  expect(JSON.parse(again.text).attempt).toBe(2);
});

test("a failed thread records the error on the step", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const scout = await spawnRole(harness, runId, "scout");
  await settle(harness, scout, "failed", "provider crashed");
  const run = await getRun(harness, runId);
  expect(run.steps[0].status).toBe("failed");
  const failed = run.events.find((event: { kind: string }) => event.kind === "step_failed");
  expect(failed.payload).toMatchObject({ role: "scout", cause: "failed", error: "provider crashed", count: 1 });
  expect(sentToManager(harness)[0]).toContain("1 of 3");
});

test("the fourth role that ends without a report blocks the run and raises a card", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const before = await needsYou(harness);
  for (let round = 0; round < 4; round += 1) {
    const scout = await spawnRole(harness, runId, "scout");
    await settle(harness, scout, "idle");
    if (round < 3) expect((await getRun(harness, runId)).status).toBe("active");
  }
  expect(await getRun(harness, runId)).toMatchObject({ status: "blocked" });
  expect(await needsYou(harness)).toBe(before + 1);
  expect((await comments(harness)).join("\n")).toContain("without a report");
  expect(sentToManager(harness).at(-1)).toContain("blocked");
});

test("idle after a report and idle of the Manager or a stranger change nothing", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const scout = await spawnRole(harness, runId, "scout");
  await reportRole(harness, scout, "scout");
  const before = await getRun(harness, runId);
  const sends = harness.inspection.sdk.callsTo("threads.send").length;
  for (const thread of [scout, "thr-1", "stranger"]) await settle(harness, thread, "idle");
  expect(await getRun(harness, runId)).toEqual(before);
  expect(harness.inspection.sdk.callsTo("threads.send")).toHaveLength(sends);
});

test("a late report from a thread whose step failed is refused", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const scout = await spawnRole(harness, runId, "scout");
  await settle(harness, scout, "idle");
  const sends = harness.inspection.sdk.callsTo("threads.send").length;
  const late = await reportRole(harness, scout, "scout");
  expect(late.isError).toBe(true);
  expect(late.text).toContain("failed");
  expect(await comments(harness)).toEqual([]);
  expect(harness.inspection.sdk.callsTo("threads.send")).toHaveLength(sends);
  expect((await getRun(harness, runId)).steps[0].status).toBe("failed");
});
