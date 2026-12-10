import { getTaskById, findTask, profilesOfRun, type EngineContext, type TrackerTask } from "../context";
import type { RunRow } from "../store/runs";
import type { RunBundle } from "./types";

export async function loadBundles(context: EngineContext, runs: RunRow[]): Promise<RunBundle[]> {
  const { store } = context;
  const tasks = new Map<string, TrackerTask | null>();
  const byId = async (taskId: string) => {
    if (!tasks.has(taskId)) tasks.set(taskId, await getTaskById(context, taskId));
    return tasks.get(taskId)!;
  };
  const bundles: RunBundle[] = [];
  for (const run of runs) {
    const task = run.task_id ? await byId(run.task_id) : await findTask(context, run.task_key);
    const parent = task?.parentTaskId ? await byId(task.parentTaskId) : null;
    const ids = [task?.id, parent?.id].filter((id): id is string => !!id);
    const manager = store.getManager(run.manager_thread_id);
    const request =
      store.requestStartFor(ids) ??
      (manager ? { at: manager.created_at, source: "manager_created" as const } : { at: run.created_at, source: "run_created" as const });
    const profiles = profilesOfRun(run);
    const chain = profiles.ok ? profiles.chains.get(run.chain) : undefined;
    const longLived = new Set(
      profiles.ok ? [...profiles.roles.values()].filter((role) => role.longLived).map((role) => role.id) : [],
    );
    const snapshot = store.ciSnapshot(run.id);
    bundles.push({
      run,
      steps: store.listSteps(run.id),
      events: store.listEvents(run.id),
      ci: snapshot ? { ok: snapshot.ok === 1, runs: store.listCiRuns(run.id) } : null,
      longLived,
      prChain: chain ? chain.states.some((state) => longLived.has(state)) : run.pr_url !== null,
      taskId: task?.id ?? run.task_id,
      epic: parent ? { taskId: parent.id, key: parent.key } : null,
      request,
    });
  }
  return bundles;
}
