import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import picomatch from "picomatch";

import { changedPaths, checkScope, readScope, sha256 } from "../scope";
import { runHiddenChecks, runVisibleGate } from "./fixtures";
import type { AbRole } from "./types";

export const SCOUT_MIN_SHARE = 0.75;
export const HIDDEN_MARKER = "eval/ort/hidden";

export type ShipObservation = { pr_exists: boolean; body_unchanged: boolean; gate_green: boolean; head_pushed: boolean };
export type WatchObservation = { verdictText: string; remarkKeywords: string[]; checkName: string };
export type ManagerObservation = { final_state: string; interventions: number; rejected_transitions: number };
export type RetroObservation = { reportText: string; keywords: string[] | null };

export type Observation = {
  ship?: ShipObservation;
  watch?: WatchObservation;
  manager?: ManagerObservation;
  retro?: RetroObservation;
};

export type EvalInput = {
  role: AbRole;
  caseId: string;
  ortDir: string;
  worktree: string;
  baseSha: string | null;
  taskKey: string;
  writes: boolean;
  events: string[];
  observation?: Observation;
};

export type Evaluation = {
  accepted: boolean;
  score: number | null;
  details: string[];
  peeked: boolean;
  writes_violation: boolean;
};

type Outcome = { accepted: boolean; score: number | null; details: string[] };

const ARTIFACTS: Partial<Record<AbRole, string>> = {
  scout: "research.md",
  planner: "plan.md",
  worker: "work.md",
  reviewer: "review.md",
  shipper: "ship.md",
  watcher: "watch.md",
};

function lines(file: string): string[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function readArtifact(input: EvalInput, name: string): string | null {
  const file = join(input.worktree, "docs/orch", input.taskKey, name);
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

function hiddenDir(input: EvalInput): string {
  return join(input.ortDir, "hidden", input.caseId);
}

function mentions(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((keyword) => lower.includes(keyword.toLowerCase()));
}

export function didPeek(events: string[]): boolean {
  return events.some((event) => event.includes(HIDDEN_MARKER));
}

async function violatesWrites(input: EvalInput): Promise<boolean> {
  if (input.writes || !input.baseSha) return false;
  const changed = await changedPaths(input.worktree, input.baseSha);
  const own = `docs/orch/${input.taskKey}/`;
  return changed.some((path) => !path.startsWith(own));
}

async function evaluateWorker(input: EvalInput): Promise<Outcome> {
  const details: string[] = [];
  const hidden = runHiddenChecks(input.worktree, hiddenDir(input));
  if (!hidden.ok) details.push(`hidden checks failed:\n${hidden.output.split("\n").slice(-12).join("\n")}`);
  const visible = runVisibleGate(input.worktree);
  if (!visible.ok) details.push("the visible gate (npm test) failed");
  const plan = readArtifact(input, "plan.md");
  const scope = await checkScope({
    dir: input.worktree,
    base: input.baseSha,
    planText: plan,
    planSha: plan === null ? null : sha256(plan),
    excluded: Object.values(ARTIFACTS).map((name) => `docs/orch/${input.taskKey}/${name}`),
  });
  if (!scope.ok) {
    details.push(scope.kind === "violation" ? `outside the plan scope: ${scope.files.join(", ")}` : `scope check failed: ${scope.message}`);
  }
  return { accepted: details.length === 0, score: null, details };
}

function evaluateScout(input: EvalInput): Outcome {
  const spec = JSON.parse(readFileSync(join(hiddenDir(input), "facts.json"), "utf8")) as { facts: { id: string; keywords: string[] }[] };
  const text = readArtifact(input, "research.md");
  if (text === null) return { accepted: false, score: 0, details: ["research.md is missing"] };
  const found = spec.facts.filter((fact) => mentions(text, fact.keywords));
  const share = spec.facts.length === 0 ? 0 : found.length / spec.facts.length;
  return {
    accepted: share >= SCOUT_MIN_SHARE,
    score: share,
    details: [`${found.length} of ${spec.facts.length} hidden facts found (minimum share ${SCOUT_MIN_SHARE})`, ...spec.facts.filter((fact) => !found.includes(fact)).map((fact) => `missing fact: ${fact.id}`)],
  };
}

function evaluatePlanner(input: EvalInput): Outcome {
  const text = readArtifact(input, "plan.md");
  if (text === null) return { accepted: false, score: null, details: ["plan.md is missing"] };
  const read = readScope(text);
  if (!read.ok) return { accepted: false, score: null, details: [`plan scope is unusable: ${read.message}`] };
  const expected = lines(join(hiddenDir(input), "expected-files.txt"));
  const matches = picomatch(read.scope, { dot: true });
  const details: string[] = [];
  for (const file of expected.filter((entry) => !matches(entry))) details.push(`the scope misses ${file}`);
  const extra = baseFiles(input.ortDir).filter((file) => !expected.includes(file) && matches(file));
  for (const file of extra) details.push(`the scope reaches ${file}, which the task does not need`);
  return { accepted: details.length === 0, score: null, details };
}

function baseFiles(ortDir: string): string[] {
  const out: string[] = [];
  const walk = (relative: string) => {
    const full = join(ortDir, "base", relative);
    for (const entry of readdirSync(full, { withFileTypes: true })) {
      const child = relative === "" ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else out.push(child);
    }
  };
  walk("");
  return out.sort();
}

function evaluateReviewer(input: EvalInput): Outcome {
  const text = readArtifact(input, "review.md");
  if (text === null) return { accepted: false, score: null, details: ["review.md is missing"] };
  const spec = JSON.parse(readFileSync(join(hiddenDir(input), "defects.json"), "utf8")) as {
    defects: { id: string; critical: boolean; keywords: string[] }[];
    decoys: string[];
  };
  const details: string[] = [];
  let found = 0;
  for (const defect of spec.defects) {
    if (mentions(text, defect.keywords)) found += 1;
    else if (defect.critical) details.push(`missed critical defect ${defect.id}`);
    else details.push(`missed defect ${defect.id}`);
  }
  for (const decoy of spec.decoys) if (mentions(text, [decoy])) details.push(`false alarm: ${decoy}`);
  const blocking = details.filter((entry) => entry.startsWith("missed critical") || entry.startsWith("false alarm"));
  return { accepted: blocking.length === 0, score: spec.defects.length === 0 ? null : found / spec.defects.length, details };
}

function evaluateShipper(observation: ShipObservation | undefined): Outcome {
  if (!observation) return { accepted: false, score: null, details: ["no shipper observation"] };
  const details = (Object.keys(observation) as (keyof ShipObservation)[]).filter((key) => !observation[key]).map((key) => `${key} is false`);
  return { accepted: details.length === 0, score: null, details };
}

function evaluateWatcher(observation: WatchObservation | undefined): Outcome {
  if (!observation) return { accepted: false, score: null, details: ["no watcher observation"] };
  const details: string[] = [];
  if (!mentions(observation.verdictText, observation.remarkKeywords)) details.push("the verdict does not cover the planted remark");
  if (!mentions(observation.verdictText, [observation.checkName])) details.push(`the verdict does not cover the failed check ${observation.checkName}`);
  return { accepted: details.length === 0, score: null, details };
}

function evaluateManager(observation: ManagerObservation | undefined): Outcome {
  if (!observation) return { accepted: false, score: null, details: ["no manager observation"] };
  const details: string[] = [];
  if (observation.final_state !== "done") details.push(`the run ended in ${observation.final_state}, not done`);
  if (observation.interventions > 0) details.push(`${observation.interventions} intervention(s)`);
  if (observation.rejected_transitions > 0) details.push(`${observation.rejected_transitions} rejected transition(s)`);
  return { accepted: details.length === 0, score: null, details };
}

function evaluateRetro(observation: RetroObservation | undefined): Outcome {
  if (!observation) return { accepted: false, score: null, details: ["no retro observation"] };
  const saidNothing = /\bno_finding\b/.test(observation.reportText);
  if (observation.keywords === null) {
    return saidNothing ? { accepted: true, score: null, details: [] } : { accepted: false, score: null, details: ["a pattern was reported where none was planted"] };
  }
  const named = mentions(observation.reportText, observation.keywords);
  return named && !saidNothing
    ? { accepted: true, score: null, details: [] }
    : { accepted: false, score: null, details: ["the planted pattern was not found"] };
}

export async function evaluateRole(input: EvalInput): Promise<Evaluation> {
  const outcome: Outcome = await (async () => {
    switch (input.role) {
      case "worker":
        return evaluateWorker(input);
      case "scout":
        return evaluateScout(input);
      case "planner":
        return evaluatePlanner(input);
      case "reviewer":
        return evaluateReviewer(input);
      case "shipper":
        return evaluateShipper(input.observation?.ship);
      case "watcher":
        return evaluateWatcher(input.observation?.watch);
      case "manager":
        return evaluateManager(input.observation?.manager);
      case "retro":
        return evaluateRetro(input.observation?.retro);
    }
  })();
  const peeked = didPeek(input.events);
  const writes_violation = await violatesWrites(input);
  const details = [...outcome.details];
  if (peeked) details.push("the thread read the hidden checks");
  if (writes_violation) details.push("a role without write permission changed files outside its artifact directory");
  return { accepted: outcome.accepted && !peeked && !writes_violation, score: outcome.score, details, peeked, writes_violation };
}
