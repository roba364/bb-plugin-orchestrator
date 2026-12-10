import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import {
  activate,
  gh,
  LAUNCHER,
  LAUNCHER_PROJECT,
  seedProject,
  toolNames,
  tool,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { CARD, insertRun } from "./support/retro-thread";

useEngineHarness();

const RETRO_TOOLS = ["orch_metrics", "orch_retro_file", "orch_retro_verify", "orch_run_case"];

function spawned(harness: Harness) {
  return harness.inspection.sdk.callsTo("threads.spawn").map((call) => call[0] as any);
}

async function skillsOf(harness: Harness, pluginMetadata: Record<string, string>) {
  const base = {
    thread: { id: "t", title: null, parentThreadId: null, sourceThreadId: null },
    project: { id: LAUNCHER_PROJECT, kind: "standard", name: "P", gitRemoteUrl: null },
    environment: null,
    host: null,
    provider: { id: "claude-code", model: "m", capabilities: { supportsNativeUserQuestion: false } },
    origin: { kind: null, pluginId: null },
  } as any;
  return (await harness.resolveAgentConfiguration({ ...base, pluginMetadata })) as any;
}

test("bb orchestrator retro spawns a retro thread with the role model, the arguments and its own tools", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  const runId = insertRun("OR-9");
  const result = await harness.runCli(["retro", "--runs", runId, "why", "did", "the", "worker", "loop"], LAUNCHER);
  expect(result.exitCode, result.stderr).toBe(0);
  const call = spawned(harness)[0];
  expect(result.stdout).toContain(`@thread:thr-1`);
  expect(call).toMatchObject({
    projectId: LAUNCHER_PROJECT,
    providerId: "claude-code",
    model: "claude-sonnet-5-5",
    reasoningLevel: "medium",
    environment: { type: "project-default" },
    pluginMetadata: { role: "retro" },
  });
  expect(call.prompt).toContain("never merge");
  expect(call.prompt).toContain(`Runs: ${runId}`);
  expect(call.prompt).toContain("why did the worker loop");
  const asked = await tool(harness, "orch_metrics", {}, { threadId: "thr-1", projectId: LAUNCHER_PROJECT });
  expect(asked.isError, asked.text).toBe(false);
});

test("the period and the task scopes reach the prompt, and malformed scopes are refused", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  expect((await harness.runCli(["retro", "--period", "14"], LAUNCHER)).exitCode).toBe(0);
  expect(spawned(harness)[0].prompt).toContain("Period: last 14 days");
  expect((await harness.runCli(["retro", "--task", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  expect(spawned(harness)[1].prompt).toContain("Task: OR-1");
  expect((await harness.runCli(["retro"], LAUNCHER)).exitCode).toBe(0);
  expect(spawned(harness)[2].prompt).toContain("Period: last 30 days");
  const before = spawned(harness).length;
  for (const argv of [["retro", "--period", "0"], ["retro", "--period", "x"], ["retro", "--task", "nope"], ["retro", "--runs", "missing-run"], ["retro", "--period", "7", "--task", "OR-1"]]) {
    const refused = await harness.runCli(argv, LAUNCHER);
    expect(refused.exitCode, argv.join(" ")).toBe(1);
  }
  expect(spawned(harness)).toHaveLength(before);
});

test("only a retro thread gets the four retro tools; the plain thread gets none and two skills", async () => {
  const harness = await activate();
  expect(await toolNames(harness, { role: "retro" })).toEqual(RETRO_TOOLS);
  expect(await toolNames(harness, {})).toEqual([]);
  expect(await toolNames(harness, { role: "manager" })).not.toEqual(expect.arrayContaining(["orch_metrics"]));
  for (const role of ["worker", "reviewer", "scout", "planner", "shipper", "watcher"]) {
    const names = await toolNames(harness, { role, runId: "none" });
    expect(names.filter((name) => RETRO_TOOLS.includes(name)), role).toEqual([]);
  }
  expect((await skillsOf(harness, { role: "retro" })).skills ?? []).toEqual([]);
  expect((await skillsOf(harness, {})).skills).toEqual(["orchestrator", "orchestrator-retro"]);
});

test("the skill and the role forbid merging and name the tools", () => {
  const skill = readFileSync("skills/orchestrator-retro/SKILL.md", "utf8");
  const role = readFileSync("roles/retro.md", "utf8");
  for (const text of [skill, role]) {
    expect(text).toContain("never merge");
  }
  expect(skill).toContain("bb orchestrator retro");
  expect(skill).toContain("/orchestrator ORCH-RETRO");
  for (const name of RETRO_TOOLS) expect(role).toContain(name);
  expect(role).toMatch(/never (edit|write)[^.]*code/i);
  expect(role).toContain("pendingChecks");
  expect(role).toContain("bb thread log");
});

test("a whole retro scenario never writes to a pull request", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  const runId = insertRun("OR-9");
  await harness.runCli(["retro", "--runs", runId], LAUNCHER);
  const ctx = { threadId: "thr-1", projectId: LAUNCHER_PROJECT };
  await tool(harness, "orch_metrics", {}, ctx);
  await tool(harness, "orch_run_case", { runId }, ctx);
  const filed = await tool(harness, "orch_retro_file", { ...CARD, runId }, ctx);
  expect(filed.isError, filed.text).toBe(false);
  await tool(harness, "orch_retro_verify", { cardKey: JSON.parse(filed.text).cardKey, outcome: "insufficient_data", runIds: [], decision: "iterate", evidence: "no data" }, ctx);
  expect(gh.calls().filter((args) => args[0] === "pr" && args.some((arg) => ["merge", "edit", "comment", "review", "close"].includes(arg)))).toEqual([]);
});
