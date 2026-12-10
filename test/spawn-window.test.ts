import { expect, test } from "vitest";

import {
  activate,
  driveTo,
  getRun,
  settle,
  spawnRole,
  startRun,
  tool,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

function sentToManager(harness: Harness): string[] {
  return harness.inspection.sdk
    .callsTo("threads.send")
    .map((call) => JSON.stringify(call[0]))
    .filter((text) => text.includes('"thr-1"'));
}

async function spawnWithEarlyEvent(
  harness: Harness,
  runId: string,
  role: string,
  options: { kind: "failed" | "idle"; parentThreadId?: string },
) {
  const metadata = new Map<string, unknown>();
  const lookups: string[] = [];
  harness.sdk.stub("threads.spawn", async (input: { pluginMetadata: unknown }) => {
    metadata.set("thr-early", input.pluginMetadata);
    await settle(harness, "thr-early", options.kind, "provider startup failed", {
      parentThreadId: options.parentThreadId ?? "thr-1",
    });
    return { id: "thr-early" };
  });
  harness.sdk.stub("threads.getPluginMetadata", ({ threadId }: { threadId: string }) => {
    lookups.push(threadId);
    return metadata.get(threadId) ?? {};
  });
  const result = await tool(harness, "orch_spawn_role", { runId, role });
  return { result, lookups };
}

function failures(run: { events: { kind: string; payload: unknown }[] }) {
  return run.events.filter((event) => event.kind === "step_failed");
}

test("a terminal event before threads.spawn returns settles the attempt", async () => {
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const { result } = await spawnWithEarlyEvent(h, runId, "scout", { kind: "failed" });
  expect(result.isError).toBe(false);
  expect(JSON.parse(result.text)).toMatchObject({ threadId: "thr-early", role: "scout", attempt: 1 });
  const run = await getRun(h, runId);
  expect(run.steps).toHaveLength(1);
  expect(run.steps[0]).toMatchObject({ threadId: "thr-early", status: "failed" });
  expect(failures(run)).toHaveLength(1);
  expect(failures(run)[0]!.payload).toMatchObject({ count: 1, cause: "failed" });
  expect(run.reworks).toMatchObject([{ loop: "scout>scout", count: 1 }]);
  const sent = sentToManager(h);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain("without a report");
});

test("an early idle fails a normal role the same way", async () => {
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const { result } = await spawnWithEarlyEvent(h, runId, "scout", { kind: "idle" });
  expect(result.isError).toBe(false);
  const run = await getRun(h, runId);
  expect(run.steps).toMatchObject([{ threadId: "thr-early", status: "failed" }]);
  expect(failures(run)).toHaveLength(1);
  expect(failures(run)[0]!.payload).toMatchObject({ count: 1, cause: "idle" });
  expect(sentToManager(h)).toHaveLength(1);
});

test("an early idle of the resident watcher keeps it running", async () => {
  const h = await activate();
  const { runId } = await startRun(h, "oneshot");
  await driveTo(h, runId, "watcher");
  const sends = sentToManager(h).length;
  const { result } = await spawnWithEarlyEvent(h, runId, "watcher", { kind: "idle" });
  expect(result.isError).toBe(false);
  const run = await getRun(h, runId);
  expect(run.steps.at(-1)).toMatchObject({ threadId: "thr-early", role: "watcher", status: "running" });
  expect(failures(run)).toHaveLength(0);
  expect(run.reworks).toEqual([]);
  expect(sentToManager(h)).toHaveLength(sends);
});

test("an event for a thread of another parent is ignored", async () => {
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const { result, lookups } = await spawnWithEarlyEvent(h, runId, "scout", { kind: "failed", parentThreadId: "thr-other" });
  expect(result.isError).toBe(false);
  expect(lookups).toEqual([]);
  const run = await getRun(h, runId);
  expect(run.steps).toMatchObject([{ threadId: "thr-early", status: "running" }]);
  expect(failures(run)).toHaveLength(0);
  expect(sentToManager(h)).toHaveLength(0);
});

test("the event arriving after spawn returns is handled as before", async () => {
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  await settle(h, scout, "failed", "boom", { parentThreadId: "thr-1" });
  const run = await getRun(h, runId);
  expect(run.steps).toMatchObject([{ threadId: scout, status: "failed" }]);
  expect(failures(run)).toHaveLength(1);
  expect(sentToManager(h)).toHaveLength(1);
});
