import { z } from "zod";

import { findTask, type EngineContext, type TrackerTask } from "./context";
import { fail, succeed } from "./tools";

const CLOSED = new Set(["done", "in_review", "canceled"]);

export async function epicChildren(context: EngineContext, epicKey: string): Promise<TrackerTask[] | null> {
  const epic = await findTask(context, epicKey);
  if (!epic) return null;
  const { tasks } = (await context.tracker.call("listAllTasks", {
    projectId: epic.projectId,
    parentTaskId: epic.id,
    activeOnly: false,
    sort: "manual",
  })) as { tasks: TrackerTask[] };
  return [...tasks].sort((left, right) => left.number - right.number);
}

export function isClosed(task: TrackerTask): boolean {
  return CLOSED.has(task.status);
}

export function firstUnclosed(children: TrackerTask[]): TrackerTask | null {
  return children.find((child) => !isClosed(child)) ?? null;
}

export function registerEpicTools(context: EngineContext): void {
  const { bb, store } = context;
  bb.agents.registerTool({
    name: "orch_next_task",
    description:
      "Epic Manager only: the first sub-task of the epic that is not closed (done, in_review or canceled), with the id of its active run if any, the number of sub-tasks left and the closed keys. next is null when every sub-task is closed.",
    parameters: z.object({ epicKey: z.string().min(1) }),
    async execute({ epicKey }, ctx) {
      const manager = store.getManager(ctx.threadId);
      if (!manager || manager.epic !== 1 || manager.task_key !== epicKey) {
        return fail(`this thread is not the epic Manager of ${epicKey}`);
      }
      const children = await epicChildren(context, epicKey);
      if (!children) return fail(`epic ${epicKey} not found`);
      const next = firstUnclosed(children);
      return succeed({
        epicKey,
        next: next
          ? { key: next.key, title: next.title, status: next.status, activeRunId: store.activeRunForTask(next.key)?.id ?? null }
          : null,
        remaining: children.filter((child) => !isClosed(child)).length,
        closed: children.filter(isClosed).map((child) => child.key),
      });
    },
  });
}
