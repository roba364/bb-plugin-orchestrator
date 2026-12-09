import type { BbPluginApi } from "@get-bb/plugin-sdk";

import { loadProfiles, type LoadResult } from "./profiles/load";
import type { RunStore } from "./store/runs";

export type Tracker = { call(method: string, input: unknown): Promise<unknown> };

export type EngineContext = {
  bb: BbPluginApi;
  store: RunStore;
  tracker: Tracker;
  root: string;
};

export type TrackerTask = {
  id: string;
  key: string;
  title: string;
  description: string | null;
  status: string;
};

export function profilesOf(context: EngineContext): LoadResult {
  return loadProfiles(context.root);
}

export async function findTask(context: EngineContext, taskKey: string): Promise<TrackerTask | null> {
  const result = (await context.tracker.call("getTaskByKey", { taskKey })) as {
    task: TrackerTask | null;
  };
  return result.task;
}
