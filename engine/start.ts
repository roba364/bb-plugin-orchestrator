import type { PluginCliContext, PluginCliResult } from "@get-bb/plugin-sdk";

import { findTask, linkedBbProject, profilesOf, UNLINKED_PROJECT, type EngineContext } from "./context";

const TASK_KEY = /^[A-Z][A-Z0-9]*-\d+$/;

function refuse(message: string): PluginCliResult {
  return { exitCode: 1, stderr: message };
}

export const START_COMMAND = {
  name: "start",
  summary: "Start a Manager thread for a tracker task",
  usage: "bb orchestrator start <TASK-KEY> [--chain <id>]",
};

export async function runStart(
  context: EngineContext,
  argv: string[],
  ctx: PluginCliContext,
): Promise<PluginCliResult> {
  const taskKey = argv[0];
  const flag = argv[1] === "--chain" && argv.length === 3;
  if (!taskKey || (argv.length !== 1 && !flag) || !TASK_KEY.test(taskKey)) {
    return refuse(
      "usage: bb orchestrator start <TASK-KEY> [--chain <id>]; free text and epics arrive with ORCH-7",
    );
  }
  const chainId = flag ? argv[2]! : "research";
  const fixedChain = flag ? chainId : null;
  const profiles = profilesOf(context);
  if (!profiles.ok) return refuse(`profiles are invalid:\n${profiles.errors.join("\n")}`);
  if (!profiles.chains.has(chainId)) {
    return refuse(`unknown chain "${chainId}"; available: ${[...profiles.chains.keys()].join(", ")}`);
  }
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
    `Chain: ${chainId}`,
    "",
    "## Tools",
    "`orch_start_run`, `orch_spawn_role`, `orch_transition`, `orch_finish` are available in this thread.",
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
  context.store.createManager(thread.id, projectId, task.key, { epic: false, fixedChain });
  return {
    exitCode: 0,
    stdout: `@thread:${thread.id}\n${JSON.stringify({ threadId: thread.id, taskKey: task.key })}\n`,
  };
}
