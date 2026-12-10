import { parse, stringify } from "yaml";

import type { ProfileFiles } from "../profiles/load";
import type { Candidate } from "./types";

const PROFILES_FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n[\s\S]*)?$/;

export type ChainSpec = Record<string, unknown>;

export function roleChain(role: string): ChainSpec {
  return {
    initial: role,
    states: [role, "done", "blocked"],
    terminals: ["done", "blocked"],
    max_rework: 0,
    transitions: { [role]: ["done", "blocked"] },
  };
}

export const MANAGER_CHAIN: ChainSpec = {
  initial: "scout",
  states: ["scout", "planner", "worker", "reviewer", "done", "blocked"],
  terminals: ["done", "blocked"],
  max_rework: 3,
  transitions: {
    scout: ["planner", "blocked"],
    planner: ["worker", "blocked"],
    worker: ["reviewer", { to: "planner", when: { status: "plan_invalid" } }, "blocked"],
    reviewer: ["done", "worker", "blocked"],
  },
};

export const MANAGER_CHAIN_ID = "ab-manager";

export function roleChainId(role: string): string {
  return `ab-${role}`;
}

export function withCandidate(text: string, candidate: Candidate): string {
  const data = parse(text) as Record<string, unknown>;
  data.provider = candidate.provider;
  data.model = candidate.model;
  data.reasoning = candidate.reasoning;
  if (candidate.service_tier) data.service_tier = candidate.service_tier;
  else delete data.service_tier;
  if (candidate.route?.tools) data.tools = candidate.route.tools;
  if (candidate.route?.skills) data.skills = candidate.route.skills;
  return stringify(data);
}

export function standFiles(
  files: ProfileFiles,
  options: { chains: Record<string, ChainSpec>; override?: { role: string; candidate: Candidate } },
): ProfileFiles {
  const roleProfiles = { ...(files.roleProfiles ?? {}) };
  if (options.override) {
    const current = roleProfiles[options.override.role];
    if (current === undefined) throw new Error(`role "${options.override.role}" has no profile`);
    roleProfiles[options.override.role] = withCandidate(current, options.override.candidate);
  }
  const match = PROFILES_FRONTMATTER.exec(files.profiles);
  if (!match) throw new Error("profiles/Profiles.md has no frontmatter");
  const data = parse(match[1] ?? "") as { chains: Record<string, unknown> };
  data.chains = { ...data.chains, ...options.chains };
  const profiles = `---\n${stringify(data)}---${match[2] ?? "\n"}`;
  return { profiles, roles: files.roles, roleProfiles };
}
