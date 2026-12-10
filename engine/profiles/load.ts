import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

import {
  chainSpec,
  compileVerdict,
  describeIssues,
  hasSummary,
  profilesFrontmatter,
  roleFrontmatter,
  type ChainDef,
  type RoleDef,
  type VerdictSpec,
} from "./schema";

export type { ChainDef, RoleDef, VerdictSpec } from "./schema";

export type ProfileFiles = { profiles: string; roles: Record<string, string> };

export type LoadResult =
  | {
      ok: true;
      roles: Map<string, RoleDef>;
      chains: Map<string, ChainDef>;
      version: string;
      files: ProfileFiles;
    }
  | { ok: false; errors: string[] };

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function splitFrontmatter(
  text: string,
): { data: unknown; body: string } | { error: string } {
  const match = FRONTMATTER.exec(text);
  if (!match) return { error: "missing YAML frontmatter" };
  let data: unknown;
  try {
    data = parse(match[1] ?? "");
  } catch (error) {
    return { error: `invalid YAML: ${message(error)}` };
  }
  const body = (match[2] ?? "").replace(/^(?:[ \t]*\r?\n)+/, "").replace(/\s+$/, "");
  return { data, body };
}

function loadRole(id: string, text: string, errors: string[], file: string): RoleDef | null {
  const split = splitFrontmatter(text);
  if ("error" in split) {
    errors.push(`${file}: ${split.error}`);
    return null;
  }
  const parsed = roleFrontmatter.safeParse(split.data);
  if (!parsed.success) {
    errors.push(`${file}: ${describeIssues(parsed.error)}`);
    return null;
  }
  const front = parsed.data;
  let verdictSpec: VerdictSpec | null = null;
  if (front.verdict) {
    verdictSpec = front.verdict;
    if (!hasSummary(verdictSpec)) {
      errors.push(`${file}: verdict.fields must include a required string field "summary"`);
      return null;
    }
  }
  return {
    id,
    providerId: front.provider,
    model: front.model,
    reasoningLevel: front.reasoning,
    skills: front.skills,
    writes: front.writes,
    longLived: front.long_lived,
    artifact: front.artifact ?? null,
    verdictSpec,
    verdict: verdictSpec ? compileVerdict(verdictSpec) : null,
    body: split.body,
  };
}

function readFiles(root: string, errors: string[]): ProfileFiles {
  const files: ProfileFiles = { profiles: "", roles: {} };
  const directory = join(root, "roles");
  if (!existsSync(directory)) {
    errors.push(`roles directory not found: ${directory}`);
  } else {
    for (const name of readdirSync(directory).filter((entry) => entry.endsWith(".md")).sort()) {
      files.roles[name.slice(0, -3)] = readFileSync(join(directory, name), "utf8");
    }
  }
  const file = join(root, "profiles", "Profiles.md");
  if (!existsSync(file)) errors.push(`profiles file not found: ${file}`);
  else files.profiles = readFileSync(file, "utf8");
  return files;
}

function loadRoles(files: ProfileFiles, errors: string[]): Map<string, RoleDef> {
  const roles = new Map<string, RoleDef>();
  for (const [id, text] of Object.entries(files.roles)) {
    const role = loadRole(id, text, errors, `roles/${id}.md`);
    if (role) roles.set(id, role);
  }
  return roles;
}

function loadChains(
  text: string,
  roles: Map<string, RoleDef>,
  errors: string[],
): Map<string, ChainDef> {
  const chains = new Map<string, ChainDef>();
  const split = splitFrontmatter(text);
  if ("error" in split) {
    errors.push(`profiles/Profiles.md: ${split.error}`);
    return chains;
  }
  const top = profilesFrontmatter.safeParse(split.data);
  if (!top.success) {
    errors.push(`profiles/Profiles.md: ${describeIssues(top.error)}`);
    return chains;
  }
  for (const [id, raw] of Object.entries(top.data.chains)) {
    const parsed = chainSpec.safeParse(raw);
    if (!parsed.success) {
      errors.push(`chain "${id}": ${describeIssues(parsed.error)}`);
      continue;
    }
    const spec = parsed.data;
    const before = errors.length;
    const states = new Set(spec.states);
    const known = (state: string) => states.has(state);
    if (!known(spec.initial)) errors.push(`chain "${id}": unknown state "${spec.initial}" as initial`);
    for (const terminal of spec.terminals) {
      if (!known(terminal)) errors.push(`chain "${id}": unknown state "${terminal}" in terminals`);
    }
    const transitions: Record<string, string[]> = {};
    const conditions: Record<string, string> = {};
    for (const [from, entries] of Object.entries(spec.transitions)) {
      const targets: string[] = [];
      for (const entry of entries) {
        const to = typeof entry === "string" ? entry : entry.to;
        if (targets.includes(to)) errors.push(`chain "${id}": duplicate transition ${from}>${to}`);
        targets.push(to);
        if (typeof entry === "string") continue;
        conditions[`${from}>${to}`] = entry.when.status;
        if (spec.terminals.includes(from)) {
          errors.push(`chain "${id}": transition ${from}>${to}: when is allowed only on a non-terminal state`);
          continue;
        }
        const statuses = roles.get(from)?.verdictSpec?.status;
        if (statuses && !statuses.includes(entry.when.status)) {
          errors.push(
            `chain "${id}": transition ${from}>${to}: status "${entry.when.status}" is not a verdict status of role "${from}"`,
          );
        }
      }
      transitions[from] = targets;
      for (const state of [from, ...targets]) {
        if (!known(state)) errors.push(`chain "${id}": unknown state "${state}" in transitions`);
      }
    }
    for (const state of spec.states.filter((entry) => !spec.terminals.includes(entry))) {
      const role = roles.get(state);
      if (!role) {
        errors.push(`chain "${id}": missing role "${state}"`);
        continue;
      }
      if (!role.verdictSpec) errors.push(`chain "${id}": role "${state}" has no verdict schema`);
      if (!role.artifact) errors.push(`chain "${id}": role "${state}" has no artifact`);
    }
    if (errors.length > before) continue;
    chains.set(id, {
      id,
      initial: spec.initial,
      states: spec.states,
      terminals: spec.terminals,
      transitions,
      conditions,
      maxRework: spec.max_rework,
      fixPushBudget: spec.fix_push_budget ?? null,
    });
  }
  return chains;
}

function readVersion(root: string, errors: string[]): string {
  try {
    return execFileSync("git", ["-C", root, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (error) {
    errors.push(`profile version unavailable: ${message(error).split("\n")[0]}`);
    return "";
  }
}

export function parseProfiles(files: ProfileFiles, version: string, errors: string[] = []): LoadResult {
  const roles = loadRoles(files, errors);
  const chains = errors.some((error) => error.startsWith("profiles file not found"))
    ? new Map<string, ChainDef>()
    : loadChains(files.profiles, roles, errors);
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, roles, chains, version, files };
}

export function loadProfiles(root: string): LoadResult {
  const errors: string[] = [];
  const files = readFiles(root, errors);
  const version = readVersion(root, errors);
  return parseProfiles(files, version, errors);
}

export function loadProfilesFromSnapshot(files: ProfileFiles, version: string): LoadResult {
  return parseProfiles(files, version);
}
