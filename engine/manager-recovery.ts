import { attentionOf, clearAttention, raiseAttention, type AttentionKind } from "./attention";
import { findManagerTask, profilesOf, type EngineContext } from "./context";
import { deliverHandoff, failureHandoffText, reportHandoffText } from "./handoff";
import { spawnManager } from "./manager-spawn";
import type { RunRow, StepRow } from "./store/runs";

export const MANAGER_GRACE_MS = 120_000;
export const MANAGER_IDLE_GRACE_MS = 600_000;
export const MAX_MANAGER_RECOVERIES = 2;

const RETRY_ACTION = "Open the run card, check why the Manager thread cannot work, then press Retry";

export function isMissing(error: unknown): boolean {
  const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
  return status === 404 || code === "thread_not_found";
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const PROGRESS_EVENTS = new Set([
  "run_started",
  "step_started",
  "step_reported",
  "step_failed",
  "transition",
  "manager_replaced",
  "handoff_delivered",
]);

function lastProgress(context: EngineContext, run: RunRow): number {
  const events = context.store.listEvents(run.id).filter((event) => PROGRESS_EVENTS.has(event.kind));
  return events.at(-1)?.ts ?? run.created_at;
}

export type ManagerVerdict =
  | { kind: "hold"; why: string }
  | { kind: "recover"; parentThreadId: string | null }
  | { kind: "owner"; attention: { kind: AttentionKind; reason: string; action: string } };

const hold = (why: string): ManagerVerdict => ({ kind: "hold", why });

export async function classifyManager(context: EngineContext, run: RunRow): Promise<ManagerVerdict> {
  const { store, bb } = context;
  if (store.runningStep(run.id)) return hold("running role");
  let thread;
  try {
    thread = await bb.sdk.threads.get({ threadId: run.manager_thread_id });
  } catch (error) {
    if (!isMissing(error)) return hold("unreadable");
    return {
      kind: "owner",
      attention: {
        kind: "manager_lost",
        reason: "the Manager thread was archived or deleted",
        action: "Restore the Manager thread, then press Retry on the run card",
      },
    };
  }
  if (thread.status !== "error" && thread.status !== "idle") return hold("healthy");
  const lastEvent = lastProgress(context, run);
  try {
    const stops = await bb.sdk.threads.events.list({
      threadId: run.manager_thread_id,
      types: ["system/thread/interrupted"],
      order: "desc",
      limit: 1,
    });
    if (stops[0] && stops[0].createdAt > lastEvent) return hold("user stop");
    const pending = await bb.sdk.threads.interactions.list({ threadId: run.manager_thread_id });
    if (pending.length > 0) return hold("pending question");
  } catch {
    return hold("unreadable");
  }
  const now = Date.now();
  if (thread.status === "idle") {
    if (store.listUndeliveredHandoffs().some((step) => step.run_id === run.id)) return hold("handoff pending");
    const quiet = now - Math.max(thread.updatedAt, lastEvent);
    if (quiet < MANAGER_IDLE_GRACE_MS) return hold("healthy");
    return {
      kind: "owner",
      attention: {
        kind: "manager_idle",
        reason: `the Manager has been idle for ${Math.round(quiet / 60_000)} minutes with no role running`,
        action: "Open the Manager thread and tell it to continue the run",
      },
    };
  }
  if (now - thread.updatedAt < MANAGER_GRACE_MS) return hold("grace");
  if (run.recovery_count >= MAX_MANAGER_RECOVERIES) {
    return {
      kind: "owner",
      attention: {
        kind: "manager_lost",
        reason: `the Manager was lost ${run.recovery_count} times and its replacements did not last`,
        action: RETRY_ACTION,
      },
    };
  }
  return { kind: "recover", parentThreadId: thread.parentThreadId ?? null };
}

function stepLine(step: StepRow): string {
  if (step.status === "running") return `- ${step.role} attempt ${step.attempt}: running`;
  if (step.status === "failed") return `- ${step.role} attempt ${step.attempt}: ended without a report`;
  const verdict = step.verdict_json ? (JSON.parse(step.verdict_json) as { status: string; summary: string }) : null;
  return `- ${step.role} attempt ${step.attempt}: reported ${verdict?.status ?? "unknown"}; ${verdict?.summary ?? ""} (${step.artifact_path ?? "no artifact"})`;
}

export function recoveryBrief(context: EngineContext, run: RunRow): string {
  const steps = context.store.listSteps(run.id);
  const last = steps.at(-1);
  const lines = [
    "## Recovery",
    "The Manager of this run was lost and you replace it. Continue the same run. Do not call orch_start_run.",
    `Run: ${run.id}`,
    `Task: ${run.task_key}`,
    `Chain: ${run.chain}`,
    `state: ${run.state}`,
    "Steps so far:",
    ...(steps.length > 0 ? steps.map(stepLine) : ["- none yet"]),
  ];
  if (last && last.status !== "running" && last.role === run.state) {
    if (last.handoff_delivered_at === null) {
      lines.push("A message about the last step follows; act on it once.");
    } else {
      lines.push(
        "Last step message:",
        last.status === "reported" ? reportHandoffText(run, last) : failureHandoffText(context, run, last),
      );
    }
  } else if (last?.status === "running") {
    lines.push(`${last.role} is running; wait for its report.`);
  } else {
    lines.push(`No role is running: call orch_spawn_role for ${run.state}.`);
  }
  return lines.join("\n");
}

async function recoverManager(context: EngineContext, run: RunRow, parentThreadId: string | null): Promise<void> {
  const { store } = context;
  const release = context.reserve(`run:${run.id}`);
  if (!release) return;
  try {
    const fresh = store.getRun(run.id);
    if (!fresh || fresh.status !== "active" || fresh.manager_thread_id !== run.manager_thread_id) return;
    if (store.runningStep(run.id)) return;
    const old = fresh.manager_thread_id;
    const manager = store.getManager(old);
    const profiles = profilesOf(context);
    const role = profiles.ok ? profiles.roles.get("manager") : undefined;
    if (!manager || !manager.checkout_env_id || !role) {
      await raiseAttention(context, fresh, {
        kind: "manager_lost",
        reason: "the Manager has no recorded checkout or the Manager role is not defined, so it cannot be replaced",
        action: "Start a new Manager for the task and finish this run",
      });
      return;
    }
    const attempt = store.bumpRecovery(run.id);
    store.recordEvent(run.id, "manager_recovery_started", { from: old, attempt });
    const task = await findManagerTask(context, manager).catch(() => null);
    let thread: { id: string };
    try {
      thread = await spawnManager(context, {
        role,
        projectId: manager.project_id,
        parentThreadId: parentThreadId ?? undefined,
        checkoutEnvId: manager.checkout_env_id,
        task: { key: manager.task_key, title: task?.title ?? manager.task_key },
        epic: manager.epic === 1,
        fixedChain: manager.fixed_chain,
        appendix: recoveryBrief(context, fresh),
        pluginMetadata: { recoveryOf: old },
      });
    } catch (error) {
      const reason = reasonOf(error);
      store.recordEvent(run.id, "manager_recovery_failed", { reason, attempt });
      if (attempt >= MAX_MANAGER_RECOVERIES) {
        await raiseAttention(context, fresh, {
          kind: "manager_lost",
          reason: `replacing the Manager failed ${attempt} times: ${reason}`,
          action: RETRY_ACTION,
        });
      }
      return;
    }
    store.createManager(thread.id, manager.project_id, manager.task_key, {
      taskId: manager.task_id,
      epic: manager.epic === 1,
      fixedChain: manager.fixed_chain,
      checkoutEnvId: manager.checkout_env_id,
      checkoutBaseSha: manager.checkout_base_sha,
      checkoutBaseRef: manager.checkout_base_ref,
    });
    if (!store.replaceManager(run.id, old, thread.id)) {
      store.recordEvent(run.id, "manager_replace_lost", { from: old, to: thread.id });
      return;
    }
    store.recordEvent(run.id, "manager_replaced", { from: old, to: thread.id, attempt });
    clearAttention(context, run.id);
    for (const step of store.listUndeliveredHandoffs().filter((entry) => entry.run_id === run.id)) {
      store.resetHandoff(step.id);
      await deliverHandoff(context, step.id);
    }
  } finally {
    release();
  }
}

export async function checkManager(context: EngineContext, run: RunRow): Promise<void> {
  if (context.isReserved(`run:${run.id}`)) return;
  const raised = attentionOf(run);
  if (
    raised &&
    (raised.kind === "manager_lost" || raised.kind === "manager_idle") &&
    lastProgress(context, run) <= raised.at
  ) {
    return;
  }
  const verdict = await classifyManager(context, run);
  if (verdict.kind === "recover") {
    await recoverManager(context, run, verdict.parentThreadId);
    return;
  }
  if (verdict.kind === "owner") {
    await raiseAttention(context, run, verdict.attention);
    return;
  }
  if (verdict.why === "healthy" && attentionOf(run)?.kind === "manager_idle") clearAttention(context, run.id, "manager_idle");
}
