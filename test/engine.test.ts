import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { loadProfiles } from "../engine/profiles/load";
import plugin from "../server";

const LINKED_PROJECT = "proj_linked";
const LAUNCHER_PROJECT = "proj_launcher";
const BRANCH = "bb/orch-or-1-env-1";
const MANAGER_CTX = { threadId: "thr-1", projectId: LAUNCHER_PROJECT };
const TASK_TITLE = "Why does export hang";
const TASK_DESCRIPTION = "Export hangs on large boards";

let host: ReturnType<typeof createFakePluginHost> | undefined;
let envDir = "";

type Harness = NonNullable<typeof host>["harness"];

function profiles() {
  const loaded = loadProfiles(resolve("."));
  if (!loaded.ok) throw new Error(loaded.errors.join("\n"));
  return loaded;
}

async function activate(): Promise<Harness> {
  envDir = mkdtempSync(join(tmpdir(), "orch-env-"));
  host = createFakePluginHost({
    pluginId: "orchestrator",
    agentSkillIds: ["orchestrator"],
    settings: { directWorktree: false },
  });
  await plugin(host.bb);
  const harness = host.harness;
  const environment = { id: "env-1", path: envDir, branchName: BRANCH, hostId: "host-1", status: "ready" };
  let spawned = 0;
  harness.sdk.stub("threads.spawn", () => ({ id: `thr-${++spawned}` }));
  harness.sdk.stub("threads.send", () => ({}));
  harness.sdk.stub("environments.experimental_create", () => environment);
  harness.sdk.stub("environments.get", () => environment);
  harness.sdk.stub("environments.delete", () => ({ ok: true }));
  harness.sdk.stub("files.read", ({ path }: { path: string }) => {
    const content = readFileSync(path, "utf8");
    return { content, contentEncoding: "utf8", path, sha256: "x", sizeBytes: content.length };
  });
  return harness;
}

beforeEach(() => {
  host = undefined;
});

afterEach(async () => {
  vi.useRealTimers();
  await host?.harness.lifecycle.dispose();
  host = undefined;
  if (envDir) rmSync(envDir, { recursive: true, force: true });
});

async function seedTask(harness: Harness, link: string | null = LINKED_PROJECT) {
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

async function launch(harness: Harness) {
  await seedTask(harness);
  const result = await harness.runCli(["start", "OR-1"], { threadId: "launcher", projectId: LAUNCHER_PROJECT });
  expect(result.exitCode).toBe(0);
  return result;
}

async function tool(harness: Harness, name: string, input: unknown, ctx = MANAGER_CTX) {
  const result = await harness.callAgentTool(name, input, ctx);
  if (typeof result === "string") return { text: result, isError: false };
  return {
    text: result.content.map((part) => (part.type === "text" ? part.text : "")).join(""),
    isError: result.isError === true,
  };
}

async function startRun(harness: Harness) {
  await launch(harness);
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" });
  expect(started.isError).toBe(false);
  return JSON.parse(started.text) as { runId: string };
}

async function spawnScout(harness: Harness) {
  const { runId } = await startRun(harness);
  const spawned = await tool(harness, "orch_spawn_role", { runId, role: "scout" });
  expect(spawned.isError).toBe(false);
  const run = await getRun(harness, runId);
  return { runId, scoutThread: run.steps[0].threadId as string };
}

async function getRun(harness: Harness, runId: string) {
  return (await harness.callRpc("orchGetRun", { runId })) as any;
}

async function task(harness: Harness) {
  const { task } = (await harness.callRpc("getTaskByKey", { taskKey: "OR-1" })) as any;
  return task as { id: string; status: string };
}

async function comments(harness: Harness): Promise<string[]> {
  const { id } = await task(harness);
  const result = (await harness.callRpc("listComments", { taskId: id })) as any;
  return result.comments.map((comment: { body: string }) => comment.body);
}

function writeArtifact(content = "# Findings\n\nThe export loops on cyclic boards.\n") {
  const file = join(envDir, "docs/orch/OR-1/research.md");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
}

const GOOD_VERDICT = { verdict: { status: "ok", summary: "Export loops on cycles" } };

test("tool exposure follows the thread role", async () => {
  const harness = await activate();
  const base = {
    thread: { id: "t", title: null, parentThreadId: null, sourceThreadId: null },
    project: { id: LAUNCHER_PROJECT, kind: "standard", name: "P", gitRemoteUrl: null },
    environment: null,
    host: null,
    provider: { id: "claude-code", model: "m", capabilities: { supportsNativeUserQuestion: false } },
    origin: { kind: null, pluginId: null },
  } as any;
  const names = async (pluginMetadata: Record<string, string>) =>
    (await harness.resolveAgentConfiguration({ ...base, pluginMetadata })).tools.map((entry) => entry.name).sort();
  expect(await names({ role: "manager" })).toEqual(["orch_finish", "orch_spawn_role", "orch_start_run"]);
  expect(await names({ role: "scout" })).toEqual(["orch_report"]);
  const plain = await harness.resolveAgentConfiguration({ ...base, pluginMetadata: {} });
  expect(plain.tools).toEqual([]);
  expect(plain.skills).toEqual(["orchestrator"]);
});

test("start launches a Manager with the manager role settings", async () => {
  const harness = await activate();
  const result = await launch(harness);
  const manager = profiles().roles.get("manager")!;
  const calls = harness.inspection.sdk.callsTo("threads.spawn");
  expect(calls).toHaveLength(1);
  expect(calls[0]?.[0]).toMatchObject({
    projectId: LINKED_PROJECT,
    parentThreadId: "launcher",
    providerId: manager.providerId,
    model: manager.model,
    reasoningLevel: manager.reasoningLevel,
    pluginMetadata: { role: "manager", taskKey: "OR-1" },
    prompt: expect.stringContaining("OR-1"),
  });
  expect(result.stdout).toContain("thr-1");
});

test("start refuses an unknown task and a non-key argument", async () => {
  const harness = await activate();
  await seedTask(harness);
  for (const argument of ["OR-99", "fix the export bug"]) {
    const result = await harness.runCli(["start", argument], { threadId: "launcher", projectId: LAUNCHER_PROJECT });
    expect(result.exitCode).not.toBe(0);
  }
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(0);
});

test("start refuses a task whose tracker project has no linked bb project", async () => {
  const harness = await activate();
  await seedTask(harness, null);
  const result = await harness.runCli(["start", "OR-1"], { threadId: "launcher", projectId: LAUNCHER_PROJECT });
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("linked");
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(0);
});

test("start_run refuses when the tracker project link is gone", async () => {
  const harness = await activate();
  await launch(harness);
  const { projects } = (await harness.callRpc("listProjects", {})) as any;
  await harness.callRpc("updateProject", { projectId: projects[0].id, linkedBbProjectId: null });
  const refused = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("linked");
  expect(harness.inspection.sdk.callsTo("environments.experimental_create")).toHaveLength(0);
});

test("start_run waits for the worktree to be ready and stores its real path and branch", async () => {
  const harness = await activate();
  const pending = { id: "env-1", path: null, branchName: null, hostId: "host-1", status: "provisioning" };
  const ready = { ...pending, path: envDir, branchName: BRANCH, status: "ready" };
  harness.sdk.stub("environments.experimental_create", () => pending);
  let polls = 0;
  harness.sdk.stub("environments.get", () => (++polls < 2 ? pending : ready));
  await launch(harness);
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" });
  expect(started.isError).toBe(false);
  const parsed = JSON.parse(started.text);
  expect(parsed.worktree).toMatchObject({ environmentId: "env-1", path: envDir, branchName: BRANCH });
  expect(await getRun(harness, parsed.runId)).toMatchObject({ worktreePath: envDir, worktreeBranch: BRANCH });
});

test("start_run fails and leaves no run when the worktree errors", async () => {
  const harness = await activate();
  const broken = { id: "env-1", path: null, branchName: null, hostId: "host-1", status: "error" };
  harness.sdk.stub("environments.experimental_create", () => broken);
  harness.sdk.stub("environments.get", () => broken);
  await launch(harness);
  const failed = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" });
  expect(failed.isError).toBe(true);
  expect(harness.inspection.sdk.callsTo("environments.delete")).toMatchObject([[{ environmentId: "env-1" }]]);
  const environment = { id: "env-1", path: envDir, branchName: BRANCH, hostId: "host-1", status: "ready" };
  harness.sdk.stub("environments.experimental_create", () => environment);
  harness.sdk.stub("environments.get", () => environment);
  expect((await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" })).isError).toBe(false);
});

test("start_run reports a worktree cleanup failure instead of swallowing it", async () => {
  const harness = await activate();
  const broken = { id: "env-1", path: null, branchName: null, hostId: "host-1", status: "error" };
  harness.sdk.stub("environments.experimental_create", () => broken);
  harness.sdk.stub("environments.get", () => broken);
  harness.sdk.stub("environments.delete", () => {
    throw new Error("delete refused");
  });
  await launch(harness);
  const failed = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" });
  expect(failed.isError).toBe(true);
  expect(failed.text).toContain("delete refused");
  expect(failed.text).toContain("env-1");
});

test("start_run fails and cleans up when the worktree is destroyed", async () => {
  const harness = await activate();
  const gone = { id: "env-1", path: null, branchName: null, hostId: "host-1", status: "destroyed" };
  harness.sdk.stub("environments.experimental_create", () => gone);
  harness.sdk.stub("environments.get", () => gone);
  await launch(harness);
  const failed = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" });
  expect(failed.isError).toBe(true);
  expect(harness.inspection.sdk.callsTo("environments.delete")).toHaveLength(1);
});

test("start_run gives up and cleans up when the worktree never becomes ready", async () => {
  const harness = await activate();
  const pending = { id: "env-1", path: null, branchName: null, hostId: "host-1", status: "provisioning" };
  harness.sdk.stub("environments.experimental_create", () => pending);
  harness.sdk.stub("environments.get", () => pending);
  await launch(harness);
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const outcome = tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" });
  await vi.advanceTimersByTimeAsync(60_000);
  const failed = await outcome;
  expect(failed.isError).toBe(true);
  expect(failed.text).toContain("not ready");
  expect(harness.inspection.sdk.callsTo("environments.delete")).toHaveLength(1);
});

test("spawn_role refuses an environment that is not ready", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  harness.sdk.stub("environments.get", () => ({ id: "env-1", path: null, branchName: null, hostId: "host-1", status: "error" }));
  const refused = await tool(harness, "orch_spawn_role", { runId, role: "scout" });
  expect(refused.isError).toBe(true);
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(1);
  expect((await getRun(harness, runId)).steps).toEqual([]);
});

test("start_run creates the worktree and the run", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  expect(harness.inspection.sdk.callsTo("environments.experimental_create")[0]?.[0]).toMatchObject({
    projectId: LINKED_PROJECT,
    name: "orch/OR-1",
    hold: "user",
    wait: true,
  });
  expect(await getRun(harness, runId)).toMatchObject({
    taskKey: "OR-1",
    chain: "research",
    state: "scout",
    status: "active",
    managerThreadId: "thr-1",
    worktreeEnvironmentId: "env-1",
    worktreePath: envDir,
    worktreeBranch: BRANCH,
  });
});

test("run keeps the profile version it started with", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  const head = execFileSync("git", ["rev-parse", "HEAD"]).toString().trim();
  expect((await getRun(harness, runId)).profileVersion).toBe(head);
});

test("start_run refuses an unknown chain, an unknown task, a foreign thread and a second active run for the task", async () => {
  const harness = await activate();
  await launch(harness);
  expect((await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "nope" })).isError).toBe(true);
  expect((await tool(harness, "orch_start_run", { taskKey: "OR-77", chain: "research" })).isError).toBe(true);
  expect(
    (await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" }, { threadId: "stranger", projectId: LAUNCHER_PROJECT })).isError,
  ).toBe(true);
  expect(harness.inspection.sdk.callsTo("environments.experimental_create")).toHaveLength(0);
  expect((await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" })).isError).toBe(false);
  expect((await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research" })).isError).toBe(true);
  expect(harness.inspection.sdk.callsTo("environments.experimental_create")).toHaveLength(1);
});

test("spawn_role starts scout with role settings under the Manager in the task worktree", async () => {
  const harness = await activate();
  const { runId, scoutThread } = await spawnScout(harness);
  const scout = profiles().roles.get("scout")!;
  const calls = harness.inspection.sdk.callsTo("threads.spawn");
  expect(calls).toHaveLength(2);
  expect(calls[1]?.[0]).toMatchObject({
    projectId: LINKED_PROJECT,
    parentThreadId: "thr-1",
    providerId: scout.providerId,
    model: scout.model,
    reasoningLevel: scout.reasoningLevel,
    environment: { type: "reuse", environmentId: "env-1" },
    parentNotifications: "off",
    pluginMetadata: { role: "scout", runId },
  });
  const run = await getRun(harness, runId);
  expect(run.steps).toMatchObject([{ role: "scout", status: "running", threadId: scoutThread, attempt: 1 }]);
});

test("spawn_role refuses a role outside the run state and a thread that is not the run's Manager", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  expect((await tool(harness, "orch_spawn_role", { runId, role: "manager" })).isError).toBe(true);
  expect((await tool(harness, "orch_spawn_role", { runId, role: "reviewer" })).isError).toBe(true);
  expect(
    (await tool(harness, "orch_spawn_role", { runId, role: "scout" }, { threadId: "stranger", projectId: LAUNCHER_PROJECT })).isError,
  ).toBe(true);
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(1);
});

test("brief carries the task, the worktree, the artifact path and the report instruction", async () => {
  const harness = await activate();
  await spawnScout(harness);
  const prompt = (harness.inspection.sdk.callsTo("threads.spawn")[1]?.[0] as { prompt: string }).prompt;
  expect(prompt).toContain(profiles().roles.get("scout")!.body);
  expect(prompt).toContain(TASK_TITLE);
  expect(prompt).toContain(TASK_DESCRIPTION);
  expect(prompt).toContain(envDir);
  expect(prompt).toContain(BRANCH);
  expect(prompt).toContain("docs/orch/OR-1/research.md");
  expect(prompt).toContain("orch_report");
  expect(prompt).toContain("not_reproducible");
});

test("report posts the summary on the task and messages the Manager", async () => {
  const harness = await activate();
  const { runId, scoutThread } = await spawnScout(harness);
  writeArtifact();
  const reported = await tool(harness, "orch_report", GOOD_VERDICT, { threadId: scoutThread, projectId: LAUNCHER_PROJECT });
  expect(reported.isError).toBe(false);
  expect((await comments(harness)).join("\n")).toContain("Export loops on cycles");
  const sends = harness.inspection.sdk.callsTo("threads.send");
  expect(sends).toHaveLength(1);
  expect(sends[0]?.[0]).toMatchObject({ threadId: "thr-1" });
  const text = JSON.stringify(sends[0]?.[0]);
  expect(text).toContain("ok");
  expect(text).toContain("Export loops on cycles");
  const run = await getRun(harness, runId);
  expect(run.steps[0]).toMatchObject({
    status: "reported",
    artifactPath: "docs/orch/OR-1/research.md",
    verdict: { status: "ok", summary: "Export loops on cycles" },
  });
});

test("report with an invalid verdict is refused and leaves no trace", async () => {
  const harness = await activate();
  const { runId, scoutThread } = await spawnScout(harness);
  writeArtifact();
  const ctx = { threadId: scoutThread, projectId: LAUNCHER_PROJECT };
  const bad = await tool(harness, "orch_report", { verdict: { status: "bogus", summary: "x" } }, ctx);
  expect(bad.isError).toBe(true);
  expect(await comments(harness)).toEqual([]);
  expect(harness.inspection.sdk.callsTo("threads.send")).toHaveLength(0);
  expect((await getRun(harness, runId)).steps[0].status).toBe("running");
});

test("report without the artifact file is refused", async () => {
  const harness = await activate();
  const { runId, scoutThread } = await spawnScout(harness);
  const refused = await tool(harness, "orch_report", GOOD_VERDICT, { threadId: scoutThread, projectId: LAUNCHER_PROJECT });
  expect(refused.isError).toBe(true);
  expect(await comments(harness)).toEqual([]);
  expect(harness.inspection.sdk.callsTo("threads.send")).toHaveLength(0);
  expect((await getRun(harness, runId)).steps[0].status).toBe("running");
});

test("finish moves the task to in_review", async () => {
  const harness = await activate();
  const { runId, scoutThread } = await spawnScout(harness);
  writeArtifact();
  await tool(harness, "orch_report", GOOD_VERDICT, { threadId: scoutThread, projectId: LAUNCHER_PROJECT });
  const finished = await tool(harness, "orch_finish", { runId, status: "done" });
  expect(finished.isError).toBe(false);
  expect((await task(harness)).status).toBe("in_review");
  expect(await getRun(harness, runId)).toMatchObject({ status: "done" });
});

test("finish is refused while a step is running", async () => {
  const harness = await activate();
  const { runId } = await spawnScout(harness);
  expect((await tool(harness, "orch_finish", { runId, status: "done" })).isError).toBe(true);
  expect((await task(harness)).status).not.toBe("in_review");
});

test("research run end to end", async () => {
  const harness = await activate();
  const { runId, scoutThread } = await spawnScout(harness);
  writeArtifact();
  await tool(harness, "orch_report", GOOD_VERDICT, { threadId: scoutThread, projectId: LAUNCHER_PROJECT });
  await tool(harness, "orch_finish", { runId, status: "done" });
  expect((await comments(harness)).join("\n")).toContain("Export loops on cycles");
  expect((await task(harness)).status).toBe("in_review");
  const run = await getRun(harness, runId);
  expect(run.events.map((event: { kind: string }) => event.kind)).toEqual(
    expect.arrayContaining(["run_started", "step_started", "step_reported", "run_finished"]),
  );
  const order = ["run_started", "step_started", "step_reported", "run_finished"].map((kind) =>
    run.events.findIndex((event: { kind: string }) => event.kind === kind),
  );
  expect(order).toEqual([...order].sort((a, b) => a - b));
});
