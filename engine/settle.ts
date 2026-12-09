import { blockRun } from "./block";
import { profilesOfRun, type EngineContext } from "./context";
import { notifyManager } from "./notify";
import type { RunRow, StepRow } from "./store/runs";
import { loopKey } from "./transitions";

export type SettleCause = "idle" | "failed" | "missing";

export async function settleStep(
  context: EngineContext,
  run: RunRow,
  step: StepRow,
  cause: SettleCause,
  error: string | null,
): Promise<void> {
  const { store } = context;
  if (cause === "idle") {
    const known = profilesOfRun(run);
    if (known.ok && known.roles.get(step.role)?.longLived) return;
  }
  if (!store.failStep(step.id)) return;
  store.releaseFeedback(step.id);
  const loop = loopKey(step.role, step.role);
  const count = store.bumpRework(run.id, loop);
  store.recordEvent(run.id, "step_failed", { stepId: step.id, role: step.role, cause, error, loop, count });
  const profiles = profilesOfRun(run);
  const key = run.task_key;
  if (!profiles.ok) {
    const reason = profiles.errors.join("; ");
    if (await blockRun(context, run, reason, "no_report")) {
      await notifyManager(context, run, `[orchestrator] ${key} · run blocked: ${reason}`);
    }
    return;
  }
  const max = profiles.chains.get(run.chain)?.maxRework ?? 0;
  if (count > max) {
    const reason = `role ${step.role} ended without a report ${count} times`;
    if (await blockRun(context, run, reason, "no_report")) {
      await notifyManager(context, run, `[orchestrator] ${key} · run blocked: ${reason}`);
    }
    return;
  }
  await notifyManager(
    context,
    run,
    `[orchestrator] ${key} · ${step.role} ended without a report (${cause}); attempt ${step.attempt} failed; rework ${count} of ${max}. Re-spawn ${step.role} with orch_spawn_role, or end the run with orch_finish blocked.`,
  );
}
