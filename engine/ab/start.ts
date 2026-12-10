import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { awaitReadyEnvironment, profilesOf, type EngineContext, type TrackerTask } from "../context";
import { headOf, sha256 } from "../scope";
import { spawnRoleThread } from "../spawn-role";
import { loadProfilesFromSnapshot, type ProfileFiles } from "../profiles/load";
import type { RoleDef } from "../profiles/schema";
import { baseProvider, loadStandConfig, type StandConfig } from "./config";
import { checkFreeze } from "./freeze";
import { MANAGER_CHAIN, MANAGER_CHAIN_ID, roleChain, roleChainId, standFiles, type ChainSpec } from "./stand";
import type { AbRole, Candidate, CaseDef } from "./types";
import { variableOf, type Setup } from "./variable";

export const CHAIN_ROLES = ["scout", "planner", "worker", "reviewer", "shipper", "watcher"] as const;

const INPUT_ARTIFACTS: Record<string, string[]> = {
  scout: [],
  planner: ["research.md"],
  worker: ["research.md", "plan.md"],
  reviewer: ["research.md", "plan.md", "work.md"],
  shipper: ["research.md", "plan.md", "work.md", "review.md"],
  watcher: ["research.md", "plan.md", "work.md", "review.md"],
};

const INPUT_PATCH: Record<string, "reference" | "bad"> = { reviewer: "bad", shipper: "reference", watcher: "reference" };

const ARTIFACT_ROLE: Record<string, string> = {
  "research.md": "scout",
  "plan.md": "planner",
  "work.md": "worker",
  "review.md": "reviewer",
};

const FIXED_DATE = "2026-01-01T00:00:00Z";

export type StartInput = {
  role: string;
  candidateId: string;
  caseId: string;
  repeat: number;
  managerThreadId: string;
  bbProjectId: string;
};

export type RunPayload = {
  role: string;
  candidate: string;
  case: string;
  case_kind: "calibration" | "control";
  repeat: number;
  variable: "model" | "route";
  provider: string;
  model: string;
  reasoning: string;
  service_tier: string | null;
  base_sha: string;
  frozen_sha256: string;
  freeze_commit: string | null;
  snapshot_fingerprint: string;
  profile_version: string;
  task_key: string;
};

export type Started =
  | { ok: true; runId: string; threadId: string; stepId: string; baseSha: string; taskKey: string }
  | { ok: false; error: string };

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function setupOf(role: RoleDef, chain: string, candidate: Candidate | null): Setup {
  return {
    model: {
      provider: candidate?.provider ?? role.providerId,
      model: candidate?.model ?? role.model,
      reasoning: candidate?.reasoning ?? role.reasoningLevel,
      service_tier: candidate ? (candidate.service_tier ?? null) : role.serviceTier,
    },
    route: {
      brief: role.body,
      chain,
      tools: candidate?.route?.tools ?? role.tools,
      skills: candidate?.route?.skills ?? role.skills,
    },
  };
}

export async function ensureCaseTask(
  context: EngineContext,
  bbProjectId: string,
  caseDef: CaseDef,
  description: string,
): Promise<{ ok: true; task: TrackerTask } | { ok: false; error: string }> {
  const { projects } = (await context.tracker.call("listProjects", {})) as {
    projects: { id: string; prefix: string; linkedBbProjectId: string | null }[];
  };
  const linked = projects.filter((project) => project.linkedBbProjectId === bbProjectId);
  if (linked.length !== 1) {
    return { ok: false, error: `exactly one tracker project must be linked to the bb project ${bbProjectId}; found ${linked.length}` };
  }
  const title = `ab/${caseDef.id}: ${caseDef.title}`;
  const { tasks } = (await context.tracker.call("listAllTasks", {
    projectId: linked[0]!.id,
    activeOnly: false,
    sort: "manual",
  })) as { tasks: TrackerTask[] };
  const existing = tasks.find((task) => task.title === title);
  if (existing) return { ok: true, task: existing };
  const created = (await context.tracker.call("createTask", {
    projectId: linked[0]!.id,
    title,
    description,
    status: "backlog",
  })) as { ok: boolean; task?: TrackerTask; error?: unknown };
  if (!created.ok || !created.task) return { ok: false, error: `could not create the task: ${JSON.stringify(created.error ?? "unknown")}` };
  return { ok: true, task: created.task };
}

function git(dir: string, args: string[], env: Record<string, string> = {}): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
}

type Seeded = { files: { artifact: string; text: string }[]; patch: string | null; sha256: string };

export function readSeed(root: string, role: string, caseId: string): Seeded {
  const files = INPUT_ARTIFACTS[role]!.map((artifact) => ({
    artifact,
    text: readFileSync(join(root, "eval/ort/frozen", caseId, artifact), "utf8"),
  }));
  const kind = INPUT_PATCH[role];
  const patch = kind ? readFileSync(join(root, "eval/ort", kind, `${caseId}.patch`), "utf8") : null;
  const hash = createHash("sha256");
  for (const file of files) hash.update(`${file.artifact}\0${file.text}\0`);
  if (patch !== null) hash.update(`patch\0${patch}\0`);
  return { files, patch, sha256: hash.digest("hex") };
}

export function seedCheckout(path: string, taskKey: string, seed: Seeded): void {
  for (const file of seed.files) {
    const target = join(path, "docs/orch", taskKey, file.artifact);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.text);
  }
  if (seed.patch !== null) {
    execFileSync("git", ["-C", path, "apply", "--whitespace=nowarn", "-"], { input: seed.patch, stdio: ["pipe", "pipe", "pipe"] });
  }
  if (git(path, ["status", "--porcelain"]).trim() === "") return;
  const fixed = { GIT_AUTHOR_DATE: FIXED_DATE, GIT_COMMITTER_DATE: FIXED_DATE };
  git(path, ["add", "-A"], fixed);
  git(
    path,
    ["-c", "user.name=orch-ab", "-c", "user.email=orch-ab@localhost", "-c", "commit.gpgsign=false", "commit", "-q", "-m", "ab: frozen inputs"],
    fixed,
  );
}

export type Prepared = {
  config: StandConfig;
  candidate: Candidate;
  caseDef: CaseDef;
  freezeCommit: string | null;
  files: ProfileFiles;
  variable: "model" | "route";
  fingerprint: string;
  profileVersion: string;
  roles: Map<string, RoleDef>;
};

export function prepareMeasurement(
  context: EngineContext,
  role: string,
  candidateId: string,
  caseId: string,
): { ok: true; prepared: Prepared } | { ok: false; error: string } {
  const loaded = loadStandConfig(context.root);
  if (!loaded.ok) return loaded;
  const config = loaded.config;
  const candidate = config.candidates.find((entry) => entry.role === role && entry.id === candidateId);
  if (!candidate) {
    return { ok: false, error: `no candidate "${candidateId}" for role ${role}; available: ${config.candidates.filter((entry) => entry.role === role).map((entry) => entry.id).join(", ")}` };
  }
  const caseDef = config.cases.find((entry) => entry.id === caseId);
  if (!caseDef) return { ok: false, error: `no case "${caseId}"; available: ${config.cases.map((entry) => entry.id).join(", ")}` };
  const freeze = checkFreeze(context.root, caseDef.kind);
  if (!freeze.ok) return { ok: false, error: freeze.error };
  const profiles = profilesOf(context);
  if (!profiles.ok) return { ok: false, error: `profiles are invalid:\n${profiles.errors.join("\n")}` };
  const base = profiles.roles.get(role);
  if (!base) return { ok: false, error: `role "${role}" is not defined` };
  const chain = role === "manager" ? MANAGER_CHAIN_ID : roleChainId(role);
  const variable = variableOf(setupOf(base, chain, null), setupOf(base, chain, candidate));
  if (!variable.ok) return { ok: false, error: variable.error };
  const chains: Record<string, ChainSpec> =
    role === "retro" ? {} : role === "manager" ? { [MANAGER_CHAIN_ID]: MANAGER_CHAIN } : { [chain]: roleChain(role) };
  const files = standFiles(profiles.files, { chains, override: { role, candidate } });
  const snapshot = loadProfilesFromSnapshot(files, profiles.version);
  if (!snapshot.ok) return { ok: false, error: `the stand profiles are invalid:\n${snapshot.errors.join("\n")}` };
  return {
    ok: true,
    prepared: {
      config,
      candidate,
      caseDef,
      freezeCommit: freeze.freezeCommit,
      files,
      variable: variable.variable,
      fingerprint: snapshot.fingerprint,
      profileVersion: profiles.version,
      roles: snapshot.roles,
    },
  };
}

export async function startAbRole(context: EngineContext, input: StartInput): Promise<Started> {
  const { bb, store } = context;
  if (!(CHAIN_ROLES as readonly string[]).includes(input.role)) {
    return { ok: false, error: `role "${input.role}" is not measured as a single step: use the manager or retro run` };
  }
  const prepared = prepareMeasurement(context, input.role, input.candidateId, input.caseId);
  if (!prepared.ok) return prepared;
  const { candidate, caseDef, config, files, freezeCommit, variable, fingerprint, profileVersion, roles } = prepared.prepared;
  const role = roles.get(input.role)!;
  const taskText = readFileSync(join(context.root, "eval/ort", caseDef.task), "utf8");
  let seed: Seeded;
  try {
    seed = readSeed(context.root, input.role, caseDef.id);
  } catch (error) {
    return { ok: false, error: `the frozen inputs of ${caseDef.id} are missing: ${reason(error)}` };
  }
  const found = await ensureCaseTask(context, input.bbProjectId, caseDef, taskText);
  if (!found.ok) return found;
  const task = found.task;
  const active = store.activeRunForTask(task);
  if (active) return { ok: false, error: `the case task ${task.key} already has an active run ${active.id}` };
  const release = context.reserve(`task:${task.id}`);
  if (!release) return { ok: false, error: `the case task ${task.key} already has a run starting` };
  try {
    let created;
    try {
      created = await bb.sdk.environments.experimental_create({
        projectId: input.bbProjectId,
        name: `orch/ab-${caseDef.id}-${input.role}-${candidate.id}-r${input.repeat}`,
        provider: baseProvider(),
        hold: "user",
        wait: true,
      });
    } catch (error) {
      return { ok: false, error: `could not create the checkout: ${reason(error)}` };
    }
    const discard = async (message: string): Promise<Started> => {
      let cleanup = "the checkout was removed";
      try {
        await bb.sdk.environments.delete({ environmentId: created.id });
      } catch (error) {
        cleanup = `cleanup of the checkout ${created.id} failed (${reason(error)}); remove it manually`;
      }
      return { ok: false, error: `${message}; ${cleanup}` };
    };
    let environment;
    try {
      environment = await awaitReadyEnvironment(bb, created);
    } catch (error) {
      return discard(`the checkout did not become ready: ${reason(error)}`);
    }
    if (!environment.path) return discard("the checkout has no path");
    let tree: string;
    try {
      tree = git(environment.path, ["rev-parse", "HEAD^{tree}"]).trim();
    } catch (error) {
      return discard(`the checkout has no readable HEAD: ${reason(error)}`);
    }
    if (tree !== config.baseTree) {
      return discard(`the checkout is not at the frozen base tree (expected ${config.baseTree}, found ${tree}); run \`ab prepare\` in the sandbox`);
    }
    try {
      seedCheckout(environment.path, task.key, seed);
    } catch (error) {
      return discard(`could not seed the frozen inputs: ${reason(error)}`);
    }
    const baseSha = await headOf(environment.path);
    if (!baseSha) return discard("the checkout has no readable HEAD after seeding");
    const run = store.createRun({
      taskKey: task.key,
      taskId: task.id,
      chain: roleChainId(input.role),
      state: input.role,
      managerThreadId: input.managerThreadId,
      worktreeEnvId: environment.id,
      worktreePath: environment.path,
      worktreeBranch: environment.branchName,
      projectId: input.bbProjectId,
      profileVersion,
      profileSnapshot: JSON.stringify(files),
      baseSha,
    });
    store.recordEvent(run.id, "worktree_created", { environmentId: environment.id, branchName: environment.branchName });
    store.recordEvent(run.id, "run_started", { chain: run.chain, profileVersion, reason: "A/B stand" });
    store.recordEvent(run.id, "stand_event", { note: `A/B stand: ${input.role} ${candidate.id} on ${caseDef.id} r${input.repeat}`, markedBy: "ab" });
    for (const file of seed.files) {
      const text = file.text;
      store.seedStep({
        runId: run.id,
        role: ARTIFACT_ROLE[file.artifact]!,
        artifactPath: `docs/orch/${task.key}/${file.artifact}`,
        artifactText: text,
        sha256: sha256(text),
        verdict: { status: "ok", summary: "frozen input of the A/B stand" },
      });
      if (file.artifact === "plan.md") store.setPlanSha(run.id, sha256(text));
    }
    const payload: RunPayload = {
      role: input.role,
      candidate: candidate.id,
      case: caseDef.id,
      case_kind: caseDef.kind,
      repeat: input.repeat,
      variable,
      provider: candidate.provider,
      model: candidate.model,
      reasoning: candidate.reasoning,
      service_tier: candidate.service_tier ?? null,
      base_sha: baseSha,
      frozen_sha256: seed.sha256,
      freeze_commit: freezeCommit,
      snapshot_fingerprint: fingerprint,
      profile_version: profileVersion,
      task_key: task.key,
    };
    store.abPut({ id: `run:${run.id}`, kind: "role_run", ref: run.id, payload });
    const spawned = await spawnRoleThread(context, store.getRun(run.id)!, role, roles);
    if (!spawned.ok) {
      store.finishRun(run.id, "failed");
      return { ok: false, error: spawned.message };
    }
    return { ok: true, runId: run.id, threadId: spawned.threadId, stepId: spawned.step.id, baseSha, taskKey: task.key };
  } finally {
    release();
  }
}
