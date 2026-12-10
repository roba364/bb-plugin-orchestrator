import { randomUUID } from "node:crypto";

import type { EngineContext } from "./context";
import type { RunRow, SpawnRow, StepRow } from "./store/runs";

export function beginSpawn(context: EngineContext, run: RunRow, role: string): SpawnRow {
  const { store } = context;
  const id = randomUUID();
  if (!store.createSpawn({ id, runId: run.id, role, managerThreadId: run.manager_thread_id })) {
    const stale = store.pendingSpawnForRun(run.id);
    if (stale) store.markSpawn(stale.id, "lost", "superseded by a new start");
    store.createSpawn({ id, runId: run.id, role, managerThreadId: run.manager_thread_id });
  }
  return store.getSpawn(id)!;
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
