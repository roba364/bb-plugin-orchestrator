import type { PluginCliContext, PluginCliResult } from "@get-bb/plugin-sdk";

import { findTask, linkedBbProject, profilesOf, UNLINKED_PROJECT, type EngineContext } from "./context";

const TASK_KEY = /^[A-Z][A-Z0-9]*-\d+$/;

function refuse(message: string): PluginCliResult {
  return { exitCode: 1, stderr: message };
}

export const START_COMMAND = {
  name: "start",
  summary: "Start a Manager thread for a tracker task",
  usage: "bb orchestrator start <TASK-KEY>",
};

export async function runStart(
  context: EngineContext,
  argv: string[],
  ctx: PluginCliContext,
): Promise<PluginCliResult> {
  const taskKey = argv[0];
  if (!taskKey || argv.length !== 1 || !TASK_KEY.test(taskKey)) {
    return refuse("usage: bb orchestrator start <TASK-KEY>; free text and epics arrive with ORCH-7");
  }
  const profiles = profilesOf(context);
  if (!profiles.ok) return refuse(`profiles are invalid:\n${profiles.errors.join("\n")}`);
  const manager = profiles.roles.get("manager");
  if (!manager) return refuse('role "manager" is not defined');
  const task = await findTask(context, taskKey);
  if (!task) return refuse(`task ${taskKey} not found in the orchestrator tracker`);

  const projectId = await linkedBbProject(context, task);
  if (!projectId) return refuse(UNLINKED_PROJECT);

  const prompt = [
    manager.body,
    "",
    "## Task",
    `Key: ${task.key}`,
    `Title: ${task.title}`,
    "",
    "## Tools",
    "`orch_start_run`, `orch_spawn_role`, `orch_finish` are available in this thread.",
  ].join("\n");
  const thread = await context.bb.sdk.threads.spawn({
    projectId,
    parentThreadId: ctx.threadId,
    title: `Manager · ${task.key}`,
    providerId: manager.providerId,
    model: manager.model,
    reasoningLevel: manager.reasoningLevel,
    environment: { type: "project-default" },
    prompt,
    pluginMetadata: { role: "manager", taskKey: task.key },
  });
  context.store.createManager(thread.id, projectId, task.key);
  return {
    exitCode: 0,
    stdout: `@thread:${thread.id}\n${JSON.stringify({ threadId: thread.id, taskKey: task.key })}\n`,
  };
}
