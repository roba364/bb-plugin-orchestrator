import { findRunTask, type EngineContext } from "./context";
import { closeResidentSteps } from "./finish";
import { snapshotCi } from "./retro/ci";
import type { RunRow } from "./store/runs";

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function blockRun(
  context: EngineContext,
  run: RunRow,
  reason: string,
  cause: "rework_limit" | "no_report" | "manager" | "pr_closed" | "watcher_stuck" | "spawn_conflict" | "fix_budget",
): Promise<boolean> {
  const { store, tracker } = context;
  if (!store.blockRun(run.id)) return false;
  closeResidentSteps(context, run, `run blocked: ${reason}`);
  store.recordEvent(run.id, "run_finished", { status: "blocked", reason, cause });
  if (run.pr_url) await snapshotCi(context, run);
  try {
    const found = await findRunTask(context, run);
    if (found.ok) {
      await tracker.call("createComment", {
        taskId: found.task.id,
        body: `**Run blocked**\n\n${reason}`,
        notify: false,
      });
    } else {
      store.recordEvent(run.id, "task_missing", { message: found.message });
    }
  } catch (error) {
    store.recordEvent(run.id, "comment_failed", { reason: reasonOf(error) });
  }
  try {
    await context.needsYou({
      task: run.task_key,
      question: `Run ${run.id.slice(0, 8)} of ${run.task_key} is blocked: ${reason}`,
      taskKey: run.task_key,
      threadId: run.manager_thread_id,
      projectId: run.project_id,
    });
  } catch (error) {
    store.recordEvent(run.id, "needs_you_failed", { reason: reasonOf(error) });
  }
  return true;
}
