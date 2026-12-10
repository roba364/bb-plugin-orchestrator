import type { PluginCliResult } from "@get-bb/plugin-sdk";

import type { EngineContext } from "../context";
import { profilesOf } from "../context";

export const MARK_COMMAND = {
  name: "mark",
  summary: "Mark a run as an intentional stand event so retro leaves it out of the ranking",
  usage: 'bb orchestrator mark <run id | task key> --stand "<what was done on purpose>"',
};

const USAGE = MARK_COMMAND.usage;

function refuse(message: string): PluginCliResult {
  return { exitCode: 1, stderr: message };
}

export async function runMark(context: EngineContext, argv: string[]): Promise<PluginCliResult> {
  const rest: string[] = [];
  let note: string | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--stand") {
      const value = argv[index + 1];
      if (value === undefined || note !== null) return refuse(`--stand needs a description; usage: ${USAGE}`);
      note = value.trim();
      index += 1;
    } else {
      rest.push(arg);
    }
  }
  const target = rest.join(" ").trim();
  if (!target || !note) return refuse(`usage: ${USAGE}; --stand with a description is required`);
  const { store } = context;
  const run = store.getRun(target) ?? store.listRuns(1000).find((entry) => entry.task_key === target);
  if (!run) return refuse(`no run or task ${target} found in the orchestrator journal`);
  if (store.latestEvent(run.id, "stand_event")) {
    return { exitCode: 0, stdout: `run ${run.id} (${run.task_key}) is already marked as a stand event\n` };
  }
  store.recordEvent(run.id, "stand_event", { note, markedBy: "owner" });
  return { exitCode: 0, stdout: `run ${run.id} (${run.task_key}) is marked as a stand event\n` };
}

export const RETRO_COMMAND = {
  name: "retro",
  summary: "Start the retro thread that analyses orchestrator runs and files improvement cards",
  usage: "bb orchestrator retro [--runs <id,id> | --task <KEY> | --period <days>] [question]",
};

const DEFAULT_PERIOD_DAYS = 30;
const TASK_KEY = /^[A-Z][A-Z0-9]*-\d+$/;

type RetroScope = { runs: string[] | null; task: string | null; period: number | null };

function parseRetroArgs(argv: string[]): { scope: RetroScope; question: string } | string {
  const scope: RetroScope = { runs: null, task: null, period: null };
  const rest: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg !== "--runs" && arg !== "--task" && arg !== "--period") {
      rest.push(arg);
      continue;
    }
    const value = argv[index + 1];
    if (!value) return `${arg} needs a value; usage: ${RETRO_COMMAND.usage}`;
    index += 1;
    if (arg === "--runs") scope.runs = value.split(",").map((id) => id.trim()).filter(Boolean);
    else if (arg === "--task") scope.task = value.trim();
    else {
      if (!/^\d+$/.test(value) || Number(value) < 1) return `--period must be a whole number of days, at least 1; got ${value}`;
      scope.period = Number(value);
    }
  }
  const chosen = [scope.runs, scope.task, scope.period].filter((entry) => entry !== null).length;
  if (chosen > 1) return `use one of --runs, --task and --period; usage: ${RETRO_COMMAND.usage}`;
  if (scope.runs && scope.runs.length === 0) return "--runs needs at least one run id";
  if (scope.task !== null && !TASK_KEY.test(scope.task)) return `--task needs a task key such as OR-12; got ${scope.task}`;
  return { scope, question: rest.join(" ").trim() };
}

export async function runRetro(
  context: EngineContext,
  argv: string[],
  ctx: { threadId?: string; projectId?: string },
): Promise<PluginCliResult> {
  const parsed = parseRetroArgs(argv);
  if (typeof parsed === "string") return refuse(parsed);
  if (!ctx.projectId) return refuse("run this command from a bb project thread: the retro thread starts in the same project");
  const { scope, question } = parsed;
  const unknown = (scope.runs ?? []).filter((id) => !context.store.getRun(id));
  if (unknown.length > 0) return refuse(`no run ${unknown.join(", ")} in the orchestrator journal`);
  const profiles = profilesOf(context);
  if (!profiles.ok) return refuse(`profiles are invalid:\n${profiles.errors.join("\n")}`);
  const role = profiles.roles.get("retro");
  if (!role) return refuse('role "retro" is not defined');
  const scopeLines = scope.runs
    ? [`Runs: ${scope.runs.join(", ")}`]
    : scope.task
      ? [`Task: ${scope.task}`]
      : [`Period: last ${scope.period ?? DEFAULT_PERIOD_DAYS} days`];
  const prompt = [
    role.body,
    "",
    "## Scope",
    ...scopeLines,
    ...(scope.runs || scope.task ? [] : [`Pass from = now minus ${scope.period ?? DEFAULT_PERIOD_DAYS} days (in milliseconds) to orch_metrics.`]),
    "",
    "## Question",
    question === "" ? "(none: look for the biggest bottleneck and for cards waiting for a check)" : question,
  ].join("\n");
  const thread = await context.bb.sdk.threads.spawn({
    projectId: ctx.projectId,
    ...(ctx.threadId ? { parentThreadId: ctx.threadId } : {}),
    title: "Retro · orchestrator",
    providerId: role.providerId,
    model: role.model,
    reasoningLevel: role.reasoningLevel,
    environment: { type: "project-default" },
    prompt,
    pluginMetadata: { role: "retro" },
  });
  context.store.addRetroThread(thread.id);
  return { exitCode: 0, stdout: `@thread:${thread.id}\n${JSON.stringify({ threadId: thread.id })}\n` };
}
