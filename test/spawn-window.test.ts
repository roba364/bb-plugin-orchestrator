import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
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
import { SPAWN_RESOLVE_AFTER_MS } from "../engine/spawns";
import { advance, clock, MINUTE, reloadHost } from "./support/handoff";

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

type Listed = { id: string; parentThreadId: string; metadata: unknown; status: string };

function registry() {
  const threads: Listed[] = [];
  const attach = (harness: Harness) => {
    harness.sdk.stub("threads.list", ({ parentThreadId, limit, offset }: { parentThreadId?: string; limit: number; offset?: number }) =>
      threads
        .filter((entry) => entry.parentThreadId === parentThreadId)
        .slice(offset ?? 0, (offset ?? 0) + limit)
        .map((entry) => makeThreadResponse({ id: entry.id, parentThreadId: entry.parentThreadId, status: entry.status as never })),
    );
    harness.sdk.stub("threads.experimental_listPluginMetadata", ({ threadIds }: { threadIds: string[] }) => ({
      threads: threads.filter((entry) => threadIds.includes(entry.id)).map((entry) => ({ threadId: entry.id, metadata: entry.metadata })),
    }));
    harness.sdk.stub("threads.getPluginMetadata", ({ threadId }: { threadId: string }) =>
      threads.find((entry) => entry.id === threadId)?.metadata ?? {},
    );
  };
  const create = (id: string, input: { parentThreadId: string; pluginMetadata: unknown }, status = "active") => {
    threads.push({ id, parentThreadId: input.parentThreadId, metadata: input.pluginMetadata, status });
  };
  return { threads, attach, create };
}

function losingSpawn(harness: Harness, created: ReturnType<typeof registry>, ids: string[]) {
  const queue = [...ids];
  harness.sdk.stub("threads.spawn", (input: { parentThreadId: string; pluginMetadata: unknown }) => {
    for (const id of queue.splice(0)) created.create(id, input);
    throw new Error("connection reset");
  });
}

test("a thread created before the plugin stored its id is adopted after a reload", async () => {
  clock();
  const h = await activate();
  const threads = registry();
  threads.attach(h);
  const { runId } = await startRun(h, "research");
  losingSpawn(h, threads, ["thr-orphan"]);
  const lost = await tool(h, "orch_spawn_role", { runId, role: "scout" });
  expect(lost.isError).toBe(true);
  expect(h.inspection.sdk.callsTo("threads.spawn")).toHaveLength(2);
  expect((await getRun(h, runId)).steps).toHaveLength(0);
  const next = await reloadHost(h);
  advance(SPAWN_RESOLVE_AFTER_MS + MINUTE);
  threads.attach(next);
  await next.runService("orch-reconcile").done;
  const run = await getRun(next, runId);
  expect(run.steps).toMatchObject([{ threadId: "thr-orphan", role: "scout", status: "running" }]);
  expect(next.inspection.sdk.callsTo("threads.spawn")).toHaveLength(0);
});

test("a thread created before the plugin stored its id and failed since is settled once after a reload", async () => {
  clock();
  const h = await activate();
  const threads = registry();
  threads.attach(h);
  const { runId } = await startRun(h, "research");
  losingSpawn(h, threads, ["thr-orphan"]);
  await tool(h, "orch_spawn_role", { runId, role: "scout" });
  const next = await reloadHost(h);
  advance(SPAWN_RESOLVE_AFTER_MS + MINUTE);
  threads.attach(next);
  next.sdk.stub("threads.get", ({ threadId }: { threadId: string }) =>
    makeThreadResponse({ id: threadId, status: "error" }),
  );
  await next.runService("orch-reconcile").done;
  await next.runSchedule("orch-sweep");
  const run = await getRun(next, runId);
  expect(run.steps).toMatchObject([{ threadId: "thr-orphan", status: "failed" }]);
  expect(failures(run)).toHaveLength(1);
  expect(sentToManager(next)).toHaveLength(1);
});

test("a repeated command after the lost answer does not start a second executor", async () => {
  const h = await activate();
  const threads = registry();
  threads.attach(h);
  const { runId } = await startRun(h, "research");
  losingSpawn(h, threads, ["thr-orphan"]);
  expect((await tool(h, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(true);
  const again = await tool(h, "orch_spawn_role", { runId, role: "scout" });
  expect(again.isError).toBe(false);
  expect(JSON.parse(again.text)).toMatchObject({ threadId: "thr-orphan", role: "scout", attempt: 1 });
  expect(h.inspection.sdk.callsTo("threads.spawn")).toHaveLength(2);
  expect((await getRun(h, runId)).steps).toHaveLength(1);
});

test("a spawn that created no thread leaves the run free for a retry", async () => {
  const h = await activate();
  const threads = registry();
  threads.attach(h);
  const { runId } = await startRun(h, "research");
  losingSpawn(h, threads, []);
  expect((await tool(h, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(true);
  h.sdk.stub("threads.spawn", () => ({ id: "thr-fresh" }));
  const retry = await tool(h, "orch_spawn_role", { runId, role: "scout" });
  expect(retry.isError).toBe(false);
  expect(JSON.parse(retry.text).threadId).toBe("thr-fresh");
  expect(h.inspection.sdk.callsTo("threads.spawn")).toHaveLength(3);
  expect((await getRun(h, runId)).steps).toHaveLength(1);
});

test("two threads for one start stop the run for review", async () => {
  clock();
  const h = await activate();
  const threads = registry();
  threads.attach(h);
  const { runId } = await startRun(h, "research");
  const before = ((await h.callRpc("attention")) as { needsYou: number }).needsYou;
  losingSpawn(h, threads, ["thr-a", "thr-b"]);
  await tool(h, "orch_spawn_role", { runId, role: "scout" });
  advance(SPAWN_RESOLVE_AFTER_MS + MINUTE);
  await h.runSchedule("orch-sweep");
  const run = await getRun(h, runId);
  expect(run.status).toBe("blocked");
  expect(run.steps).toHaveLength(0);
  const finished = run.events.find((event: { kind: string }) => event.kind === "run_finished");
  expect(finished.payload.reason).toContain("thr-a");
  expect(finished.payload.reason).toContain("thr-b");
  expect(((await h.callRpc("attention")) as { needsYou: number }).needsYou).toBe(before + 1);
});

test("a lost thread on the second page of the Manager's children is adopted", async () => {
  const h = await activate();
  const threads = registry();
  threads.attach(h);
  const { runId } = await startRun(h, "research");
  for (let index = 0; index < 120; index += 1) {
    threads.create(`thr-old-${index}`, { parentThreadId: "thr-1", pluginMetadata: { role: "scout", runId: "other", spawnId: `old-${index}` } });
  }
  losingSpawn(h, threads, ["thr-orphan"]);
  expect((await tool(h, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(true);
  const again = await tool(h, "orch_spawn_role", { runId, role: "scout" });
  expect(again.isError).toBe(false);
  expect(JSON.parse(again.text).threadId).toBe("thr-orphan");
  expect(h.inspection.sdk.callsTo("threads.spawn")).toHaveLength(2);
  expect((await getRun(h, runId)).steps).toHaveLength(1);
});

test("a read failure on a later page is not taken for a lost spawn", async () => {
  const h = await activate();
  const threads = registry();
  threads.attach(h);
  const { runId } = await startRun(h, "research");
  for (let index = 0; index < 120; index += 1) {
    threads.create(`thr-old-${index}`, { parentThreadId: "thr-1", pluginMetadata: { spawnId: `old-${index}` } });
  }
  losingSpawn(h, threads, ["thr-orphan"]);
  await tool(h, "orch_spawn_role", { runId, role: "scout" });
  h.sdk.stub("threads.list", ({ offset }: { offset?: number }) => {
    if ((offset ?? 0) > 0) throw new Error("page unavailable");
    return threads.threads.slice(0, 100).map((entry) => makeThreadResponse({ id: entry.id, parentThreadId: entry.parentThreadId }));
  });
  const again = await tool(h, "orch_spawn_role", { runId, role: "scout" });
  expect(again.isError).toBe(true);
  expect(again.text).toContain("cannot verify");
  expect(h.inspection.sdk.callsTo("threads.spawn")).toHaveLength(2);
});

test("the sweep leaves a young spawn intent alone and a repeated command resolves it at once", async () => {
  clock();
  const h = await activate();
  const threads = registry();
  threads.attach(h);
  const { runId } = await startRun(h, "research");
  losingSpawn(h, threads, ["thr-orphan"]);
  await tool(h, "orch_spawn_role", { runId, role: "scout" });
  advance(SPAWN_RESOLVE_AFTER_MS - MINUTE);
  await h.runSchedule("orch-sweep");
  expect((await getRun(h, runId)).steps).toHaveLength(0);
  advance(2 * MINUTE);
  await h.runSchedule("orch-sweep");
  expect((await getRun(h, runId)).steps).toMatchObject([{ threadId: "thr-orphan" }]);
});
