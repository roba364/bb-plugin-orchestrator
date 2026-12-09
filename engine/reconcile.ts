import type { EngineContext } from "./context";
import { settleStep, type SettleCause } from "./settle";

function isMissing(error: unknown): boolean {
  const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
  return status === 404 || code === "thread_not_found";
}

export async function reconcileRunningSteps(context: EngineContext): Promise<void> {
  for (const step of context.store.listRunningSteps()) {
    let cause: SettleCause;
    let error: string | null = null;
    try {
      const thread = await context.bb.sdk.threads.get({ threadId: step.thread_id });
      if (thread.status === "idle") cause = "idle";
      else if (thread.status === "error") cause = "failed";
      else continue;
    } catch (failure) {
      if (!isMissing(failure)) continue;
      cause = "missing";
      error = "thread not found";
    }
    const run = context.store.getRun(step.run_id);
    if (run) await settleStep(context, run, step, cause, error);
  }
}
