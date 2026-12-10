import type { EngineContext } from "./context";
import { deliverHandoff, MAX_HANDOFF_ATTEMPTS } from "./handoff";
import { checkManager } from "./manager-recovery";

export async function sweepRun(context: EngineContext, runId: string): Promise<void> {
  const { store } = context;
  if (context.isReserved(`run:${runId}`)) return;
  const run = store.getRun(runId);
  if (!run || run.status !== "active") return;
  await checkManager(context, run);
  const now = Date.now();
  for (const step of store.listUndeliveredHandoffs().filter((entry) => entry.run_id === runId)) {
    if (step.handoff_attempts >= MAX_HANDOFF_ATTEMPTS) continue;
    if (step.handoff_next_at !== null && step.handoff_next_at > now) continue;
    await deliverHandoff(context, step.id);
  }
}

export async function sweepRuns(context: EngineContext): Promise<void> {
  for (const run of context.store.listActiveRuns()) await sweepRun(context, run.id);
}
