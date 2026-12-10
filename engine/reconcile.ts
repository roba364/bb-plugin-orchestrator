import type { EngineContext } from "./context";
import { settleStep, type SettleCause } from "./settle";
import { resolveSpawns } from "./spawns";
import { sweepRuns } from "./sweep";
import { backfillUsage } from "./usage";

function isMissing(error: unknown): boolean {
  const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
  return status === 404 || code === "thread_not_found";
}

export async function settleRunningSteps(context: EngineContext): Promise<void> {
  for (const step of context.store.listRunningSteps()) {
    let cause: SettleCause;
    let error: string | null = null;
    try {
      const thread = await context.bb.sdk.threads.get({ threadId: step.thread_id });
      const display = thread.runtime.displayStatus;
      if (thread.status === "error" || display === "error" || thread.runtime.failure === "provisioning") {
        cause = "failed";
      } else if (thread.status === "idle" && display === "idle") cause = "idle";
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

export async function sweepAll(context: EngineContext): Promise<void> {
  await resolveSpawns(context);
  await settleRunningSteps(context);
  await sweepRuns(context);
}

export async function reconcileRunningSteps(context: EngineContext): Promise<void> {
  await sweepAll(context);
  await backfillUsage(context);
}
