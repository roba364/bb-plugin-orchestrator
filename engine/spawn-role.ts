import { buildBrief } from "./brief";
import { awaitReadyEnvironment, findRunTask, type EngineContext } from "./context";
import { spawnSettingsOf } from "./profiles/apply";
import type { RoleDef } from "./profiles/schema";
import type { RunRow, StepRow } from "./store/runs";
import { adoptSpawn, beginSpawn } from "./spawns";

export function artifactFor(taskKey: string, artifact: string): string {
  return `docs/orch/${taskKey}/${artifact}`;
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function rollbackOf(context: EngineContext, run: RunRow, roles: Map<string, RoleDef>) {
  const last = context.store.latestEvent(run.id, "transition");
  if (!last) return null;
  const moved = JSON.parse(last.payload_json) as { from: string; to: string; rework: boolean; reason: string | null };
  const artifact = roles.get(moved.from)?.artifact;
  if (!moved.rework || moved.to !== run.state || !artifact) return null;
  return { from: moved.from, reason: moved.reason ?? "", artifactPath: artifactFor(run.task_key, artifact) };
}

export type SpawnedRole = { ok: true; step: StepRow; threadId: string } | { ok: false; message: string };

export async function spawnRoleThread(
  context: EngineContext,
  run: RunRow,
  role: RoleDef,
  roles: Map<string, RoleDef>,
): Promise<SpawnedRole> {
  const { bb, store, tracker } = context;
  if (!role.artifact) return { ok: false, message: `role "${role.id}" is not defined` };
  const found = await findRunTask(context, run);
  if (!found.ok) return { ok: false, message: found.message };
  const task = found.task;
  const epic = task.parentTaskId
    ? (
        (await tracker.call("getTask", { taskId: task.parentTaskId })) as {
          task: { key: string; title: string; description: string } | null;
        }
      ).task
    : null;
  let spawned;
  let intent;
  try {
    const environment = await awaitReadyEnvironment(
      bb,
      await bb.sdk.environments.get({ environmentId: run.worktree_env_id }),
    );
    intent = beginSpawn(context, run, role.id);
    spawned = await bb.sdk.threads.spawn({
      projectId: run.project_id,
      parentThreadId: run.manager_thread_id,
      environment: { type: "reuse", environmentId: run.worktree_env_id },
      ...spawnSettingsOf(role),
      title: `${run.task_key} · ${role.id}`,
      prompt: buildBrief({
        role,
        task: { key: task.key, title: task.title, description: task.description ?? "" },
        epic,
        worktree: { path: environment.path, branch: environment.branchName },
        artifactPath: artifactFor(run.task_key, role.artifact),
        earlier: store.listSteps(run.id).map((step) => ({
          role: step.role,
          attempt: step.attempt,
          status: step.status,
          artifactPath: step.artifact_path,
          summary: step.verdict_json ? ((JSON.parse(step.verdict_json) as { summary?: string }).summary ?? null) : null,
        })),
        rollback: rollbackOf(context, run, roles),
        prUrl: run.pr_url,
      }),
      parentNotifications: "off",
      pluginMetadata: { role: role.id, runId: run.id, spawnId: intent.id },
    });
  } catch (error) {
    return { ok: false, message: `could not start ${role.id}: ${reason(error)}` };
  }
  const step = adoptSpawn(context, intent, spawned.id);
  if (!step) return { ok: false, message: `could not register the step of ${role.id}; the run needs review` };
  return { ok: true, step, threadId: spawned.id };
}
