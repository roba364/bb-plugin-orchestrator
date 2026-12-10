import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { loadProfiles } from "../engine/profiles/load";
import { createRunStore } from "../engine/store/runs";
import {
  activate,
  agentConfig,
  driveTo,
  driveToWorker,
  getRun,
  host,
  LAUNCHER,
  launch,
  MANAGER_CTX,
  managerPrompts,
  spawnRole,
  startRun,
  tool,
  toolNames,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const roots: string[] = [];
const CHAIN_ROLES = ["scout", "planner", "worker", "reviewer", "shipper", "watcher"];
const ALL_ROLES = ["manager", ...CHAIN_ROLES, "retro"];
const REASONING = ["low", "medium", "high"];

function git(...args: string[]) {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: state.root, stdio: "ignore" });
}

function makeRoot() {
  state.root = mkdtempSync(join(tmpdir(), "orch-apply-"));
  roots.push(state.root);
  for (const dir of ["roles", "profiles", "skills"]) cpSync(resolve(dir), join(state.root, dir), { recursive: true });
  mkdirSync(join(state.root, "skills", "orch-probe"), { recursive: true });
  writeFileSync(join(state.root, "skills", "orch-probe", "SKILL.md"), "---\nname: orch-probe\ndescription: probe\n---\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "base");
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function editProfile(role: string, change: (text: string) => string) {
  const file = join(state.root, "profiles", `${role}.yaml`);
  writeFileSync(file, change(readFileSync(file, "utf8")));
}

function distinctSettings() {
  ALL_ROLES.forEach((role, index) => {
    editProfile(role, (text) =>
      text
        .replace(/^provider: .*$/m, `provider: prov-${role}`)
        .replace(/^model: .*$/m, `model: model-${role}`)
        .replace(/^reasoning: .*$/m, `reasoning: ${REASONING[index % 3]}`),
    );
  });
  editProfile("worker", (text) => `${text}service_tier: fast\n`);
  editProfile("retro", (text) => `${text}service_tier: flex\n`);
  git("add", "-A");
  git("commit", "-qm", "settings");
}

type Spawn = { providerId: string; model: string; reasoningLevel: string; pluginMetadata: { role: string }; [key: string]: unknown };

function spawns(harness: Harness): Spawn[] {
  return harness.inspection.sdk.callsTo("threads.spawn").map((call) => call[0] as Spawn);
}

function lastSpawn(harness: Harness, role: string): Spawn {
  const found = spawns(harness).filter((request) => request.pluginMetadata?.role === role);
  if (found.length === 0) throw new Error(`no spawn for ${role}`);
  return found.at(-1)!;
}

test("a role thread is spawned with the profile settings", async () => {
  makeRoot();
  distinctSettings();
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "watcher");
  await spawnRole(harness, runId, "watcher");
  expect((await harness.runCli(["retro", "--period", "14"], LAUNCHER)).exitCode).toBe(0);
  const loaded = loadProfiles(state.root);
  if (!loaded.ok) throw new Error(loaded.errors.join("\n"));
  for (const role of ALL_ROLES) {
    const profile = loaded.roles.get(role)!;
    const request = lastSpawn(harness, role);
    expect(request, role).toMatchObject({
      providerId: `prov-${role}`,
      model: `model-${role}`,
      reasoningLevel: profile.reasoningLevel,
    });
    if (profile.serviceTier) expect(request.serviceTier, role).toBe(profile.serviceTier);
    else expect(request, role).not.toHaveProperty("serviceTier");
  }
  const steps = (await getRun(harness, runId)).steps as { role: string; settings: { serviceTier: string | null } }[];
  expect(steps.find((step) => step.role === "worker")!.settings.serviceTier).toBe("fast");
  expect(steps.find((step) => step.role === "scout")!.settings.serviceTier).toBeNull();
  expect(lastSpawn(harness, "worker").serviceTier).toBe("fast");
  expect(lastSpawn(harness, "retro").serviceTier).toBe("flex");
});

test("the declared skill is available only where declared", async () => {
  makeRoot();
  editProfile("worker", (text) => text.replace("skills: []", "skills:\n  - orch-probe"));
  git("add", "-A");
  git("commit", "-qm", "skill");
  const harness = await activate({ agentSkillIds: ["orchestrator", "orchestrator-retro", "orch-probe"] });
  const { runId } = await startRun(harness, "implement");
  await driveToWorker(harness, runId);
  await spawnRole(harness, runId, "worker");
  expect((await agentConfig(harness, { role: "worker", runId })).skills).toEqual(["orch-probe"]);
  expect((await agentConfig(harness, { role: "scout", runId })).skills).toEqual([]);
});

test("tools come from the profile", async () => {
  makeRoot();
  editProfile("scout", (text) => text.replace("  - orch_report", "  - orch_report\n  - orch_metrics"));
  git("add", "-A");
  git("commit", "-qm", "tools");
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const loaded = loadProfiles(state.root);
  if (!loaded.ok) throw new Error(loaded.errors.join("\n"));
  for (const role of CHAIN_ROLES) {
    expect(await toolNames(harness, { role, runId }), role).toEqual([...loaded.roles.get(role)!.tools].sort());
  }
  expect(await toolNames(harness, { role: "scout", runId })).toEqual(["orch_metrics", "orch_report"]);
  for (const role of ["manager", "retro"]) {
    expect(await toolNames(harness, { role }), role).toEqual([...loaded.roles.get(role)!.tools].sort());
  }
});

test("an unknown run gives no tools and no skills", async () => {
  makeRoot();
  const harness = await activate();
  expect(await agentConfig(harness, { role: "worker", runId: "no-such-run" })).toEqual({ tools: [], skills: [] });
  expect(await agentConfig(harness, { role: "worker" })).toEqual({ tools: [], skills: [] });
});

test("a profile naming a skill the plugin does not ship fails to load", async () => {
  makeRoot();
  const harness = await activate();
  await launch(harness);
  editProfile("worker", (text) => text.replace("skills: []", "skills:\n  - ghost-skill"));
  const refused = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "test" });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain('profiles/worker.yaml: skill "ghost-skill" is not shipped in skills/');
});

test("the Manager and retro keep their tools while the profile files are broken", async () => {
  makeRoot();
  const harness = await activate();
  const manager = loadProfiles(state.root);
  if (!manager.ok) throw new Error(manager.errors.join("\n"));
  await startRun(harness, "implement");
  expect(await toolNames(harness, { role: "retro" })).toEqual([...manager.roles.get("retro")!.tools].sort());
  writeFileSync(join(state.root, "profiles", "manager.yaml"), "broken: [");
  writeFileSync(join(state.root, "profiles", "retro.yaml"), "broken: [");
  const expected = [...manager.roles.get("manager")!.tools].sort();
  expect((await agentConfig(harness, { role: "manager" }, MANAGER_CTX.threadId)).tools).toEqual(expected);
  expect(await toolNames(harness, { role: "retro" })).toEqual([...manager.roles.get("retro")!.tools].sort());
});

test("the Manager prompt lists the tools of its profile", async () => {
  makeRoot();
  editProfile("manager", (text) => text.replace("  - orch_finish\n", ""));
  git("add", "-A");
  git("commit", "-qm", "manager tools");
  const harness = await activate();
  await launch(harness);
  const prompt = managerPrompts(harness)[0]!;
  const line = prompt.split("\n").find((entry) => entry.endsWith("are available in this thread."))!;
  expect(line).toContain("`orch_spawn_role`");
  expect(line).not.toContain("orch_finish");
});

test("a skill is matched by the name in its SKILL.md, not by the directory", async () => {
  makeRoot();
  const harness = await activate();
  await launch(harness);
  mkdirSync(join(state.root, "skills", "dir-name"), { recursive: true });
  writeFileSync(join(state.root, "skills", "dir-name", "SKILL.md"), "---\nname: real-name\ndescription: x\n---\n");
  editProfile("worker", (text) => text.replace("skills: []", "skills:\n  - dir-name"));
  const refused = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "test" });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain('skill "dir-name" is not shipped in skills/');
  editProfile("worker", (text) => text.replace("  - dir-name", "  - real-name"));
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "test" });
  expect(started.isError).toBe(false);
});

test("a Manager on a run with a legacy snapshot keeps the tools of the current profile", async () => {
  makeRoot();
  const harness = await activate();
  const base = resolve("test/fixtures/legacy-snapshot");
  const roles: Record<string, string> = {};
  for (const name of readdirSync(join(base, "roles"))) roles[name.slice(0, -3)] = readFileSync(join(base, "roles", name), "utf8");
  createRunStore(host!.bb.storage.database()).createRun({
    taskKey: "OR-1",
    taskId: "0".repeat(26),
    chain: "implement",
    state: "scout",
    managerThreadId: MANAGER_CTX.threadId,
    worktreeEnvId: "env-legacy",
    worktreePath: "/tmp/none",
    worktreeBranch: "bb/orch/OR-1",
    projectId: "proj_x",
    profileVersion: "old",
    profileSnapshot: JSON.stringify({ profiles: readFileSync(join(base, "Profiles.md"), "utf8"), roles }),
  });
  const current = loadProfiles(state.root);
  if (!current.ok) throw new Error(current.errors.join("\n"));
  expect((await agentConfig(harness, { role: "manager" }, MANAGER_CTX.threadId)).tools).toEqual(
    [...current.roles.get("manager")!.tools].sort(),
  );
});
