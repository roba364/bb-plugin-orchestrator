import { clearAttention, raiseAttention } from "./attention";
import { profilesOfRun, type EngineContext } from "./context";
import type { RunRow, StepRow } from "./store/runs";
import { nextAfterReport } from "./transitions";

export const HANDOFF_BACKOFF_MS = [60_000, 120_000, 300_000, 900_000];
export const MAX_HANDOFF_ATTEMPTS = 5;

export const HANDOFF_OWNER_ACTION =
  "Open the Manager thread, make sure it can receive messages, then press Retry on the run card";

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function reportHandoffText(run: RunRow, step: StepRow): string {
  const verdict = step.verdict_json ? (JSON.parse(step.verdict_json) as { status: string; summary: string }) : null;
  const status = verdict?.status ?? "unknown";
  const head = `[orchestrator] ${run.task_key} · ${step.role} reported ${status}\n${verdict?.summary ?? ""}`;
  const profiles = profilesOfRun(run);
  if (!profiles.ok) return head;
  const chain = profiles.chains.get(run.chain);
  const longLived = profiles.roles.get(step.role)?.longLived === true;
  const allowed = chain
    ? nextAfterReport(
        longLived
          ? {
              ...chain,
              transitions: {
                ...chain.transitions,
                [run.state]: (chain.transitions[run.state] ?? []).filter((to) => to !== "done"),
              },
            }
          : chain,
        run.state,
        status,
      )
    : "";
  const location = `Artifact: ${step.artifact_path} (branch ${run.worktree_branch ?? "unknown"})`;
  return `${head}\n${location}\nAllowed next: ${allowed}`;
}

export function failureHandoffText(context: EngineContext, run: RunRow, step: StepRow): string {
  const failed = context.store
    .listEvents(run.id)
    .filter((event) => event.kind === "step_failed")
    .map((event) => JSON.parse(event.payload_json) as { stepId: string; cause: string; count: number })
    .find((payload) => payload.stepId === step.id);
  const profiles = profilesOfRun(run);
  const max = profiles.ok ? (profiles.chains.get(run.chain)?.maxRework ?? 0) : 0;
  return `[orchestrator] ${run.task_key} · ${step.role} ended without a report (${failed?.cause ?? "unknown"}); attempt ${step.attempt} failed; rework ${failed?.count ?? 0} of ${max}. Re-spawn ${step.role} with orch_spawn_role, or end the run with orch_finish blocked.`;
}

function supersededBy(context: EngineContext, run: RunRow, step: StepRow): boolean {
  const { store } = context;
  if (run.status !== "active") return true;
  if (store.runningStep(run.id)) return true;
  if (store.latestStep(run.id)?.id !== step.id) return true;
  return run.state !== step.role;
}

export async function attemptHandoff(context: EngineContext, stepId: string): Promise<string | null> {
  const { store, bb } = context;
  const step = store.getStep(stepId);
  if (!step || step.status === "running" || step.handoff_delivered_at !== null) return null;
  const run = store.getRun(step.run_id);
  if (!run || run.status !== "active") return null;
  if (supersededBy(context, run, step)) {
    if (store.markHandoffDelivered(step.id)) store.recordEvent(run.id, "handoff_superseded", { stepId: step.id });
    return null;
  }
  const attempt = store.claimHandoffAttempt(step.id);
  if (attempt === null) return null;
  const text = step.status === "reported" ? reportHandoffText(run, step) : failureHandoffText(context, run, step);
  try {
    await bb.sdk.threads.send({
      threadId: run.manager_thread_id,
      mode: "auto",
      input: [{ type: "text", text, mentions: [] }],
    });
  } catch (error) {
    const reason = reasonOf(error);
    store.recordEvent(run.id, "manager_notify_failed", { reason, stepId: step.id, attempt });
    const nextAt = attempt < MAX_HANDOFF_ATTEMPTS ? Date.now() + HANDOFF_BACKOFF_MS[attempt - 1]! : null;
    store.markHandoffFailed(step.id, reason, nextAt);
    if (attempt >= MAX_HANDOFF_ATTEMPTS) {
      store.recordEvent(run.id, "delivery_stalled", { stepId: step.id, attempts: attempt, reason });
      await raiseAttention(context, run, { kind: "delivery_stalled", reason, action: HANDOFF_OWNER_ACTION });
    }
    return `Manager notification failed: ${reason}`;
  }
  store.markHandoffDelivered(step.id);
  store.recordEvent(run.id, "handoff_delivered", { stepId: step.id, attempt });
  clearAttention(context, run.id, "delivery_stalled");
  return null;
}

export async function deliverHandoff(context: EngineContext, stepId: string): Promise<string | null> {
  const release = context.reserve(`handoff:${stepId}`);
  if (!release) return null;
  try {
    return await attemptHandoff(context, stepId);
  } finally {
    release();
  }
}
