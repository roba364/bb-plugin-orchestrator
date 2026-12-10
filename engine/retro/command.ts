import type { PluginCliResult } from "@get-bb/plugin-sdk";

import type { EngineContext } from "../context";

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
