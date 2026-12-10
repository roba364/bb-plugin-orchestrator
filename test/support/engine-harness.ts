import { createFakePluginHost, makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, expect, vi } from "vitest";

import { loadProfiles } from "../../engine/profiles/load";
import plugin from "../../server";
import { disposeFakeGh, fakeGh, installFakeGh, PR_URL } from "./fake-gh";
import { createOrigin, type Origin } from "./origin";

export { PR_URL };
export const gh = new Proxy({} as ReturnType<typeof fakeGh>, {
  get: (_target, key) => (fakeGh() as any)[key],
});

export const LINKED_PROJECT = "proj_linked";
export const LAUNCHER_PROJECT = "proj_launcher";
export const BRANCH = "bb/orch/OR-1";
export const MANAGER_CTX = { threadId: "thr-1", projectId: LAUNCHER_PROJECT };
export const TASK_TITLE = "Why does export hang";
export const TASK_DESCRIPTION = "Export hangs on large boards";

export let host: ReturnType<typeof createFakePluginHost> | undefined;
export let envDir = "";
export let managerDir = "";
export let origin: Origin | undefined;

export type Harness = NonNullable<typeof host>["harness"];

export const ARTIFACTS: Record<string, string> = {
  scout: "research.md",
  planner: "plan.md",
  worker: "work.md",
  reviewer: "review.md",
  shipper: "ship.md",
  watcher: "watch.md",
};

export function profiles() {
  const loaded = loadProfiles(resolve("."));
  if (!loaded.ok) throw new Error(loaded.errors.join("\n"));
  return loaded;
}

export function stubSdk(harness: Harness, firstThread = 1): void {
  const byId = new Map<string, ReturnType<typeof envFor>>();
  const envFor = (name: string) => ({
    id: `env-${name}`,
    path: name.startsWith("orch-manager/") ? managerDir : envDir,
    branchName: `bb/${name}`,
    hostId: "host-1",
    status: "ready",
  });
  let spawned = firstThread - 1;
  harness.sdk.stub("threads.spawn", () => ({ id: `thr-${++spawned}` }));
  harness.sdk.stub("threads.send", () => ({}));
  harness.sdk.stub("threads.list", () => []);
  harness.sdk.stub("threads.experimental_listPluginMetadata", () => ({ threads: [] }));
  harness.sdk.stub("environments.experimental_create", ({ name }: { name: string }) => {
    const created = envFor(name);
    byId.set(created.id, created);
    return created;
  });
  harness.sdk.stub("environments.get", ({ environmentId }: { environmentId: string }) => {
    const known = byId.get(environmentId);
    if (!known) throw new Error(`unknown environment ${environmentId}`);
    return known;
  });
  harness.sdk.stub("environments.delete", () => ({ ok: true }));
  harness.sdk.stub("files.read", ({ path }: { path: string }) => {
    const content = readFileSync(path, "utf8");
    return { content, contentEncoding: "utf8", path, sha256: "x", sizeBytes: content.length };
  });
}

export function stubRunEnvironment(harness: Harness, run: () => unknown): void {
  harness.sdk.stub("environments.get", ({ environmentId }: { environmentId: string }) =>
    environmentId.startsWith("env-orch-manager/")
      ? { id: environmentId, path: managerDir, branchName: `bb/${environmentId.slice(4)}`, hostId: "host-1", status: "ready" }
      : run(),
  );
}

export function runCreates(harness: Harness): { name: string }[] {
  return harness.inspection.sdk
    .callsTo("environments.experimental_create")
    .map((call) => call[0] as { name: string })
    .filter((input) => input.name.startsWith("orch/"));
}

export function adopt(next: NonNullable<typeof host>): void {
  host = next;
}

function gitIn(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
}

export function git(...args: string[]): string {
  return gitIn(envDir, args);
}

export function managerGit(...args: string[]): string {
  return gitIn(managerDir, args);
}

export function planWith(scope: string[]): string {
  return [
    "---",
    "ticket: OR-1",
    "scope:",
    ...scope.map((entry) => `  - ${JSON.stringify(entry)}`),
    "seams:",
    "  - seam 1",
    "acceptance:",
    "  - criterion: works",
    "out_of_scope:",
    "  - nothing",
    "---",
    "",
    "# Plan",
    "",
  ].join("\n");
}

function initRepo(dir: string, run: (...args: string[]) => string): void {
  run("init", "-q", "-b", "main");
  run("config", "user.name", "Test");
  run("config", "user.email", "test@example.com");
  run("config", "commit.gpgsign", "false");
  for (const [file, content] of [
    ["src/index.ts", "export const a = 1;\n"],
    ["src/util.ts", "export const b = 2;\n"],
    ["lib/other.ts", "export const c = 3;\n"],
    ["docs/notes.md", "# Notes\n"],
  ] as const) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), content);
  }
  run("add", "-A");
  run("commit", "-q", "-m", "initial");
}

export async function activate(options: { agentSkillIds?: readonly string[] } = {}): Promise<Harness> {
  envDir = mkdtempSync(join(tmpdir(), "orch-env-"));
  disposeFakeGh();
  installFakeGh();
  managerDir = mkdtempSync(join(tmpdir(), "orch-manager-"));
  initRepo(envDir, git);
  initRepo(managerDir, managerGit);
  origin?.dispose();
  origin = createOrigin(envDir);
  host = createFakePluginHost({
    pluginId: "orchestrator",
    agentSkillIds: options.agentSkillIds ?? ["orchestrator", "orchestrator-retro"],
    settings: { directWorktree: false },
  });
  await plugin(host.bb);
  const harness = host.harness;
  stubSdk(harness);
  return harness;
}

export function useEngineHarness(): void {
  beforeEach(() => {
    host = undefined;
  });

  afterEach(async () => {
    vi.useRealTimers();
    await host?.harness.lifecycle.dispose();
    host = undefined;
    disposeFakeGh();
    origin?.dispose();
    origin = undefined;
    if (envDir) rmSync(envDir, { recursive: true, force: true });
    if (managerDir) rmSync(managerDir, { recursive: true, force: true });
  });
}

export async function seedTask(harness: Harness, link: string | null = LINKED_PROJECT) {
  for (const argv of [
    [
      "task", "project", "create", "--name", "Orchestrator", "--prefix", "OR",
      ...(link ? ["--link-bb-project", link] : []),
    ],
    ["task", "create", "--project", "OR", "--title", TASK_TITLE, "--description", TASK_DESCRIPTION],
  ]) {
    expect(await harness.runCli(argv)).toMatchObject({ exitCode: 0 });
  }
}

export async function seedProject(harness: Harness, prefix: string, link: string | null) {
  const created = await harness.runCli([
    "task", "project", "create", "--name", `Project ${prefix}`, "--prefix", prefix,
    ...(link ? ["--link-bb-project", link] : []),
  ]);
  expect(created).toMatchObject({ exitCode: 0 });
}

export const LAUNCHER = { threadId: "launcher", projectId: LAUNCHER_PROJECT };

export async function launch(harness: Harness, argv: string[] = ["start", "OR-1"]) {
  await seedTask(harness);
  const result = await harness.runCli(argv, { threadId: "launcher", projectId: LAUNCHER_PROJECT });
  expect(result.exitCode).toBe(0);
  return result;
}

export async function tool(harness: Harness, name: string, input: unknown, ctx = MANAGER_CTX) {
  const result = await harness.callAgentTool(name, input, ctx);
  if (typeof result === "string") return { text: result, isError: false };
  return {
    text: result.content.map((part) => (part.type === "text" ? part.text : "")).join(""),
    isError: result.isError === true,
  };
}

export async function startRun(harness: Harness, chain = "research") {
  await launch(harness);
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain, reason: "test" });
  expect(started.isError).toBe(false);
  return JSON.parse(started.text) as { runId: string };
}

export async function getRun(harness: Harness, runId: string) {
  return (await harness.callRpc("orchGetRun", { runId })) as any;
}

export async function task(harness: Harness) {
  const { task } = (await harness.callRpc("getTaskByKey", { taskKey: "OR-1" })) as any;
  return task as { id: string; status: string };
}

export async function allComments(harness: Harness, taskKey = "OR-1"): Promise<string[]> {
  const { task: found } = (await harness.callRpc("getTaskByKey", { taskKey })) as any;
  const result = (await harness.callRpc("listComments", { taskId: found.id })) as any;
  return result.comments.map((comment: { body: string }) => comment.body);
}

export async function comments(harness: Harness): Promise<string[]> {
  return (await allComments(harness)).filter((body) => !body.startsWith("**manager · triage"));
}

export function writeArtifact(
  role = "scout",
  content = role === "planner" ? planWith(["src/**"]) : "# Findings\n\nThe export loops on cyclic boards.\n",
  taskKey = "OR-1",
) {
  const file = join(envDir, "docs/orch", taskKey, ARTIFACTS[role]!);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

export const roleCtx = (threadId: string) => ({ threadId, projectId: LAUNCHER_PROJECT });

export async function spawnRole(harness: Harness, runId: string, role: string): Promise<string> {
  const spawned = await tool(harness, "orch_spawn_role", { runId, role });
  expect(spawned.isError).toBe(false);
  return JSON.parse(spawned.text).threadId as string;
}

export const GREEN_GATE = "true";

export type GateAnswer = {
  state: "running" | "green" | "red" | "lost";
  gateId: string;
  head: string;
  exitCode: number | null;
  tail: string;
  reused?: boolean;
};

export async function gateTool(harness: Harness, threadId: string, command?: string) {
  const result = await tool(harness, "orch_gate", command === undefined ? {} : { command }, roleCtx(threadId)).catch(
    (error: Error) => ({ text: error.message, isError: true }),
  );
  return { ...result, gate: result.isError ? null : (JSON.parse(result.text) as GateAnswer) };
}

export async function ship(
  harness: Harness,
  threadId: string,
  options: { command?: string; push?: boolean } = {},
): Promise<{ gate: GateAnswer | null; head: string }> {
  let answered = await gateTool(harness, threadId, options.command ?? GREEN_GATE);
  for (let attempt = 0; answered.gate?.state === "running" && attempt < 200; attempt += 1) {
    await tick();
    answered = await gateTool(harness, threadId);
  }
  if (options.push !== false && (answered.gate === null || answered.gate.state === "green" || options.push === true)) {
    git("push", "-q", "origin", "HEAD");
  }
  return { gate: answered.gate, head: git("rev-parse", "HEAD").trim() };
}

export async function reportRole(
  harness: Harness,
  threadId: string,
  role: string,
  verdict: Record<string, unknown> = {
    status: "ok",
    summary: `${role} done`,
    ...(role === "shipper" ? { pr_url: PR_URL } : {}),
  },
  taskKey = "OR-1",
  options: { prepared?: boolean } = {},
) {
  if (role === "shipper" && verdict.status === "ok" && options.prepared !== false) await ship(harness, threadId);
  writeArtifact(role, undefined, taskKey);
  return tool(harness, "orch_report", { verdict }, roleCtx(threadId));
}

export async function transition(harness: Harness, runId: string, to: string, reason?: string) {
  return tool(harness, "orch_transition", { runId, to, ...(reason ? { reason } : {}) });
}

export async function driveTo(harness: Harness, runId: string, role: string, taskKey = "OR-1") {
  const run = await getRun(harness, runId);
  const states: string[] = profiles().chains.get(run.chain)!.states;
  let index = states.indexOf(run.state);
  while (states[index] !== role) {
    const current = states[index]!;
    const threadId = await spawnRole(harness, runId, current);
    expect((await reportRole(harness, threadId, current, undefined, taskKey)).isError).toBe(false);
    index += 1;
    expect((await transition(harness, runId, states[index]!)).isError).toBe(false);
  }
}

export async function driveToWorker(harness: Harness, runId: string, plan = planWith(["src/**"])) {
  const run = await getRun(harness, runId);
  const states: string[] = profiles().chains.get(run.chain)!.states;
  let index = states.indexOf(run.state);
  while (states[index] !== "worker") {
    const current = states[index]!;
    const threadId = await spawnRole(harness, runId, current);
    const written = current === "planner" ? plan : undefined;
    if (current === "shipper") await ship(harness, threadId);
    writeArtifact(current, written);
    const result = await tool(
      harness,
      "orch_report",
      { verdict: { status: "ok", summary: `${current} done`, ...(current === "shipper" ? { pr_url: PR_URL } : {}) } },
      roleCtx(threadId),
    );
    expect(result.isError).toBe(false);
    index += 1;
    expect((await transition(harness, runId, states[index]!)).isError).toBe(false);
  }
}

export async function settle(
  harness: Harness,
  threadId: string,
  kind: "idle" | "failed",
  error = "boom",
  options: { parentThreadId?: string } = {},
) {
  const thread = makeThreadResponse({ id: threadId, ...(options.parentThreadId ? { parentThreadId: options.parentThreadId } : {}) });
  return kind === "idle"
    ? harness.emitThreadEvent("thread.idle", { thread, lastAssistantText: null })
    : harness.emitThreadEvent("thread.failed", { thread, error });
}

export async function pass(harness: Harness): Promise<void> {
  const { controller, done } = harness.runService("orch-pr-watch");
  controller.abort();
  await done;
}

export function tick(): Promise<void> {
  return new Promise((resolveTick) => setTimeout(resolveTick, 0));
}

export const GOOD_VERDICT = { verdict: { status: "ok", summary: "Export loops on cycles" } };

export async function agentConfig(harness: Harness, pluginMetadata: Record<string, string>, threadId = "t") {
  const base = {
    thread: { id: threadId, title: null, parentThreadId: null, sourceThreadId: null },
    project: { id: LAUNCHER_PROJECT, kind: "standard", name: "P", gitRemoteUrl: null },
    environment: null,
    host: null,
    provider: { id: "claude-code", model: "m", capabilities: { supportsNativeUserQuestion: false } },
    origin: { kind: null, pluginId: null },
  } as any;
  const resolved = await harness.resolveAgentConfiguration({ ...base, pluginMetadata });
  return { tools: resolved.tools.map((entry) => entry.name).sort(), skills: resolved.skills };
}

export async function toolNames(harness: Harness, pluginMetadata: Record<string, string>) {
  return (await agentConfig(harness, pluginMetadata)).tools;
}

export async function taskByKey(harness: Harness, taskKey: string) {
  const { task: found } = (await harness.callRpc("getTaskByKey", { taskKey })) as any;
  return found as { id: string; key: string; title: string; description: string | null; status: string; parentTaskId: string | null };
}

export async function setStatus(harness: Harness, taskKey: string, status: string) {
  const found = await taskByKey(harness, taskKey);
  const result = (await harness.callRpc("updateTask", { taskId: found.id, status })) as any;
  expect(result.ok).toBe(true);
}

async function createTaskRpc(harness: Harness, projectId: string, title: string, parentTaskId: string | null) {
  const created = (await harness.callRpc("createTask", { projectId, title, description: `${title} body`, parentTaskId })) as any;
  expect(created.ok).toBe(true);
  return created.task as { id: string; key: string };
}

export async function createTaskText(
  harness: Harness,
  input: { title: string; description: string; parentTaskId?: string | null; prefix?: string },
) {
  const prefix = input.prefix ?? "OR";
  const listed = () => harness.callRpc("listProjects", {}) as Promise<{ projects: { id: string; prefix: string }[] }>;
  if (!(await listed()).projects.some((project) => project.prefix === prefix)) await seedProject(harness, prefix, LINKED_PROJECT);
  const project = (await listed()).projects.find((entry) => entry.prefix === prefix)!;
  const created = (await harness.callRpc("createTask", {
    projectId: project.id,
    title: input.title,
    description: input.description,
    parentTaskId: input.parentTaskId ?? null,
  })) as any;
  expect(created.ok).toBe(true);
  return created.task as { id: string; key: string };
}

export function managerPrompts(harness: Harness): string[] {
  return harness.inspection.sdk
    .callsTo("threads.spawn")
    .map((call) => call[0] as { prompt: string; pluginMetadata?: { role?: string } })
    .filter((request) => request.pluginMetadata?.role === "manager")
    .map((request) => request.prompt);
}

export async function seedEpic(
  harness: Harness,
  options: { children: number; closed?: Record<string, string>; link?: string | null; prefix?: string } = { children: 2 },
) {
  const prefix = options.prefix ?? "OR";
  const existing = ((await harness.callRpc("listProjects", {})) as any).projects as { id: string; prefix: string }[];
  if (!existing.some((project) => project.prefix === prefix)) {
    await seedProject(harness, prefix, options.link === undefined ? LINKED_PROJECT : options.link);
  }
  const project = (((await harness.callRpc("listProjects", {})) as any).projects as { id: string; prefix: string }[]).find(
    (entry) => entry.prefix === prefix,
  )!;
  const epic = await createTaskRpc(harness, project.id, `${prefix} epic`, null);
  const children: string[] = [];
  for (let index = 0; index < options.children; index += 1) {
    const child = await createTaskRpc(harness, project.id, `${prefix} sub-task ${index + 1}`, epic.id);
    children.push(child.key);
  }
  for (const [key, status] of Object.entries(options.closed ?? {})) await setStatus(harness, key, status);
  return { epic: epic.key, children };
}

export async function finishResearch(harness: Harness, runId: string, taskKey: string, ctx = MANAGER_CTX) {
  const spawned = await tool(harness, "orch_spawn_role", { runId, role: "scout" }, ctx);
  expect(spawned.isError).toBe(false);
  const threadId = JSON.parse(spawned.text).threadId as string;
  const reported = await reportRole(harness, threadId, "scout", undefined, taskKey);
  expect(reported.isError).toBe(false);
  return tool(harness, "orch_finish", { runId, status: "done" }, ctx);
}
