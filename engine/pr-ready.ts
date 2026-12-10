import type { EngineContext } from "./context";
import type { PrView, ReviewThread } from "./pr";
import type { ReadyRow, RunRow } from "./store/runs";

export const READY_CONFIRMATIONS = 2;

export type Readiness = { verdict: "ready" } | { verdict: "not_ready"; reason: string } | { verdict: "unknown" };

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function prReadiness(view: PrView, _threads: ReviewThread[], _watcherPending: boolean): Readiness {
  if (view.isDraft === true) return { verdict: "not_ready", reason: "draft" };
  if (view.isDraft === false && view.mergeStateStatus === "CLEAN") return { verdict: "ready" };
  return { verdict: "unknown" };
}

async function retract(context: EngineContext, run: RunRow, row: ReadyRow, reason: string): Promise<void> {
  const { store } = context;
  store.deleteReady(run.id);
  if (row.state !== "notified") return;
  store.recordEvent(run.id, "pr_ready_retracted", { reason, head: row.head });
}

export async function retireReady(context: EngineContext, run: RunRow, reason: string): Promise<void> {
  const row = context.store.getReady(run.id);
  if (row) await retract(context, run, row, reason);
}

export async function retireLeft(context: EngineContext): Promise<void> {
  for (const row of context.store.listReady()) {
    const release = context.reserve(`run:${row.run_id}`);
    if (!release) continue;
    try {
      const run = context.store.getRun(row.run_id);
      if (run && run.status === "active" && run.state === "watcher" && run.pr_url) continue;
      const current = context.store.getReady(row.run_id);
      if (current && run) await retract(context, run, current, "run_left");
      else if (current) context.store.deleteReady(row.run_id);
    } finally {
      release();
    }
  }
}

async function notify(context: EngineContext, run: RunRow, head: string): Promise<void> {
  const { store } = context;
  let itemId: string | null = null;
  try {
    const id = await context.needsYou({
      task: run.task_key,
      question: `Run ${run.id.slice(0, 8)} of ${run.task_key}: PR is ready for your merge: ${run.pr_url}. Action: review and merge it; the run finishes by itself after the merge.`,
      taskKey: run.task_key,
      threadId: run.manager_thread_id,
      projectId: run.project_id,
    });
    itemId = typeof id === "string" ? id : null;
  } catch (error) {
    store.recordEvent(run.id, "pr_ready_notify_failed", { reason: reasonOf(error), head });
    return;
  }
  store.setReadyNotified(run.id, head, itemId);
  store.recordEvent(run.id, "pr_ready_notified", { head, itemId });
}

export async function syncReadiness(
  context: EngineContext,
  run: RunRow,
  view: PrView,
  threads: ReviewThread[],
): Promise<void> {
  const { store } = context;
  const readiness = prReadiness(view, threads, false);
  const head = view.headRefOid;
  let row = store.getReady(run.id);
  if (row && row.head !== head) {
    await retract(context, run, row, "head_changed");
    row = undefined;
  }
  if (readiness.verdict === "not_ready") {
    if (row) await retract(context, run, row, `not_ready:${readiness.reason}`);
    return;
  }
  if (readiness.verdict === "unknown") {
    if (row?.state === "candidate") store.deleteReady(run.id);
    return;
  }
  if (!row) {
    store.setReadyCandidate(run.id, head);
    return;
  }
  if (row.state === "candidate") await notify(context, run, head);
}
