import type { BbPluginApi } from "@get-bb/plugin-sdk";

import { loadProfiles, loadProfilesFromSnapshot, type LoadResult, type ProfileFiles } from "./profiles/load";
import type { ManagerRow, RunRow, RunStore } from "./store/runs";

type Environment = Awaited<ReturnType<BbPluginApi["sdk"]["environments"]["get"]>>;

export type Tracker = { call(method: string, input: unknown): Promise<unknown> };

export type NeedsYouInput = {
  task: string;
  question: string;
  taskKey: string;
  threadId: string;
  projectId: string;
  silent?: boolean;
};

export type EngineContext = {
  bb: BbPluginApi;
  store: RunStore;
  tracker: Tracker;
  needsYou: (input: NeedsYouInput) => string | void | Promise<string | void>;
  withdrawNeedsYou: (id: string) => void | Promise<void>;
  reserve: (key: string) => (() => void) | null;
  isReserved: (key: string) => boolean;
  root: string;
};

export function createReservations(): Pick<EngineContext, "reserve" | "isReserved"> {
  const held = new Set<string>();
  return {
    reserve(key) {
      if (held.has(key)) return null;
      held.add(key);
      return () => {
        held.delete(key);
      };
    },
    isReserved: (key) => held.has(key),
  };
}

export type TrackerTask = {
  id: string;
  projectId: string;
  key: string;
  number: number;
  title: string;
  description: string | null;
  status: string;
  parentTaskId: string | null;
};

export function profilesOf(context: EngineContext): LoadResult {
  return loadProfiles(context.root);
}

export function profilesOfRun(run: RunRow): LoadResult {
  const unreadable: LoadResult = { ok: false, errors: ["profile snapshot of the run is unreadable"] };
  if (!run.profile_snapshot) return unreadable;
  try {
    return loadProfilesFromSnapshot(JSON.parse(run.profile_snapshot) as ProfileFiles, run.profile_version);
  } catch {
    return unreadable;
  }
}

export async function findTask(context: EngineContext, taskKey: string): Promise<TrackerTask | null> {
  const result = (await context.tracker.call("getTaskByKey", { taskKey })) as {
    task: TrackerTask | null;
  };
  return result.task;
}

export async function getTaskById(context: EngineContext, taskId: string): Promise<TrackerTask | null> {
  const result = (await context.tracker.call("getTask", { taskId })) as { task: TrackerTask | null };
  return result.task;
}

export type RunTask = { ok: true; task: TrackerTask } | { ok: false; message: string };

export async function findRunTask(context: EngineContext, run: RunRow): Promise<RunTask> {
  const task = run.task_id ? await getTaskById(context, run.task_id) : await findTask(context, run.task_key);
  if (task) return { ok: true, task };
  const identity = run.task_id ? `${run.task_key} (id ${run.task_id})` : run.task_key;
  return {
    ok: false,
    message: `task ${identity} of run ${run.id} no longer exists in the tracker; finish the run with orch_finish blocked`,
  };
}

export async function findManagerTask(context: EngineContext, manager: ManagerRow): Promise<TrackerTask | null> {
  return manager.task_id ? getTaskById(context, manager.task_id) : findTask(context, manager.task_key);
}

export async function linkedBbProject(context: EngineContext, task: TrackerTask): Promise<string | null> {
  const result = (await context.tracker.call("listProjects", {})) as {
    projects: { id: string; prefix: string; linkedBbProjectId: string | null }[];
  };
  return result.projects.find((project) => project.id === task.projectId)?.linkedBbProjectId ?? null;
}

export const UNLINKED_PROJECT =
  "the tracker project of this task is not linked to a bb project; link it with `bb orchestrator task project update <PREFIX> --link-bb-project <bb project id>`";

const READY_ATTEMPTS = 60;
const READY_INTERVAL_MS = 500;

export type ReadyEnvironment = Environment & { path: string; branchName: string };

function isReady(environment: Environment): environment is ReadyEnvironment {
  return environment.status === "ready" && !!environment.path && !!environment.branchName;
}

export async function awaitReadyEnvironment(
  bb: BbPluginApi,
  environment: Environment,
): Promise<ReadyEnvironment> {
  let current = environment;
  for (let attempt = 0; ; attempt += 1) {
    if (isReady(current)) return current;
    if (current.status === "error" || current.status === "destroyed") {
      throw new Error(`environment ${current.id} is ${current.status}${current.statusMessage ? `: ${current.statusMessage}` : ""}`);
    }
    if (attempt >= READY_ATTEMPTS) throw new Error(`environment ${current.id} is not ready (status ${current.status})`);
    await new Promise((resolve) => setTimeout(resolve, READY_INTERVAL_MS));
    current = await bb.sdk.environments.get({ environmentId: environment.id });
  }
}
