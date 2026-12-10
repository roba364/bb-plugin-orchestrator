import type { EngineContext } from "./context";
import type { RunRow } from "./store/runs";

export type AttentionKind = "delivery_stalled" | "manager_lost" | "manager_idle";

export type Attention = { kind: AttentionKind; reason: string; action: string; at: number };

export function attentionOf(run: RunRow): Attention | null {
  return run.attention_json ? (JSON.parse(run.attention_json) as Attention) : null;
}

export async function raiseAttention(
  context: EngineContext,
  run: RunRow,
  input: { kind: AttentionKind; reason: string; action: string },
): Promise<boolean> {
  const { store } = context;
  const current = store.getRun(run.id);
  if (!current || current.status !== "active") return false;
  const raised = attentionOf(current);
  if (raised?.kind === input.kind) return false;
  if (input.kind === "delivery_stalled" && raised?.kind === "manager_lost") return false;
  store.setAttention(run.id, { ...input, at: Date.now() });
  store.recordEvent(run.id, "attention_raised", input);
  try {
    await context.needsYou({
      task: run.task_key,
      question: `Run ${run.id.slice(0, 8)} of ${run.task_key}: ${input.reason}. Action: ${input.action}`,
      taskKey: run.task_key,
      threadId: run.manager_thread_id,
      projectId: run.project_id,
    });
  } catch (error) {
    store.recordEvent(run.id, "needs_you_failed", { reason: error instanceof Error ? error.message : String(error) });
  }
  return true;
}

export function clearAttention(context: EngineContext, runId: string, kind?: AttentionKind): void {
  const run = context.store.getRun(runId);
  if (!run || !run.attention_json) return;
  if (kind && attentionOf(run)?.kind !== kind) return;
  context.store.clearAttention(runId);
  context.store.recordEvent(runId, "attention_cleared", { kind: attentionOf(run)!.kind });
}
