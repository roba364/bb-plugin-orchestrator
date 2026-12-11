import type { PluginCliContext, PluginCliResult } from "@get-bb/plugin-sdk";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "yaml";
import { join } from "node:path";

import type { EngineContext } from "../context";
import { planApply, writePlans } from "./apply";
import { BASE_BRANCH, loadStandConfig } from "./config";
import { freezeStand } from "./freeze";
import { copyTree, treeHashOf } from "./fixtures";
import { startGrade } from "./grade";
import { collectManagerRecord, startAbManager } from "./manager-run";
import { collectRecord, readRecords } from "./record";
import { renderTable } from "./report";
import { collectRetroRecord, startAbRetro } from "./retro-case";
import { selectCandidate, type Selection } from "./select";
import { startAbRole } from "./start";
import { AB_ROLES, type ResultRecord } from "./types";
import type { Observation } from "./evaluate";

export const AB_COMMAND = {
  name: "ab",
  summary: "The A/B stand for role models: prepare, freeze, run, collect, grade, report, select",
  usage:
    "bb orchestrator ab <prepare <sandbox-dir> | freeze | run <role> <candidate> [--case <id>] [--repeat <n>] [--approved-extra] | collect <run id | retro id> [--observation <file>] | grade <run id> [--regrade] | report [--role <role>] | select [--role <role>] [--apply]>",
};

export const MAX_EXTRA_PER_CANDIDATE = 1;
export const MAX_EXTRA_TOTAL = 8;

function refuse(message: string): PluginCliResult {
  return { exitCode: 1, stderr: message };
}

function flagValue(argv: string[], name: string): string | null {
  const index = argv.indexOf(name);
  return index >= 0 ? (argv[index + 1] ?? null) : null;
}

function positionals(argv: string[], valueFlags: string[]): string[] {
  const out: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (valueFlags.includes(arg)) index += 1;
    else if (!arg.startsWith("--")) out.push(arg);
  }
  return out;
}

function controlRecords(records: ResultRecord[]): ResultRecord[] {
  return records.filter((entry) => entry.case_kind === "control");
}

export function selectionsOf(root: string, roles: readonly string[]): { selections: Selection[]; records: ResultRecord[] } {
  const records = controlRecords(readRecords(root));
  const selections = roles
    .filter((role) => records.some((entry) => entry.role === role))
    .map((role) => selectCandidate(role, records.filter((entry) => entry.role === role)));
  return { selections, records };
}

function extraGuard(
  root: string,
  config: { runsPerCandidate: number },
  role: string,
  candidate: string,
  caseId: string,
  repeat: number,
  approved: boolean,
): string | null {
  const existing = readRecords(root);
  if (existing.some((entry) => entry.role === role && entry.candidate === candidate && entry.case === caseId && entry.repeat === repeat)) {
    return `${role} ${candidate} ${caseId} r${repeat} was already measured`;
  }
  if (repeat <= config.runsPerCandidate) return null;
  if (!approved) {
    return `repeat ${repeat} is beyond the ${config.runsPerCandidate} planned runs: an extra run needs the user's approval; pass --approved-extra only after the user agreed`;
  }
  const extras = existing.filter((entry) => entry.case_kind === "control" && entry.repeat > config.runsPerCandidate);
  if (extras.filter((entry) => entry.role === role && entry.candidate === candidate).length >= MAX_EXTRA_PER_CANDIDATE) {
    return `${candidate} already has ${MAX_EXTRA_PER_CANDIDATE} extra run`;
  }
  if (extras.length >= MAX_EXTRA_TOTAL) return `the budget of ${MAX_EXTRA_TOTAL} extra runs is spent`;
  return null;
}

async function runCommand(context: EngineContext, argv: string[], ctx: PluginCliContext): Promise<PluginCliResult> {
  const [role, candidate] = positionals(argv, ["--case", "--repeat"]);
  if (!role || !candidate) return refuse(`usage: ${AB_COMMAND.usage}`);
  if (!(AB_ROLES as readonly string[]).includes(role)) return refuse(`unknown role "${role}"; roles: ${AB_ROLES.join(", ")}`);
  if (!ctx.projectId) return refuse("run this command from a thread of the ORT sandbox project");
  const caseId = flagValue(argv, "--case") ?? "control";
  const repeatText = flagValue(argv, "--repeat") ?? "1";
  const repeat = Number(repeatText);
  if (!Number.isInteger(repeat) || repeat < 1) return refuse("--repeat must be a positive integer");
  const loaded = loadStandConfig(context.root);
  if (!loaded.ok) return refuse(loaded.error);
  const blocked = extraGuard(context.root, loaded.config, role, candidate, caseId, repeat, argv.includes("--approved-extra"));
  if (blocked) return refuse(blocked);
  if (role === "manager") {
    const started = await startAbManager(context, { candidateId: candidate, caseId, repeat, managerThreadId: ctx.threadId, bbProjectId: ctx.projectId });
    return started.ok
      ? { exitCode: 0, stdout: `@thread:${started.threadId}\n${JSON.stringify({ threadId: started.threadId, taskKey: started.taskKey, abId: started.abId })}\n` }
      : refuse(started.error);
  }
  if (role === "retro") {
    const started = await startAbRetro(context, { candidateId: candidate, caseId, repeat, bbProjectId: ctx.projectId, parentThreadId: ctx.threadId });
    return started.ok
      ? { exitCode: 0, stdout: `@thread:${started.threadId}\n${JSON.stringify({ threadId: started.threadId, abId: started.abId })}\n` }
      : refuse(started.error);
  }
  if (!ctx.threadId) return refuse("run this command from a bb thread: the stand run is owned by it");
  const started = await startAbRole(context, { role, candidateId: candidate, caseId, repeat, managerThreadId: ctx.threadId, bbProjectId: ctx.projectId });
  return started.ok
    ? { exitCode: 0, stdout: `@thread:${started.threadId}\n${JSON.stringify({ runId: started.runId, threadId: started.threadId, baseSha: started.baseSha, taskKey: started.taskKey })}\n` }
    : refuse(started.error);
}

async function collectCommand(context: EngineContext, argv: string[]): Promise<PluginCliResult> {
  const [target] = positionals(argv, ["--observation"]);
  if (!target) return refuse(`usage: ${AB_COMMAND.usage}`);
  let observation: Observation | undefined;
  const file = flagValue(argv, "--observation");
  if (file) {
    try {
      observation = JSON.parse(readFileSync(file, "utf8")) as Observation;
    } catch (error) {
      return refuse(`could not read the observation file: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const ab = context.store.abGet(target);
  const result =
    ab?.kind === "retro"
      ? await collectRetroRecord(context, target)
      : context.store.abByRef("role_run", target)?.payload.role === "manager"
        ? await collectManagerRecord(context, target)
        : await collectRecord(context, target, { observation });
  if (!result.ok) return refuse(result.error);
  return { exitCode: 0, stdout: `${result.path}\n${JSON.stringify({ accepted: result.record.quality.accepted, details: result.record.quality.details })}\n` };
}

function prepareCommand(context: EngineContext, argv: string[]): PluginCliResult {
  const [dir] = positionals(argv, []);
  if (!dir) return refuse(`usage: ${AB_COMMAND.usage}`);
  const loaded = loadStandConfig(context.root);
  if (!loaded.ok) return refuse(loaded.error);
  const base = join(context.root, "eval/ort/base");
  const actual = treeHashOf(base);
  if (actual !== loaded.config.baseTree) return refuse(`eval/ort/base has the tree ${actual}, cases.yaml expects ${loaded.config.baseTree}`);
  try {
    mkdirSync(dir, { recursive: true });
    if (!existsSync(join(dir, ".git"))) execFileSync("git", ["-C", dir, "init", "-q", "-b", "main"]);
    execFileSync("git", ["-C", dir, "checkout", "-q", "-B", BASE_BRANCH]);
    copyTree(base, dir);
    execFileSync("git", ["-C", dir, "add", "-A"]);
    execFileSync("git", ["-C", dir, "-c", "user.name=orch-ab", "-c", "user.email=orch-ab@localhost", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "ab: ORT base"]);
    const tree = execFileSync("git", ["-C", dir, "rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
    if (tree !== loaded.config.baseTree) return refuse(`the sandbox tree ${tree} differs from ${loaded.config.baseTree}; the sandbox holds files that are not in eval/ort/base`);
    const sha = execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    return { exitCode: 0, stdout: `${sha}\n` };
  } catch (error) {
    return refuse(`could not prepare the sandbox: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function writeReports(root: string, selections: Selection[]): void {
  mkdirSync(join(root, "eval/results"), { recursive: true });
  for (const selection of selections) writeFileSync(join(root, `eval/results/${selection.role}.md`), `${renderTable([selection])}\n`);
}

function reportCommand(context: EngineContext, argv: string[], write: boolean): PluginCliResult {
  const only = flagValue(argv, "--role");
  const roles = only ? [only] : AB_ROLES;
  const { selections } = selectionsOf(context.root, roles);
  if (selections.length === 0) return refuse("no control results yet");
  if (write) writeReports(context.root, selections);
  return { exitCode: 0, stdout: `${renderTable(selections)}\n` };
}

function profileExcluded(root: string, role: string): boolean {
  const file = join(root, "profiles", `${role}.yaml`);
  if (!existsSync(file)) return false;
  const data = parse(readFileSync(file, "utf8")) as { selection?: { status?: unknown } } | null;
  return data?.selection?.status === "excluded";
}

function selectCommand(context: EngineContext, argv: string[]): PluginCliResult {
  const only = flagValue(argv, "--role");
  const roles: readonly string[] = only ? [only] : AB_ROLES;
  const { selections, records } = selectionsOf(context.root, roles);
  const shown = renderTable(selections);
  if (!argv.includes("--apply")) return { exitCode: 0, stdout: `${shown}\n` };
  const loaded = loadStandConfig(context.root);
  if (!loaded.ok) return refuse(loaded.error);
  const excluded = roles.filter((role) => profileExcluded(context.root, role));
  const pending = roles.filter((role) => !selections.some((entry) => entry.role === role) && !excluded.includes(role));
  if (pending.length > 0) return refuse(`${pending.join(", ")}: no control results (selection is pending); nothing is applied`);
  const plans = [];
  const errors: string[] = [];
  for (const selection of selections.filter((entry) => !excluded.includes(entry.role))) {
    const planned = planApply(context.root, selection, records, loaded.config.candidates);
    if (planned.ok) plans.push(planned.plan);
    else errors.push(planned.error);
  }
  if (errors.length > 0) return refuse(`${errors.join("\n")}\nnothing is applied`);
  writeReports(context.root, selections.filter((entry) => !excluded.includes(entry.role)));
  writePlans(plans);
  const note = excluded.length > 0 ? `excluded: ${excluded.join(", ")}\n` : "";
  return { exitCode: 0, stdout: `${shown}\napplied: ${plans.map((plan) => plan.role).join(", ")}\n${note}` };
}

export async function runAb(context: EngineContext, argv: string[], ctx: PluginCliContext): Promise<PluginCliResult> {
  const [sub, ...rest] = argv;
  switch (sub) {
    case "prepare":
      return prepareCommand(context, rest);
    case "freeze": {
      const frozen = freezeStand(context.root);
      return frozen.ok ? { exitCode: 0, stdout: `${frozen.commit}\n` } : refuse(frozen.error);
    }
    case "run":
      return runCommand(context, rest, ctx);
    case "collect":
      return collectCommand(context, rest);
    case "grade": {
      const [runId] = positionals(rest, []);
      if (!runId) return refuse(`usage: ${AB_COMMAND.usage}`);
      if (!ctx.projectId) return refuse("run this command from a bb project thread: the grader starts in the same project");
      const started = await startGrade(context, { runId, projectId: ctx.projectId, parentThreadId: ctx.threadId, regrade: rest.includes("--regrade") });
      return started.ok ? { exitCode: 0, stdout: `@thread:${started.threadId}\n${JSON.stringify({ gradeId: started.gradeId, threadId: started.threadId })}\n` } : refuse(started.error);
    }
    case "report":
      return reportCommand(context, rest, true);
    case "select":
      return selectCommand(context, rest);
    default:
      return refuse(`usage: ${AB_COMMAND.usage}`);
  }
}
