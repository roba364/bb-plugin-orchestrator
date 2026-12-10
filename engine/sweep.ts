import type { EngineContext } from "./context";
import { deliverHandoff, MAX_HANDOFF_ATTEMPTS } from "./handoff";

export async function sweepRuns(context: EngineContext): Promise<void> {
  const { store } = context;
  const now = Date.now();
  for (const step of store.listUndeliveredHandoffs()) {
    if (context.isReserved(`run:${step.run_id}`)) continue;
    if (step.handoff_attempts >= MAX_HANDOFF_ATTEMPTS) continue;
    if (step.handoff_next_at !== null && step.handoff_next_at > now) continue;
    await deliverHandoff(context, step.id);
  }
}
