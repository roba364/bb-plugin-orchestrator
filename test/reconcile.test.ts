import { experimental_BbHttpError as BbHttpError } from "@get-bb/plugin-sdk";
import { expect, test, vi } from "vitest";

import plugin from "../server";
import {
  activate,
  adopt,
  getRun,
  reportRole,
  settle,
  spawnRole,
  startRun,
  stubSdk,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

async function reload(harness: Harness, threads: (input: { threadId: string }) => unknown) {
  const next = await harness.lifecycle.reload(plugin);
  adopt(next);
  const fresh = next.harness;
  stubSdk(fresh, 50);
  const get = vi.fn(threads);
  fresh.sdk.stub("threads.get", get);
  await fresh.runService("orch-reconcile").done;
  return { harness: fresh, calls: get.mock.calls.map((call) => call[0].threadId) };
}

async function needsYou(harness: Harness): Promise<number> {
  return ((await harness.callRpc("attention")) as { needsYou: number }).needsYou;
}

async function seed() {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const scout = await spawnRole(harness, runId, "scout");
  return { harness, runId, scout };
}

function sentToManager(harness: Harness): string[] {
  return harness.inspection.sdk
    .callsTo("threads.send")
    .map((call) => JSON.stringify(call[0]))
    .filter((text) => text.includes('"thr-1"'));
}

const runtime = (displayStatus: string, failure: string | null = null) => ({ displayStatus, failure });

test.each([
  ["idle", (id: string) => ({ id, status: "idle", runtime: runtime("idle") }), "idle"],
  ["error", (id: string) => ({ id, status: "error", runtime: runtime("error") }), "failed"],
  [
    "a provisioning failure",
    (id: string) => ({ id, status: "pending", runtime: runtime("error", "provisioning") }),
    "failed",
  ],
])("a running step whose thread is %s is failed after a reload", async (_name, answer, cause) => {
  const { harness, runId, scout } = await seed();
  const { harness: fresh } = await reload(harness, ({ threadId }) => answer(threadId));
  const run = await getRun(fresh, runId);
  expect(run.steps).toMatchObject([{ id: expect.any(String), status: "failed", threadId: scout }]);
  const failed = run.events.find((event: { kind: string }) => event.kind === "step_failed");
  expect(failed.payload).toMatchObject({ cause, count: 1 });
  const message = sentToManager(fresh);
  expect(message).toHaveLength(1);
  expect(message[0]).toContain("without a report");
  expect(message[0]).toContain("1 of 3");
  expect(message[0]).not.toContain("orch_transition");
  expect(run.status).toBe("active");
});

test("a running step whose thread is gone is failed after a reload", async () => {
  const { harness, runId } = await seed();
  const { harness: fresh } = await reload(harness, () => {
    throw new BbHttpError({ message: "thread not found", status: 404, code: "thread_not_found", body: null });
  });
  const run = await getRun(fresh, runId);
  expect(run.steps[0].status).toBe("failed");
  expect(run.events.find((event: { kind: string }) => event.kind === "step_failed").payload).toMatchObject({
    cause: "missing",
  });
});

test("an active thread and a read error leave the step alone", async () => {
  const { harness, runId } = await seed();
  const { harness: active } = await reload(harness, ({ threadId }) => ({
    id: threadId,
    status: "active",
    runtime: runtime("active"),
  }));
  expect((await getRun(active, runId)).steps[0].status).toBe("running");
  let current = active;
  for (const [status, display] of [["pending", "waiting-for-host"], ["starting", "provisioning"], ["stopping", "stopping"]]) {
    const { harness: waiting } = await reload(current, ({ threadId }) => ({
      id: threadId,
      status,
      runtime: runtime(display),
    }));
    expect((await getRun(waiting, runId)).steps[0].status).toBe("running");
    current = waiting;
  }
  const { harness: broken } = await reload(current, () => {
    throw new Error("network down");
  });
  expect((await getRun(broken, runId)).steps[0].status).toBe("running");
  expect(sentToManager(broken)).toHaveLength(0);
});

test("reported steps and finished runs are not polled", async () => {
  const harness = await activate();
  const first = await startRun(harness, "implement");
  const scout = await spawnRole(harness, first.runId, "scout");
  await reportRole(harness, scout, "scout");
  const { calls } = await reload(harness, ({ threadId }) => ({ id: threadId, status: "idle", runtime: runtime("idle") }));
  expect(calls.filter((threadId) => threadId !== "thr-1")).toEqual([]);
});

test("a blocked run is not polled", async () => {
  const { harness, runId, scout } = await seed();
  await settle(harness, scout, "idle");
  const again = await spawnRole(harness, runId, "scout");
  await settle(harness, again, "idle");
  const third = await spawnRole(harness, runId, "scout");
  await settle(harness, third, "idle");
  const fourth = await spawnRole(harness, runId, "scout");
  await settle(harness, fourth, "idle");
  expect((await getRun(harness, runId)).status).toBe("blocked");
  const { calls } = await reload(harness, ({ threadId }) => ({ id: threadId, status: "idle", runtime: runtime("idle") }));
  expect(calls).toEqual([]);
});

test("the fourth failure found by the reconcile blocks the run with a card", async () => {
  const { harness, runId, scout } = await seed();
  await settle(harness, scout, "idle");
  for (let round = 0; round < 2; round += 1) {
    const thread = await spawnRole(harness, runId, "scout");
    await settle(harness, thread, "idle");
  }
  await spawnRole(harness, runId, "scout");
  const before = await needsYou(harness);
  const { harness: fresh } = await reload(harness, ({ threadId }) => ({ id: threadId, status: "idle", runtime: runtime("idle") }));
  expect(await getRun(fresh, runId)).toMatchObject({ status: "blocked" });
  expect(await needsYou(fresh)).toBe(before + 1);
});
