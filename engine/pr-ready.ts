import type { EngineContext } from "./context";
import type { PrView, ReviewThread } from "./pr";
import type { ReadyRow, RunRow } from "./store/runs";

export const READY_CONFIRMATIONS = 2;

export type Readiness = { verdict: "ready" } | { verdict: "not_ready"; reason: string } | { verdict: "unknown" };

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

type Reading = "ready" | "not_ready" | "unknown";

const BAD_CONCLUSIONS = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "CANCELLED", "ACTION_REQUIRED", "STALE"]);
const GOOD_CONCLUSIONS = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const PENDING_STATUSES = new Set(["IN_PROGRESS", "QUEUED", "PENDING", "WAITING", "REQUESTED"]);
const BAD_STATES = new Set(["FAILURE", "ERROR"]);
const PENDING_STATES = new Set(["PENDING", "EXPECTED"]);

function checkReading(entry: Record<string, unknown>): Reading {
  if (entry.__typename === "CheckRun") {
    const status = String(entry.status ?? "");
    const conclusion = String(entry.conclusion ?? "");
    if (status !== "COMPLETED") return PENDING_STATUSES.has(status) ? "not_ready" : "unknown";
    if (BAD_CONCLUSIONS.has(conclusion)) return "not_ready";
    return GOOD_CONCLUSIONS.has(conclusion) ? "ready" : "unknown";
  }
  if (entry.__typename === "StatusContext") {
    const state = String(entry.state ?? "");
    if (BAD_STATES.has(state) || PENDING_STATES.has(state)) return "not_ready";
    return state === "SUCCESS" ? "ready" : "unknown";
  }
  return "unknown";
}

function checksReading(view: PrView): Reading {
  if (!view.checksReported) return "unknown";
  const readings = view.statusCheckRollup.map(checkReading);
  if (readings.includes("not_ready")) return "not_ready";
  return readings.includes("unknown") ? "unknown" : "ready";
}

function mergeStateReading(value: string | undefined): Reading {
  if (value === "CLEAN" || value === "HAS_HOOKS") return "ready";
  if (value === "DIRTY" || value === "BLOCKED" || value === "BEHIND" || value === "UNSTABLE" || value === "DRAFT") return "not_ready";
  return "unknown";
}

function reviewReading(value: string | null | undefined): Reading {
  if (value === undefined) return "unknown";
  if (value === null || value === "" || value === "APPROVED") return "ready";
  return value === "CHANGES_REQUESTED" || value === "REVIEW_REQUIRED" ? "not_ready" : "unknown";
}

export function prReadiness(view: PrView, threads: ReviewThread[], watcherPending: boolean): Readiness {
  const readings: [string, Reading][] = [
    ["draft", view.isDraft === undefined ? "unknown" : view.isDraft ? "not_ready" : "ready"],
    ["conflicts", view.mergeable === "MERGEABLE" ? "ready" : view.mergeable === "CONFLICTING" ? "not_ready" : "unknown"],
    ["merge_state", mergeStateReading(view.mergeStateStatus)],
    ["review", reviewReading(view.reviewDecision)],
    ["checks", checksReading(view)],
    ["threads", threads.some((thread) => !thread.isResolved) ? "not_ready" : "ready"],
    ["watcher", watcherPending ? "not_ready" : "ready"],
  ];
  const blocking = readings.find(([, reading]) => reading === "not_ready");
  if (blocking) return { verdict: "not_ready", reason: blocking[0] };
  return readings.some(([, reading]) => reading === "unknown") ? { verdict: "unknown" } : { verdict: "ready" };
}

function watcherPending(context: EngineContext, run: RunRow): boolean {
  const last = context.store.listSteps(run.id).at(-1);
  return last?.role === "watcher" && last.status === "reported";
}

async function retract(context: EngineContext, run: RunRow, row: ReadyRow, reason: string): Promise<boolean> {
  const { store } = context;
  if (row.state === "notified" && row.item_id) {
    try {
      await context.withdrawNeedsYou(row.item_id);
    } catch (error) {
      store.recordEvent(run.id, "pr_ready_withdraw_failed", { reason: reasonOf(error), itemId: row.item_id });
      return false;
    }
  }
  store.deleteReady(run.id);
  if (row.state === "notified") store.recordEvent(run.id, "pr_ready_retracted", { reason, head: row.head });
  return true;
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
      silent: true,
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
  const readiness = prReadiness(view, threads, watcherPending(context, run));
  const head = view.headRefOid;
  let row = store.getReady(run.id);
  if (row && row.head !== head) {
    if (!(await retract(context, run, row, "head_changed"))) return;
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
