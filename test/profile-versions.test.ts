import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { loadProfilesFromSnapshot } from "../engine/profiles/load";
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
  const refused = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("profiles are invalid");
  expect(refused.text).toContain("profiles/Profiles.md");
  expect(harness.inspection.sdk.callsTo("environments.experimental_create")).toHaveLength(0);
  const cli = await harness.runCli(["start", "OR-1"], { threadId: "launcher", projectId: LAUNCHER_PROJECT });
  expect(cli.exitCode).toBe(1);
  expect(cli.stderr).toContain("profiles are invalid");
});

test("an in-flight run keeps the profile it started with", async () => {
  makeRoot();
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const original = await getRun(harness, runId);
  const scoutModel = readFileSync(join(state.root, "roles/scout.md"), "utf8").match(/^model: (\S+)/m)![1];
  edit("roles/scout.md", (text) => text.replace(/^model: \S+.*$/m, "model: edited-model").replace("You are the scout.", "You are the edited scout."));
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
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-2", chain: "implement" }, other);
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

test("a profile snapshot without long_lived reads as not long lived", () => {
  const loaded = profiles();
  const roles = Object.fromEntries(
    Object.entries(loaded.files.roles).map(([id, text]) => [id, text.replace(/^long_lived: .*\n/m, "")]),
  );
  expect(roles.watcher).not.toContain("long_lived");
  const old = loadProfilesFromSnapshot({ profiles: loaded.files.profiles, roles }, loaded.version);
  if (!old.ok) throw new Error(old.errors.join("\n"));
  expect([...old.roles.values()].map((role) => role.longLived)).toEqual(new Array(old.roles.size).fill(false));
});
