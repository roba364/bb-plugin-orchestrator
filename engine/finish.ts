import { findRunTask, profilesOfRun, type EngineContext } from "./context";
import type { RunRow } from "./store/runs";

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function completeRun(
  context: EngineContext,
  run: RunRow,
  cause: "manager" | "merged",
  reason: string | null = null,
): Promise<string | null> {
  const { store, tracker } = context;
  try {
    const found = await findRunTask(context, run);
    if (found.ok) {
      await tracker.call("updateTask", { taskId: found.task.id, status: "in_review", authorName: "Orchestrator" });
    } else if (cause === "merged") {
      store.recordEvent(run.id, "task_missing", { message: found.message });
    } else {
      return found.message;
    }
  } catch (error) {
    return `could not update the task: ${reasonOf(error)}`;
  }
  if (!store.finishRun(run.id, "done")) return "the run is no longer active";
  closeResidentSteps(context, run, cause === "merged" ? "run finished: merged" : "run finished");
  store.recordEvent(run.id, "run_finished", {
    status: "done",
    reason,
    cause,
    ...(cause === "merged" ? { mergedAt: store.getRun(run.id)?.merged_at ?? null } : {}),
  });
  return null;
}

export function closeResidentSteps(context: EngineContext, run: RunRow, summary: string): number {
  const { store } = context;
  const profiles = profilesOfRun(run);
  if (!profiles.ok) return 0;
  let closed = 0;
  for (const step of store.listSteps(run.id)) {
    if (step.status !== "running") continue;
    const role = profiles.roles.get(step.role);
    if (!role?.longLived || !role.artifact) continue;
    const path = `docs/orch/${run.task_key}/${role.artifact}`;
    if (store.finishStep(step.id, { status: "closed", summary }, path)) {
      store.recordEvent(run.id, "step_closed", { stepId: step.id, role: step.role, summary });
      closed += 1;
    }
  }
  return closed;
}
