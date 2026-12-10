import type { PluginCliContext, PluginCliResult } from "@get-bb/plugin-sdk";

import {
  awaitReadyEnvironment,
  findTask,
  linkedBbProject,
  profilesOf,
  UNLINKED_PROJECT,
  type EngineContext,
  type TrackerTask,
} from "./context";
import { currentRef } from "./checkout";
import { headOf } from "./scope";

const TASK_KEY = /^[A-Z][A-Z0-9]*-\d+$/;
const TITLE_LIMIT = 80;
const USAGE = "usage: bb orchestrator start [--chain <id>] <TASK-KEY | EPIC-KEY | text>";

const MANAGER_TOOLS = [
  "orch_start_run",
  "orch_next_task",
  "orch_record_decisions",
  "orch_spawn_role",
  "orch_transition",
  "orch_finish",
];

function refuse(message: string): PluginCliResult {
  return { exitCode: 1, stderr: message };
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const START_COMMAND = {
  name: "start",
  summary: "Start a Manager thread for a tracker task, an epic or free text",
  usage: "bb orchestrator start [--chain <id>] <TASK-KEY | EPIC-KEY | text>",
};

function parseStartArgs(argv: string[]): { chainId: string | null; target: string } | null {
  let chainId: string | null = null;
  const rest: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--chain") {
      const value = argv[index + 1];
      if (!value || chainId !== null) return null;
      chainId = value;
      index += 1;
    } else {
      rest.push(arg);
    }
  }
  const target = rest.join(" ").trim();
  return target ? { chainId, target } : null;
}

function titleOf(text: string): string {
  const first = text.split("\n").find((line) => line.trim().length > 0) ?? text;
  const collapsed = first.replace(/\s+/g, " ").trim();
  return collapsed.length <= TITLE_LIMIT ? collapsed : `${collapsed.slice(0, TITLE_LIMIT - 1).trimEnd()}…`;
}

async function createFromText(
  context: EngineContext,
  text: string,
  launcherProjectId: string | undefined,
): Promise<{ task: TrackerTask } | { error: string }> {
  const { projects } = (await context.tracker.call("listProjects", {})) as {
    projects: { id: string; prefix: string; linkedBbProjectId: string | null }[];
  };
  const linked = launcherProjectId ? projects.filter((project) => project.linkedBbProjectId === launcherProjectId) : [];
  if (linked.length === 0) {
    return {
      error:
        "no tracker project is linked to this bb project, so the text cannot become a task; create the task with `bb orchestrator task create` and start it by key",
    };
  }
  if (linked.length > 1) {
    return {
      error: `several tracker projects (${linked.map((project) => project.prefix).join(", ")}) are linked to this bb project; create the task in one of them with \`bb orchestrator task create\` and start it by key`,
    };
  }
  const title = titleOf(text);
  const created = (await context.tracker.call("createTask", {
    projectId: linked[0]!.id,
    title,
    description: text === title ? "" : text,
    status: "backlog",
  })) as { ok: boolean; task?: TrackerTask; error?: unknown };
  if (!created.ok || !created.task) {
    return { error: `could not create the task: ${JSON.stringify(created.error ?? "unknown error")}` };
  }
  return { task: created.task };
}

async function isEpic(context: EngineContext, task: TrackerTask): Promise<boolean> {
  const { tasks } = (await context.tracker.call("listAllTasks", {
    projectId: task.projectId,
    parentTaskId: task.id,
    activeOnly: false,
    sort: "manual",
  })) as { tasks: unknown[] };
  return tasks.length > 0;
}

export async function runStart(
  context: EngineContext,
  argv: string[],
  ctx: PluginCliContext,
): Promise<PluginCliResult> {
  const parsed = parseStartArgs(argv);
  if (!parsed) return refuse(USAGE);
  const profiles = profilesOf(context);
  if (!profiles.ok) return refuse(`profiles are invalid:\n${profiles.errors.join("\n")}`);
  if (parsed.chainId !== null && !profiles.chains.has(parsed.chainId)) {
    return refuse(`unknown chain "${parsed.chainId}"; available: ${[...profiles.chains.keys()].join(", ")}`);
  }
  const manager = profiles.roles.get("manager");
  if (!manager) return refuse('role "manager" is not defined');

  let task: TrackerTask | null;
  let fromText = false;
  if (TASK_KEY.test(parsed.target)) {
    task = await findTask(context, parsed.target);
    if (!task) return refuse(`task ${parsed.target} not found in the orchestrator tracker`);
  } else {
    let made;
    try {
      made = await createFromText(context, parsed.target, ctx.projectId);
    } catch (error) {
      return refuse(`could not create the task: ${reason(error)}`);
    }
    if ("error" in made) return refuse(made.error);
    task = made.task;
    fromText = true;
  }
  const taskNote = fromText ? ` (the task ${task.key} was created and stays in the backlog)` : "";

  const projectId = await linkedBbProject(context, task);
  if (!projectId) return refuse(`${UNLINKED_PROJECT}${taskNote}`);
  const epic = await isEpic(context, task);

  const { bb, store } = context;
  const created = await (async () => {
    try {
      return await bb.sdk.environments.experimental_create({
        projectId,
        name: `orch-manager/${task.key}`,
        hold: "user",
        wait: true,
      });
    } catch (error) {
      return { error: reason(error) };
    }
  })();
  if ("error" in created) {
    return refuse(`could not create the Manager checkout: ${created.error}${taskNote}`);
  }
  const createdId = created.id;
  async function discard(message: string): Promise<PluginCliResult> {
    let cleanup = `the Manager checkout ${createdId} was removed`;
    try {
      await bb.sdk.environments.delete({ environmentId: createdId });
    } catch (error) {
      cleanup = `cleanup of the Manager checkout ${createdId} failed (${reason(error)}); remove it manually`;
    }
    return refuse(`${message}; ${cleanup}${taskNote}`);
  }
  let checkout;
  try {
    checkout = await awaitReadyEnvironment(bb, created);
  } catch (error) {
    return discard(`the Manager checkout did not become ready: ${reason(error)}`);
  }
  const baseSha = await headOf(checkout.path);
  if (!baseSha) return discard("the Manager checkout has no readable HEAD");
  const baseRef = await currentRef(checkout.path);
  if (!baseRef) return discard("the Manager checkout has no readable branch");

  const prompt = [
    manager.body,
    "",
    "## Task",
    `Key: ${task.key}`,
    `Title: ${task.title}`,
    `Mode: ${epic ? "epic" : "task"}`,
    `Chain: ${parsed.chainId ? `${parsed.chainId} (fixed by the user)` : "choose by triage"}`,
    "",
    "## Tools",
    `${MANAGER_TOOLS.map((name) => `\`${name}\``).join(", ")} are available in this thread.`,
  ].join("\n");
  let thread;
  try {
    thread = await bb.sdk.threads.spawn({
      projectId,
      parentThreadId: ctx.threadId,
      title: `Manager · ${task.key}`,
      providerId: manager.providerId,
      model: manager.model,
      reasoningLevel: manager.reasoningLevel,
      environment: { type: "reuse", environmentId: checkout.id },
      prompt,
      pluginMetadata: { role: "manager", taskKey: task.key },
    });
  } catch (error) {
    return discard(`could not start the Manager: ${reason(error)}`);
  }
  store.createManager(thread.id, projectId, task.key, {
    epic,
    fixedChain: parsed.chainId,
    checkoutEnvId: checkout.id,
    checkoutBaseSha: baseSha,
    checkoutBaseRef: baseRef,
  });
  return {
    exitCode: 0,
    stdout: `@thread:${thread.id}\n${JSON.stringify({ threadId: thread.id, taskKey: task.key })}\n`,
  };
}
