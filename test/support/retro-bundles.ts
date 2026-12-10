import { profilesOfRun } from "../../engine/context";
import type { RunBundle } from "../../engine/retro/types";
import { createRunStore } from "../../engine/store/runs";
import { host, taskByKey, type Harness } from "./engine-harness";

function ciOf(store: ReturnType<typeof createRunStore>, runId: string): RunBundle["ci"] {
  const snapshot = store.ciSnapshot(runId);
  return snapshot ? { ok: snapshot.ok === 1, runs: store.listCiRuns(runId) } : null;
}

export async function bundlesOf(harness: Harness): Promise<RunBundle[]> {
  const store = createRunStore(host!.bb.storage.database());
  const bundles: RunBundle[] = [];
  for (const run of store.listRunsInWindow(0, Number.MAX_SAFE_INTEGER)) {
    const found = await taskByKey(harness, run.task_key);
    const parent = found.parentTaskId
      ? (((await harness.callRpc("getTask", { taskId: found.parentTaskId })) as any).task as { id: string; key: string })
      : null;
    const taskIds = [found.id, ...(parent ? [parent.id] : [])];
    const request = store.requestStartFor(taskIds);
    const profiles = profilesOfRun(run);
    const chain = profiles.ok ? profiles.chains.get(run.chain) : undefined;
    const longLived = new Set(
      profiles.ok ? [...profiles.roles.values()].filter((role) => role.longLived).map((role) => role.id) : [],
    );
    bundles.push({
      run,
      steps: store.listSteps(run.id),
      events: store.listEvents(run.id),
      ci: ciOf(store, run.id),
      longLived,
      prChain: !!chain && chain.states.some((state) => longLived.has(state)),
      taskId: found.id,
      epic: parent ? { taskId: parent.id, key: parent.key } : null,
      request: request ?? { at: run.created_at, source: "run_created" },
    });
  }
  return bundles;
}
