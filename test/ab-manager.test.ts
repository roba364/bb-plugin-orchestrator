import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { createRunStore } from "../engine/store/runs";
import { makeStandRoot, ortEnvironment } from "./support/ab-stand";
import {
  activate,
  getRun,
  envDir,
  host,
  LAUNCHER,
  LAUNCHER_PROJECT,
  seedProject,
  roleCtx,
  taskByKey,
  tool,
  writeArtifact,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Spawn = { providerId: string; model: string; prompt: string; pluginMetadata: { role: string } };

function spawns(harness: Harness): Spawn[] {
  return harness.inspection.sdk.callsTo("threads.spawn").map((call) => call[0] as Spawn);
}

async function startManager(candidate: string) {
  state.root = makeStandRoot();
  roots.push(state.root);
  const harness = await activate();
  await seedProject(harness, "ORT", LAUNCHER_PROJECT);
  ortEnvironment();
  const started = await harness.runCli(["ab", "run", "manager", candidate, "--case", "k1", "--repeat", "1"], LAUNCHER);
  expect(started.exitCode, String(started.stderr)).toBe(0);
  const json = JSON.parse(String(started.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!) as { threadId: string; taskKey: string };
  harness.sdk.stub("threads.events.list", () => []);
  return { harness, ...json, ctx: { threadId: json.threadId, projectId: LAUNCHER_PROJECT } };
}

test("the Manager starts with the candidate settings on a task whose decisions are recorded", async () => {
  const { harness, taskKey } = await startManager("gpt-6.2-sol-medium");
  const manager = spawns(harness).find((entry) => entry.pluginMetadata?.role === "manager")!;
  expect(manager).toMatchObject({ providerId: "codex", model: "gpt-6.2-sol" });
  expect(manager.prompt).toContain("ab-manager (fixed by the user)");
  expect(manager.prompt).toContain("## Decisions (grill)");
  const task = await taskByKey(harness, taskKey);
  expect(task.description).toContain("## Decisions (grill)");
  expect(task.description).toContain("parseDuration");
});

test("the chain is fixed to ab-manager, has no shipper or watcher and the other roles keep the base profile", async () => {
  const { harness, ctx, taskKey } = await startManager("gpt-6.2-sol-medium");
  const wrong = await tool(harness, "orch_start_run", { taskKey, chain: "implement", reason: "x" }, ctx);
  expect(wrong.isError).toBe(true);
  const started = await tool(harness, "orch_start_run", { taskKey, chain: "ab-manager", reason: "stand" }, ctx);
  expect(started.isError, started.text).toBe(false);
  const { runId } = JSON.parse(started.text) as { runId: string };
  const run = await getRun(harness, runId);
  expect(run.chain).toBe("ab-manager");
  expect(JSON.stringify(run.events)).toContain("stand_event");
  const scout = await tool(harness, "orch_spawn_role", { runId, role: "scout" }, ctx);
  expect(scout.isError, scout.text).toBe(false);
  const spawned = spawns(harness).find((entry) => entry.pluginMetadata?.role === "scout")!;
  expect(spawned).toMatchObject({ providerId: "claude-code", model: "claude-sonnet-5-5" });
  const states = (await harness.callRpc("orchGetProfiles", null)) as unknown;
  expect(JSON.stringify(states)).not.toContain("ab-manager");
});

test("a Manager outside the stand cannot start the stand chain", async () => {
  state.root = makeStandRoot();
  roots.push(state.root);
  const harness = await activate();
  await seedProject(harness, "ORT", LAUNCHER_PROJECT);
  expect((await harness.runCli(["start", "OR-9"], LAUNCHER)).exitCode).toBe(1);
});

test("a question or a Needs you card counts as an intervention; a clean run is accepted", async () => {
  const { harness, ctx, taskKey } = await startManager("claude-opus-5-5-medium");
  const started = await tool(harness, "orch_start_run", { taskKey, chain: "ab-manager", reason: "stand" }, ctx);
  const { runId } = JSON.parse(started.text) as { runId: string };
  const store = createRunStore(host!.bb.storage.database());
  const scout = await tool(harness, "orch_spawn_role", { runId, role: "scout" }, ctx);
  const scoutThread = (JSON.parse(scout.text) as { threadId: string }).threadId;
  writeArtifact("scout", "# R\nfindings\n", taskKey);
  const reported = await tool(harness, "orch_report", { verdict: { status: "ok", summary: "found" } }, roleCtx(scoutThread));
  expect(reported.isError, reported.text).toBe(false);
  expect(store.getRun(runId)!.status).toBe("active");
  expect((await harness.runCli(["ab", "collect", runId], LAUNCHER)).exitCode).toBe(1);
  store.finishRun(runId, "done");
  const clean = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(clean.exitCode, String(clean.stderr)).toBe(0);
  expect(JSON.parse(String(clean.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!)).toMatchObject({ accepted: true });
  store.recordEvent(runId, "attention_raised", { kind: "manager_lost", reason: "x", action: "y" });
  const flagged = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(JSON.parse(String(flagged.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!)).toMatchObject({ accepted: false });
});

test("collect refuses when the Manager event log cannot be read to the end", async () => {
  const { harness, ctx, taskKey } = await startManager("claude-opus-5-5-medium");
  const started = await tool(harness, "orch_start_run", { taskKey, chain: "ab-manager", reason: "stand" }, ctx);
  const { runId } = JSON.parse(started.text) as { runId: string };
  createRunStore(host!.bb.storage.database()).finishRun(runId, "done");
  harness.sdk.stub("threads.events.list", () => {
    throw new Error("log unavailable");
  });
  const result = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(result.exitCode).toBe(1);
  expect(String(result.stderr)).toContain("event log");
});

test("the Manager checkout is created from the ab/base branch of the sandbox", async () => {
  const { harness } = await startManager("gpt-6.2-sol-medium");
  const calls = harness.inspection.sdk.callsTo("environments.experimental_create").map((call) => call[0] as { provider?: unknown });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.provider).toEqual({ id: "git-worktree", inputs: { branch: { kind: "named", name: "ab/base" }, folders: [] } });
});

async function finishedManagerRun() {
  const started = await startManager("claude-opus-5-5-medium");
  const run = await tool(started.harness, "orch_start_run", { taskKey: started.taskKey, chain: "ab-manager", reason: "stand" }, started.ctx);
  const { runId } = JSON.parse(run.text) as { runId: string };
  createRunStore(host!.bb.storage.database()).finishRun(runId, "done");
  return { ...started, runId };
}

function lastJson(text: string): Record<string, unknown> {
  return JSON.parse(text.split("\n").filter((line) => line.startsWith("{")).at(-1)!) as Record<string, unknown>;
}

test("a worker that changed the task code does not make the Manager a writer", async () => {
  const { harness, runId } = await finishedManagerRun();
  writeFileSync(join(envDir, "src/duration.js"), "export const changed = 1;\n");
  const collected = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(collected.exitCode, String(collected.stderr)).toBe(0);
  expect(lastJson(String(collected.stdout))).toMatchObject({ accepted: true });
  const record = JSON.parse(readFileSync(String(collected.stdout).split("\n")[0]!, "utf8")) as { writes_violation: boolean };
  expect(record.writes_violation).toBe(false);
});

test("a question is a call of the question tool, not a word in the prompt or a tool description", async () => {
  const { harness, runId } = await finishedManagerRun();
  const textOnly = [
    { seq: 1, type: "turn/started", data: { prompt: "Do not use AskUserQuestion; request_user_input is forbidden" } },
    { seq: 2, type: "item/completed", item: { id: "i1", type: "agentMessage", text: "the tool AskUserQuestion exists" } },
    { seq: 3, type: "item/completed", item: { id: "i2", type: "toolCall", tool: "orch_start_run", arguments: { reason: "AskUserQuestion" } } },
  ];
  harness.sdk.stub("threads.events.list", () => textOnly);
  const clean = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(lastJson(String(clean.stdout))).toMatchObject({ accepted: true });
  const asked = [
    ...textOnly,
    { seq: 4, type: "item/started", item: { id: "i3", type: "toolCall", tool: "AskUserQuestion" } },
    { seq: 5, type: "item/completed", item: { id: "i3", type: "toolCall", tool: "AskUserQuestion" } },
  ];
  harness.sdk.stub("threads.events.list", () => asked);
  const flagged = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(lastJson(String(flagged.stdout))).toMatchObject({ accepted: false });
  expect(String(JSON.parse(readFileSync(String(flagged.stdout).split("\n")[0]!, "utf8")).quality.details)).toContain("1 intervention");
});

test("collecting a run again overwrites its record", async () => {
  const { harness, runId } = await finishedManagerRun();
  const first = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  const second = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(first.exitCode).toBe(0);
  expect(second.exitCode, String(second.stderr)).toBe(0);
  expect(String(second.stdout).split("\n")[0]).toBe(String(first.stdout).split("\n")[0]);
});
