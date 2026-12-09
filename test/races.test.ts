import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { expect, test } from "vitest";

import {
  activate,
  BRANCH,
  envDir,
  getRun,
  launch,
  startRun,
  tick,
  tool,
  useEngineHarness,
} from "./support/engine-harness";

useEngineHarness();

const environment = () => ({ id: "env-1", path: envDir, branchName: BRANCH, hostId: "host-1", status: "ready" });

test("two parallel starts for one task produce one worktree and one run", async () => {
  const harness = await activate();
  await launch(harness);
  harness.sdk.stub("environments.experimental_create", async () => {
    await tick();
    return environment();
  });
  const start = () => tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" });
  const results = await Promise.all([start(), start()]);
  expect(results.filter((result) => !result.isError)).toHaveLength(1);
  expect(harness.inspection.sdk.callsTo("environments.experimental_create")).toHaveLength(1);
});

test("a failed create releases the task so a retry passes", async () => {
  const harness = await activate();
  await launch(harness);
  harness.sdk.stub("environments.experimental_create", async () => {
    await tick();
    throw new Error("no capacity");
  });
  expect((await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" })).isError).toBe(true);
  harness.sdk.stub("environments.experimental_create", () => environment());
  expect((await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" })).isError).toBe(false);
});

test("two parallel spawns of the current role produce one thread and one step", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  let spawned = 10;
  harness.sdk.stub("threads.spawn", async () => {
    await tick();
    return { id: `thr-${++spawned}` };
  });
  const spawn = () => tool(harness, "orch_spawn_role", { runId, role: "scout" });
  const results = await Promise.all([spawn(), spawn()]);
  expect(results.filter((result) => !result.isError)).toHaveLength(1);
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(2);
  expect((await getRun(harness, runId)).steps).toHaveLength(1);
});

test("a failed spawn releases the run so a retry passes", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  harness.sdk.stub("threads.spawn", async () => {
    await tick();
    throw new Error("provider down");
  });
  expect((await tool(harness, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(true);
  expect((await getRun(harness, runId)).steps).toEqual([]);
  harness.sdk.stub("threads.spawn", () => ({ id: "thr-20" }));
  expect((await tool(harness, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(false);
});

test("an idle event that arrives while the spawn is still running finds the step", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  harness.sdk.stub("threads.spawn", async () => {
    await tick();
    return { id: "thr-30" };
  });
  const spawning = tool(harness, "orch_spawn_role", { runId, role: "scout" });
  const event = harness.emitThreadEvent("thread.idle", {
    thread: makeThreadResponse({ id: "thr-30", createdAt: Date.now() + 60_000 }),
    lastAssistantText: null,
  });
  await Promise.all([spawning, event]);
  expect((await getRun(harness, runId)).steps).toMatchObject([{ threadId: "thr-30", status: "failed" }]);
});
