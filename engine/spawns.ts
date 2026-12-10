import { randomUUID } from "node:crypto";

import { blockRun } from "./block";
import type { EngineContext } from "./context";
import { notifyManager } from "./notify";
import type { RunRow, SpawnRow, StepRow } from "./store/runs";

const MAX_RESOLVE_FAILURES = 5;
const LIST_LIMIT = 100;
export const SPAWN_RESOLVE_AFTER_MS = 120_000;
const METADATA_CHUNK = 50;

export function beginSpawn(context: EngineContext, run: RunRow, role: string): SpawnRow {
  const { store } = context;
  const id = randomUUID();
  store.createSpawn({ id, runId: run.id, role, managerThreadId: run.manager_thread_id });
  return store.getSpawn(id)!;
}

export type SpawnOutcome =
  | { kind: "bound"; step: StepRow }
  | { kind: "lost" }
  | { kind: "conflict"; reason: string }
  | { kind: "unreadable"; reason: string };

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function findCreated(context: EngineContext, spawn: SpawnRow): Promise<string[]> {
  const { bb, store } = context;
  const candidates: string[] = [];
  for (let offset = 0; ; offset += LIST_LIMIT) {
    const page = await bb.sdk.threads.list({
      parentThreadId: spawn.manager_thread_id,
      limit: LIST_LIMIT,
      offset,
      includeHidden: true,
    });
    for (const thread of page) if (!store.stepForSpawnThread(thread.id)) candidates.push(thread.id);
    if (page.length < LIST_LIMIT) break;
  }
  const found: string[] = [];
  for (let from = 0; from < candidates.length; from += METADATA_CHUNK) {
    const listed = await bb.sdk.threads.experimental_listPluginMetadata({
      threadIds: candidates.slice(from, from + METADATA_CHUNK),
    });
    for (const entry of listed.threads) {
      if ((entry.metadata as Record<string, unknown> | undefined)?.spawnId === spawn.id) found.push(entry.threadId);
    }
  }
  return found;
}

export async function resolveSpawn(context: EngineContext, spawn: SpawnRow): Promise<SpawnOutcome> {
  const { store } = context;
  const run = store.getRun(spawn.run_id);
  if (!run || run.status !== "active") {
    store.markSpawn(spawn.id, "lost", "the run is no longer active");
    return { kind: "lost" };
  }
  let found: string[];
  try {
    found = await findCreated(context, spawn);
  } catch (error) {
    const reason = reasonOf(error);
    const failures = store.failSpawnResolution(spawn.id);
    if (failures < MAX_RESOLVE_FAILURES) return { kind: "unreadable", reason };
    return conflict(context, run, spawn, `cannot verify whether the start of ${spawn.role} created a thread: ${reason}`);
  }
  if (found.length === 0) {
    store.markSpawn(spawn.id, "lost", "no thread was created");
    store.recordEvent(run.id, "spawn_lost", { spawnId: spawn.id, role: spawn.role });
    return { kind: "lost" };
  }
  if (found.length > 1) {
    return conflict(context, run, spawn, `two threads were created for one start of ${spawn.role}: ${found.join(", ")}`);
  }
  const step = adoptSpawn(context, spawn, found[0]!);
  if (!step) return { kind: "lost" };
  store.recordEvent(run.id, "spawn_adopted", { spawnId: spawn.id, threadId: found[0] });
  return { kind: "bound", step };
}

async function conflict(
  context: EngineContext,
  run: RunRow,
  spawn: SpawnRow,
  reason: string,
): Promise<SpawnOutcome> {
  const { store } = context;
  store.markSpawn(spawn.id, "conflict", reason);
  if (await blockRun(context, run, reason, "spawn_conflict")) {
    await notifyManager(context, run, `[orchestrator] ${run.task_key} · run blocked: ${reason}`);
  }
  return { kind: "conflict", reason };
}

export async function resolveSpawns(context: EngineContext): Promise<void> {
  for (const spawn of context.store.pendingSpawns()) {
    if (context.isReserved(`run:${spawn.run_id}`)) continue;
    if (Date.now() - spawn.created_at < SPAWN_RESOLVE_AFTER_MS) continue;
    await resolveSpawn(context, spawn);
  }
}

export function adoptSpawn(context: EngineContext, spawn: SpawnRow, threadId: string): StepRow | null {
  const { store } = context;
  const step = store.bindSpawn(spawn.id, threadId);
  if (step) {
    store.recordEvent(spawn.run_id, "step_started", { role: step.role, threadId, attempt: step.attempt });
    return step;
  }
  return store.stepForSpawnThread(threadId) ?? null;
}

export async function adoptByEvent(
  context: EngineContext,
  thread: { id: string; parentThreadId: string | null },
): Promise<StepRow | null> {
  const { store, bb } = context;
  const candidates = store.pendingSpawns().filter((spawn) => spawn.manager_thread_id === thread.parentThreadId);
  if (candidates.length === 0) return null;
  let metadata: Record<string, unknown>;
  try {
    metadata = (await bb.sdk.threads.getPluginMetadata({ threadId: thread.id })) as Record<string, unknown>;
  } catch {
    return null;
  }
  const match = candidates.find((spawn) => spawn.id === metadata?.spawnId);
  if (!match) return null;
  const step = store.bindSpawn(match.id, thread.id);
  if (!step) return null;
  store.recordEvent(match.run_id, "step_started", { role: step.role, threadId: thread.id, attempt: step.attempt });
  return step;
}
