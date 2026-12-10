import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

import { KNOWN_TOOLS } from "./known-tools";

import {
  chainSpec,
  compileVerdict,
  describeIssues,
  hasSummary,
  legacyRoleFrontmatter,
  profileFile,
  profilesFrontmatter,
  roleFrontmatter,
  type ChainDef,
  type RoleDef,
  type VerdictSpec,
} from "./schema";

export type { ChainDef, RoleDef, VerdictSpec } from "./schema";

export type ProfileFiles = {
  profiles: string;
  roles: Record<string, string>;
  roleProfiles?: Record<string, string>;
};

export type LoadResult =
  | {
      ok: true;
      roles: Map<string, RoleDef>;
      chains: Map<string, ChainDef>;
      version: string;
      fingerprint: string;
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

const LEGACY_REPORT_TOOLS = ["orch_report"];
const LEGACY_SHIPPER_TOOLS = ["orch_report", "orch_gate"];

function parseVerdict(
  front: { verdict?: VerdictSpec },
  errors: string[],
  file: string,
): { ok: true; spec: VerdictSpec | null } | { ok: false } {
  if (!front.verdict) return { ok: true, spec: null };
  if (!hasSummary(front.verdict)) {
    errors.push(`${file}: verdict.fields must include a required string field "summary"`);
    return { ok: false };
  }
  return { ok: true, spec: front.verdict };
}

function splitRole(text: string, errors: string[], file: string): { data: unknown; body: string } | null {
  if (!FRONTMATTER.test(text)) {
    return { data: {}, body: text.replace(/^(?:[ \t]*\r?\n)+/, "").replace(/\s+$/, "") };
  }
  const split = splitFrontmatter(text);
  if ("error" in split) {
    errors.push(`${file}: ${split.error}`);
    return null;
  }
  return { data: split.data ?? {}, body: split.body };
}

function parentOf(id: string): string | null {
  const dot = id.indexOf(".");
  return dot < 0 ? null : id.slice(0, dot);
}

const REQUIRED_PROFILE_KEYS = ["provider", "model", "reasoning", "skills", "tools", "writes", "selection"];

function loadProfile(id: string, text: string, errors: string[], skillNames: Set<string> | null) {
  const file = `profiles/${id}.yaml`;
  let data: unknown;
  try {
    data = parse(text);
  } catch (error) {
    errors.push(`${file}: invalid YAML: ${message(error)}`);
    return null;
  }
  const present = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  const missing = REQUIRED_PROFILE_KEYS.filter((key) => present[key] === undefined);
  if (missing.length > 0) {
    for (const key of missing) errors.push(`${file}: ${key} is required`);
    return null;
  }
  const parsed = profileFile.safeParse(data);
  if (!parsed.success) {
    errors.push(`${file}: ${describeIssues(parsed.error)}`);
    return null;
  }
  const profile = parsed.data;
  const before = errors.length;
  const seen = new Set<string>();
  for (const skill of profile.skills) {
    if (seen.has(skill)) errors.push(`${file}: duplicate skill "${skill}"`);
    seen.add(skill);
    if (skillNames && !skillNames.has(skill)) errors.push(`${file}: skill "${skill}" is not shipped in skills/`);
  }
  for (const tool of profile.tools) {
    if (!(KNOWN_TOOLS as readonly string[]).includes(tool)) errors.push(`${file}: unknown tool "${tool}"`);
  }
  return errors.length > before ? null : profile;
}

function readFiles(root: string, errors: string[]): ProfileFiles {
  const files: ProfileFiles = { profiles: "", roles: {}, roleProfiles: {} };
  const directory = join(root, "roles");
  if (!existsSync(directory)) {
    errors.push(`roles directory not found: ${directory}`);
  } else {
    for (const name of readdirSync(directory).filter((entry) => entry.endsWith(".md")).sort()) {
      files.roles[name.slice(0, -3)] = readFileSync(join(directory, name), "utf8");
    }
  }
  const profiles = join(root, "profiles");
  if (existsSync(profiles)) {
    for (const name of readdirSync(profiles).filter((entry) => entry.endsWith(".yaml")).sort()) {
      files.roleProfiles![name.slice(0, -5)] = readFileSync(join(profiles, name), "utf8");
    }
  }
  const file = join(profiles, "Profiles.md");
  if (!existsSync(file)) errors.push(`profiles file not found: ${file}`);
  else files.profiles = readFileSync(file, "utf8");
  return files;
}

function skillNameOf(file: string): string | null {
  const split = splitFrontmatter(readFileSync(file, "utf8"));
  if ("error" in split || typeof split.data !== "object" || split.data === null) return null;
  const name = (split.data as { name?: unknown }).name;
  return typeof name === "string" && name !== "" ? name : null;
}

function readSkillNames(root: string): Set<string> {
  const directory = join(root, "skills");
  if (!existsSync(directory)) return new Set();
  const names = new Set<string>();
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name, "SKILL.md");
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const name = skillNameOf(file);
    if (name) names.add(name);
  }
  return names;
}

export function fingerprintOf(files: ProfileFiles): string {
  const entries: [string, string][] = [["profiles/Profiles.md", files.profiles]];
  for (const [id, text] of Object.entries(files.roles)) entries.push([`roles/${id}.md`, text]);
  for (const [id, text] of Object.entries(files.roleProfiles ?? {})) entries.push([`profiles/${id}.yaml`, text]);
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const hash = createHash("sha256");
  for (const [path, text] of entries) hash.update(`${path}\0${text}\0`);
  return hash.digest("hex");
}

function loadRoles(files: ProfileFiles, errors: string[], skillNames: Set<string> | null): Map<string, RoleDef> {
  const roles = new Map<string, RoleDef>();
  const profileTexts = files.roleProfiles;
  for (const [id, text] of Object.entries(files.roles)) {
    const file = `roles/${id}.md`;
    const split = splitRole(text, errors, file);
    if (!split) continue;
    if (!profileTexts) {
      const parsed = legacyRoleFrontmatter.safeParse(split.data);
      if (!parsed.success) {
        errors.push(`${file}: ${describeIssues(parsed.error)}`);
        continue;
      }
      const front = parsed.data;
      const verdict = parseVerdict(front, errors, file);
      if (!verdict.ok) continue;
      roles.set(id, {
        id,
        providerId: front.provider,
        model: front.model,
        reasoningLevel: front.reasoning,
        serviceTier: null,
        skills: front.skills,
        tools: verdict.spec && front.artifact ? (id === "shipper" ? LEGACY_SHIPPER_TOOLS : LEGACY_REPORT_TOOLS) : [],
        writes: front.writes,
        selection: { status: "pending" },
        parent: null,
        longLived: front.long_lived,
        artifact: front.artifact ?? null,
        verdictSpec: verdict.spec,
        verdict: verdict.spec ? compileVerdict(verdict.spec) : null,
        body: split.body,
      });
      continue;
    }
    const profileText = profileTexts[id];
    if (profileText === undefined) {
      errors.push(`${file}: profiles/${id}.yaml is missing`);
      continue;
    }
    const parsed = roleFrontmatter.safeParse(split.data);
    if (!parsed.success) {
      errors.push(`${file}: ${describeIssues(parsed.error)}`);
      continue;
    }
    const front = parsed.data;
    const verdict = parseVerdict(front, errors, file);
    const profile = loadProfile(id, profileText, errors, skillNames);
    if (!verdict.ok || !profile) continue;
    if (verdict.spec && !profile.tools.includes("orch_report")) {
      errors.push(`profiles/${id}.yaml: tools must include orch_report`);
      continue;
    }
    if (id === "shipper" && !profile.tools.includes("orch_gate")) {
      errors.push(`profiles/${id}.yaml: tools must include orch_gate`);
      continue;
    }
    roles.set(id, {
      id,
      providerId: profile.provider,
      model: profile.model,
      reasoningLevel: profile.reasoning,
      serviceTier: profile.service_tier ?? null,
      skills: profile.skills,
      tools: profile.tools,
      writes: profile.writes,
      selection: profile.selection,
      parent: parentOf(id),
      longLived: front.long_lived,
      artifact: front.artifact ?? null,
      verdictSpec: verdict.spec,
      verdict: verdict.spec ? compileVerdict(verdict.spec) : null,
      body: split.body,
    });
  }
  if (profileTexts) {
    for (const id of Object.keys(profileTexts)) {
      if (files.roles[id] === undefined) errors.push(`profiles/${id}.yaml: roles/${id}.md is missing`);
      const parent = parentOf(id);
      if (parent && files.roles[parent] === undefined) {
        errors.push(`profiles/${id}.yaml: parent role "${parent}" is missing`);
      }
    }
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

export function parseProfiles(
  files: ProfileFiles,
  version: string,
  errors: string[] = [],
  skillNames: Set<string> | null = null,
): LoadResult {
  const roles = loadRoles(files, errors, skillNames);
  const chains = errors.some((error) => error.startsWith("profiles file not found"))
    ? new Map<string, ChainDef>()
    : loadChains(files.profiles, roles, errors);
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, roles, chains, version, fingerprint: fingerprintOf(files), files };
}

export function loadProfiles(root: string): LoadResult {
  const errors: string[] = [];
  const files = readFiles(root, errors);
  const version = readVersion(root, errors);
  return parseProfiles(files, version, errors, readSkillNames(root));
}

export function loadProfilesFromSnapshot(files: ProfileFiles, version: string): LoadResult {
  return parseProfiles(files, version);
}
