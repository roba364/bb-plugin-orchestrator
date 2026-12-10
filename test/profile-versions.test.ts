import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { loadProfilesFromSnapshot } from "../engine/profiles/load";
import { decide } from "../engine/transitions";
import {
  activate,
  getRun,
  launch,
  LAUNCHER_PROJECT,
  profiles,
  reportRole,
  spawnRole,
  startRun,
  tool,
  toolNames,
  transition,
  runCreates,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const roots: string[] = [];

function git(args: string[]) {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: state.root, stdio: "ignore" });
}

function makeRoot() {
  state.root = mkdtempSync(join(tmpdir(), "orch-root-"));
  roots.push(state.root);
  cpSync(resolve("roles"), join(state.root, "roles"), { recursive: true });
  cpSync(resolve("profiles"), join(state.root, "profiles"), { recursive: true });
  git(["init", "-q"]);
  git(["add", "-A"]);
  git(["commit", "-qm", "base"]);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function edit(file: string, change: (text: string) => string) {
  const path = join(state.root, file);
  writeFileSync(path, change(readFileSync(path, "utf8")));
}

function commitAll() {
  git(["add", "-A"]);
  git(["commit", "-qm", "edit"]);
}

async function secondTask(harness: Harness) {
  expect(
    await harness.runCli(["task", "create", "--project", "OR", "--title", "Second", "--description", "d"]),
  ).toMatchObject({ exitCode: 0 });
  const started = await harness.runCli(["start", "OR-2"], { threadId: "launcher", projectId: LAUNCHER_PROJECT });
  expect(started.exitCode).toBe(0);
  const managerThread = JSON.parse(started.stdout!.trim().split("\n").at(-1)!).threadId as string;
  return { threadId: managerThread, projectId: LAUNCHER_PROJECT };
}

test("broken profiles refuse a new run and name the errors", async () => {
  makeRoot();
  const harness = await activate();
  await launch(harness);
  edit("profiles/Profiles.md", () => "not frontmatter");
  const refused = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "test" });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("profiles are invalid");
  expect(refused.text).toContain("profiles/Profiles.md");
  expect(runCreates(harness)).toHaveLength(0);
  const cli = await harness.runCli(["start", "OR-1"], { threadId: "launcher", projectId: LAUNCHER_PROJECT });
  expect(cli.exitCode).toBe(1);
  expect(cli.stderr).toContain("profiles are invalid");
});

test("an in-flight run keeps the profile it started with", async () => {
  makeRoot();
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const original = await getRun(harness, runId);
  const scoutModel = readFileSync(join(state.root, "profiles/scout.yaml"), "utf8").match(/^model: (\S+)/m)![1];
  edit("profiles/scout.yaml", (text) => text.replace(/^model: \S+.*$/m, "model: edited-model"));
  edit("roles/scout.md", (text) => text.replace("You are the scout.", "You are the edited scout."));
  edit("profiles/Profiles.md", (text) => text.replace("      scout: [planner, blocked]\n      planner: [worker, blocked]\n      worker: [reviewer,", "      scout: [blocked]\n      planner: [worker, blocked]\n      worker: [reviewer,"));
  const scoutThread = await spawnRole(harness, runId, "scout");
  const spawn = harness.inspection.sdk.callsTo("threads.spawn")[1]?.[0] as { model: string; prompt: string };
  expect(spawn.model).toBe(scoutModel);
  expect(spawn.prompt).not.toContain("edited scout");
  expect((await reportRole(harness, scoutThread, "scout")).isError).toBe(false);
  expect((await transition(harness, runId, "planner")).isError).toBe(false);
  commitAll();
  expect((await getRun(harness, runId)).profileVersion).toBe(original.profileVersion);
  const other = await secondTask(harness);
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-2", chain: "implement", reason: "test" }, other);
  expect(started.isError).toBe(false);
  const next = JSON.parse(started.text) as { runId: string; profileVersion: string };
  expect(next.profileVersion).not.toBe(original.profileVersion);
  const spawned = await tool(harness, "orch_spawn_role", { runId: next.runId, role: "scout" }, other);
  expect(spawned.isError).toBe(false);
  expect((harness.inspection.sdk.callsTo("threads.spawn").at(-1)?.[0] as { model: string }).model).toBe("edited-model");
  const nextScout = (await getRun(harness, next.runId)).steps[0].threadId as string;
  expect((await reportRole(harness, nextScout, "scout", undefined, "OR-2")).isError).toBe(false);
  expect((await tool(harness, "orch_transition", { runId: next.runId, to: "planner" }, other)).isError).toBe(true);
});

test("an in-flight run keeps working while profiles are broken", async () => {
  makeRoot();
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  edit("profiles/Profiles.md", () => "broken");
  edit("roles/scout.md", () => "broken");
  const scoutThread = await spawnRole(harness, runId, "scout");
  expect(await toolNames(harness, { role: "scout", runId })).toEqual(["orch_report"]);
  expect((await reportRole(harness, scoutThread, "scout")).isError).toBe(false);
  expect((await transition(harness, runId, "planner")).isError).toBe(false);
  expect((await tool(harness, "orch_finish", { runId, status: "blocked", reason: "stop" })).isError).toBe(false);
  expect(await getRun(harness, runId)).toMatchObject({ status: "blocked" });
});

function legacySnapshot() {
  const base = resolve("test/fixtures/legacy-snapshot");
  const roles: Record<string, string> = {};
  for (const name of readdirSync(join(base, "roles"))) roles[name.slice(0, -3)] = readFileSync(join(base, "roles", name), "utf8");
  return { profiles: readFileSync(join(base, "Profiles.md"), "utf8"), roles };
}

test("a snapshot of an older run without roleProfiles still loads", () => {
  const old = loadProfilesFromSnapshot(legacySnapshot(), "old-version");
  if (!old.ok) throw new Error(old.errors.join("\n"));
  expect(old.roles.get("worker")).toMatchObject({
    providerId: "claude-code",
    model: "claude-sonnet-5-5",
    reasoningLevel: "medium",
    writes: true,
    tools: ["orch_report"],
    serviceTier: null,
  });
  expect(old.roles.get("shipper")!.tools).toEqual(["orch_report", "orch_gate"]);
  expect(old.roles.get("manager")!.tools).toEqual([]);
});

test("a profile snapshot without long_lived reads as not long lived", () => {
  const snapshot = legacySnapshot();
  const roles = Object.fromEntries(
    Object.entries(snapshot.roles).map(([id, text]) => [id, text.replace(/^long_lived: .*\n/m, "")]),
  );
  expect(roles.watcher).not.toContain("long_lived");
  const old = loadProfilesFromSnapshot({ profiles: snapshot.profiles, roles }, "old-version");
  if (!old.ok) throw new Error(old.errors.join("\n"));
  expect([...old.roles.values()].map((role) => role.longLived)).toEqual(new Array(old.roles.size).fill(false));
});

type ProfilesReply = {
  ok: boolean;
  errors?: string[];
  version?: string;
  roles?: { id: string; model: string; chains: string[] }[];
  chains?: {
    id: string;
    maxRework: number;
    transitions: { from: string; to: string; when: string | null; rework: boolean }[];
  }[];
};

async function profilesReply(harness: Harness): Promise<ProfilesReply> {
  return (await harness.callRpc("orchGetProfiles", null)) as ProfilesReply;
}

test("the profiles RPC agrees with the engine on transitions", async () => {
  makeRoot();
  const harness = await activate();
  const reply = await profilesReply(harness);
  expect(reply.ok).toBe(true);
  const loaded = profiles();
  if (!loaded.ok) throw new Error("profiles");
  expect(reply.chains!.map((chain) => chain.id)).toEqual([...loaded.chains.keys()]);
  for (const view of reply.chains!) {
    const chain = loaded.chains.get(view.id)!;
    expect(view.maxRework).toBe(chain.maxRework);
    expect(view.maxRework).toBe(3);
    for (const edge of view.transitions) {
      const decision = decide(chain, edge.from, edge.to, edge.when ?? null);
      expect(decision.ok, `${view.id} ${edge.from}>${edge.to}`).toBe(true);
      if (decision.ok) expect(decision.rework).toBe(edge.rework);
      if (edge.when !== null) {
        const other = decide(chain, edge.from, edge.to, `not-${edge.when}`);
        expect(other).toMatchObject({ ok: false, reason: "condition_not_met", required: edge.when });
      }
    }
  }
  const implement = reply.chains!.find((chain) => chain.id === "implement")!;
  expect(implement.transitions).toContainEqual({ from: "shipper", to: "watcher", when: "ok", rework: false });
  expect(implement.transitions).toContainEqual({ from: "watcher", to: "worker", when: "fix", rework: true });
  const ids = reply.roles!.map((role) => role.id);
  expect(ids).toEqual([...ids].sort());
  expect(reply.roles!.find((role) => role.id === "worker")!.chains).toContain("implement");
});

test("the profiles RPC and orch_start_run report the same errors for broken files", async () => {
  makeRoot();
  const harness = await activate();
  await launch(harness);
  edit("profiles/Profiles.md", () => "not frontmatter");
  const reply = await profilesReply(harness);
  expect(reply.ok).toBe(false);
  expect(reply.errors!.join("\n")).toContain("profiles/Profiles.md");
  const refused = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "test" });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("profiles are invalid");
  for (const line of reply.errors!) expect(refused.text).toContain(line);
  expect(runCreates(harness)).toHaveLength(0);
  const cli = await harness.runCli(["start", "OR-1"], { threadId: "launcher", projectId: LAUNCHER_PROJECT });
  expect(cli.exitCode).toBe(1);
});

test("a broken role file gives errors and no roles", async () => {
  makeRoot();
  const harness = await activate();
  edit("roles/scout.md", () => "---\nbogus: 1\n---\nbroken");
  const reply = await profilesReply(harness);
  expect(reply.ok).toBe(false);
  expect(reply.errors!.join("\n")).toContain("roles/scout.md");
  expect(reply.roles).toBeUndefined();
  expect(reply.chains).toBeUndefined();
});

test("the profiles RPC shows the errors of the current files while an in-flight run continues", async () => {
  makeRoot();
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const original = await getRun(harness, runId);
  const scoutModel = readFileSync(join(state.root, "profiles/scout.yaml"), "utf8").match(/^model: (\S+)/m)![1];
  const profilesFile = readFileSync(join(state.root, "profiles/Profiles.md"), "utf8");
  edit("profiles/Profiles.md", () => "not frontmatter");
  const broken = await profilesReply(harness);
  expect(broken.ok).toBe(false);
  expect(broken.errors!.length).toBeGreaterThan(0);
  const scoutThread = await spawnRole(harness, runId, "scout");
  expect((await reportRole(harness, scoutThread, "scout")).isError).toBe(false);
  expect((await transition(harness, runId, "planner")).isError).toBe(false);
  expect((await getRun(harness, runId)).profileVersion).toBe(original.profileVersion);
  edit("profiles/Profiles.md", () => profilesFile);
  edit("profiles/scout.yaml", (text) => text.replace(/^model: \S+.*$/m, "model: edited-model"));
  const fixed = await profilesReply(harness);
  expect(fixed.ok).toBe(true);
  expect(fixed.roles!.find((role) => role.id === "scout")!.model).toBe("edited-model");
  const spawn = harness.inspection.sdk.callsTo("threads.spawn")[1]?.[0] as { model: string };
  expect(spawn.model).toBe(scoutModel);
});
