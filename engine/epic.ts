import { z } from "zod";

import { enforceManagerCheckout } from "./checkout";
import { findManagerTask, findTask, getTaskById, type EngineContext, type TrackerTask } from "./context";
import type { ManagerRow } from "./store/runs";
import { clipTaskText } from "./task-text";
import { fail, succeed } from "./tools";

const CLOSED = new Set(["done", "in_review", "canceled"]);

export async function epicChildren(context: EngineContext, epic: TrackerTask): Promise<TrackerTask[]> {
  const { tasks } = (await context.tracker.call("listAllTasks", {
    projectId: epic.projectId,
    parentTaskId: epic.id,
    activeOnly: false,
    sort: "manual",
  })) as { tasks: TrackerTask[] };
  return [...tasks].sort((left, right) => left.number - right.number);
}

function describe(description: string | null | undefined): { description: string; truncated: boolean } {
  const clipped = clipTaskText(description ?? "");
  return { description: clipped.text, truncated: clipped.truncated };
}

export async function managerTaskId(context: EngineContext, manager: ManagerRow): Promise<string | null> {
  return manager.task_id ?? (await findManagerTask(context, manager))?.id ?? null;
}

export async function managesTask(context: EngineContext, manager: ManagerRow, task: TrackerTask): Promise<boolean> {
  const ownId = await managerTaskId(context, manager);
  if (ownId === task.id) return true;
  if (manager.epic !== 1 || !ownId) return false;
  const epic = await getTaskById(context, ownId);
  const children = epic ? await epicChildren(context, epic) : [];
  return children.some((child) => child.id === task.id);
}

const NOT_MANAGED = (taskKey: string) => `${taskKey} is neither the task of this Manager nor a sub-task of its epic`;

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
      const unclean = await enforceManagerCheckout(context, ctx.threadId);
      if (unclean) return unclean;
      const manager = store.getActingManager(ctx.threadId);
      const epic = manager?.epic === 1 ? await findTask(context, epicKey) : null;
      if (!manager || !epic || (await managerTaskId(context, manager)) !== epic.id) {
        return fail(`this thread is not the epic Manager of ${epicKey}`);
      }
      const children = await epicChildren(context, epic);
      const next = firstUnclosed(children);
      return succeed({
        epicKey,
        next: next
          ? {
              key: next.key,
              title: next.title,
              status: next.status,
              activeRunId: store.activeRunForTask(next)?.id ?? null,
              ...describe(next.description),
            }
          : null,
        remaining: children.filter((child) => !isClosed(child)).length,
        closed: children.filter(isClosed).map((child) => child.key),
      });
    },
  });

  bb.agents.registerTool({
    name: "orch_get_task",
    description:
      "Manager only: the key, title, status and the whole description of a task (the Manager's own task, the epic or one of its sub-tasks), read from the tracker now. Use it when the prompt or orch_next_task says 'characters omitted'.",
    parameters: z.object({ taskKey: z.string().min(1) }),
    async execute({ taskKey }, ctx) {
      const unclean = await enforceManagerCheckout(context, ctx.threadId);
      if (unclean) return unclean;
      const manager = store.getActingManager(ctx.threadId);
      if (!manager) return fail("this thread is not the Manager");
      const task = await findTask(context, taskKey);
      if (!task) return fail(`task ${taskKey} not found`);
      if (!(await managesTask(context, manager, task))) return fail(NOT_MANAGED(taskKey));
      return succeed({ key: task.key, title: task.title, status: task.status, description: task.description ?? "" });
    },
  });

  bb.agents.registerTool({
    name: "orch_record_decisions",
    description:
      "Manager only: append the answers of the grill to the description of a task (the Manager's own task, the epic or one of its sub-tasks) under '## Decisions (grill)' and comment on it. Call it for the task you are about to start.",
    parameters: z.object({ taskKey: z.string().min(1), decisions: z.string().trim().min(1) }),
    async execute({ taskKey, decisions }, ctx) {
      const unclean = await enforceManagerCheckout(context, ctx.threadId);
      if (unclean) return unclean;
      const manager = store.getActingManager(ctx.threadId);
      if (!manager) return fail("this thread is not the Manager");
      const task = await findTask(context, taskKey);
      if (!task) return fail(`task ${taskKey} not found`);
      if (!(await managesTask(context, manager, task))) return fail(NOT_MANAGED(taskKey));
      const description = [task.description ?? "", `## Decisions (grill)\n${decisions}`]
        .filter((part) => part.trim().length > 0)
        .join("\n\n");
      const updated = (await context.tracker.call("updateTask", {
        taskId: task.id,
        description,
        authorName: "orchestrator",
      })) as { ok: boolean };
      if (!updated.ok) return fail(`could not update ${taskKey}`);
      let commented = true;
      try {
        await context.tracker.call("createComment", {
          taskId: task.id,
          body: `**manager · grill decisions**\n\n${decisions}`,
          notify: false,
        });
      } catch {
        commented = false;
      }
      return succeed({ taskKey, recorded: true, commented });
    },
  });
}
