import { readFileSync, rmSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { createRunStore } from "../engine/store/runs";
import { makeStandRoot, ortEnvironment } from "./support/ab-stand";
import {
  activate,
  agentConfig,
  getRun,
  host,
  LAUNCHER,
  LAUNCHER_PROJECT,
  MANAGER_CTX,
  planWith,
  reportRole,
  roleCtx,
  seedProject,
  tool,
  useEngineHarness,
  writeArtifact,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const roots: string[] = [];
const EXPECTED = ["src/duration.js", "src/index.js", "test/duration.test.js"];
const SCORES = (score: number) =>
  ["scope-precision", "seams", "acceptance", "out-of-scope", "steps"].map((id) => ({ id, score, note: id }));

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Spawn = { providerId: string; model: string; reasoningLevel: string; prompt: string; parentThreadId?: string; pluginMetadata: { role: string } };

async function gradedPlanner(extra = "") {
  state.root = makeStandRoot();
  roots.push(state.root);
  const harness = await activate();
  await seedProject(harness, "ORT", LAUNCHER_PROJECT);
  ortEnvironment();
  harness.sdk.stub("threads.events.list", () => []);
  const started = await harness.runCli(["ab", "run", "planner", "claude-opus-5-5-medium", "--case", "k1", "--repeat", "1"], LAUNCHER);
  expect(started.exitCode, String(started.stderr)).toBe(0);
  const json = JSON.parse(String(started.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!) as { runId: string; threadId: string };
  writeArtifact("planner", planWith(EXPECTED) + extra, "ORT-1");
  expect((await tool(harness, "orch_report", { verdict: { status: "ok", summary: "plan for the claude-opus-5-5-medium task" } }, roleCtx(json.threadId))).isError).toBe(false);
  return { harness, runId: json.runId, roleThread: json.threadId };
}

async function startGrader(harness: Harness, runId: string) {
  const graded = await harness.runCli(["ab", "grade", runId], LAUNCHER);
  expect(graded.exitCode, String(graded.stderr)).toBe(0);
  const json = JSON.parse(String(graded.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!) as { gradeId: string; threadId: string };
  const request = (harness.inspection.sdk.callsTo("threads.spawn").map((call) => call[0]) as Spawn[]).find((entry) => entry.pluginMetadata?.role === "ab-grader")!;
  return { ...json, request };
}

test("the grader is codex gpt-6.2-sol in its own thread, not the thread of the role", async () => {
  const { harness, runId, roleThread } = await gradedPlanner();
  const grader = await startGrader(harness, runId);
  expect(grader.request).toMatchObject({ providerId: "codex", model: "gpt-6.2-sol" });
  expect(grader.threadId).not.toBe(roleThread);
  expect(grader.request.parentThreadId).not.toBe(roleThread);
});

test("the grader prompt holds the rubric and the artifact but no model, provider or candidate", async () => {
  const { harness, runId } = await gradedPlanner();
  const { request } = await startGrader(harness, runId);
  expect(request.prompt).toContain("scope-precision");
  expect(request.prompt).toContain("## Plan to grade");
  expect(request.prompt).toContain("src/duration.js");
  expect(request.prompt).not.toMatch(/opus|sonnet|haiku|claude|codex|gpt-|luna/i);
  expect(request.prompt).not.toContain("ORT-1");
});

test("orch_ab_grade is available to the grader thread only", async () => {
  const { harness, runId, roleThread } = await gradedPlanner();
  const grader = await startGrader(harness, runId);
  expect((await agentConfig(harness, { role: "ab-grader", gradeId: grader.gradeId }, grader.threadId)).tools).toEqual(["orch_ab_grade"]);
  expect((await agentConfig(harness, { role: "ab-grader" }, "some-other-thread")).tools).toEqual([]);
  expect((await agentConfig(harness, { role: "planner", runId }, roleThread)).tools).not.toContain("orch_ab_grade");
  expect((await agentConfig(harness, { role: "manager" }, "thr-1")).tools).not.toContain("orch_ab_grade");
  const refused = await tool(harness, "orch_ab_grade", { scores: SCORES(2) }, roleCtx(roleThread));
  expect(refused.isError).toBe(true);
  expect((await tool(harness, "orch_ab_grade", { scores: SCORES(2) }, MANAGER_CTX)).isError).toBe(true);
});

test("the grader must score every rubric item once and within the scale", async () => {
  const { harness, runId } = await gradedPlanner();
  const grader = await startGrader(harness, runId);
  const ctx = roleCtx(grader.threadId);
  expect((await tool(harness, "orch_ab_grade", { scores: SCORES(2).slice(1) }, ctx)).isError).toBe(true);
  expect((await tool(harness, "orch_ab_grade", { scores: SCORES(3) }, ctx)).isError).toBe(true);
  const ok = await tool(harness, "orch_ab_grade", { scores: SCORES(2) }, ctx);
  expect(ok.isError).toBe(false);
  expect(JSON.parse(ok.text)).toMatchObject({ ok: true, total: 1, passed: true });
  expect((await tool(harness, "orch_ab_grade", { scores: SCORES(2) }, ctx)).isError).toBe(true);
});

test("a planner is accepted only after the grade and the script both pass", async () => {
  const { harness, runId } = await gradedPlanner();
  const before = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(before.exitCode).toBe(1);
  expect(String(before.stderr)).toContain("not graded");
  const grader = await startGrader(harness, runId);
  await tool(harness, "orch_ab_grade", { scores: SCORES(2) }, roleCtx(grader.threadId));
  const after = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(after.exitCode, String(after.stderr)).toBe(0);
  expect(JSON.parse(String(after.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!)).toMatchObject({ accepted: true });
  expect(await getRun(harness, runId)).toMatchObject({ status: "done" });
});

test("a critical item below the minimum fails the planner whatever the total", async () => {
  const { harness, runId } = await gradedPlanner();
  const grader = await startGrader(harness, runId);
  const scores = SCORES(2).map((entry) => (entry.id === "acceptance" ? { ...entry, score: 0 } : entry));
  await tool(harness, "orch_ab_grade", { scores }, roleCtx(grader.threadId));
  const collected = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(collected.exitCode).toBe(0);
  expect(JSON.parse(String(collected.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!)).toMatchObject({ accepted: false });
});

test("only the planner and the reviewer are graded", async () => {
  state.root = makeStandRoot();
  roots.push(state.root);
  const harness = await activate();
  await seedProject(harness, "ORT", LAUNCHER_PROJECT);
  ortEnvironment();
  const started = await harness.runCli(["ab", "run", "scout", "claude-sonnet-5-5-medium", "--case", "k1", "--repeat", "1"], LAUNCHER);
  const json = JSON.parse(String(started.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!) as { runId: string; threadId: string };
  await reportRole(harness, json.threadId, "scout", undefined, "ORT-1");
  const graded = await harness.runCli(["ab", "grade", json.runId], LAUNCHER);
  expect(graded.exitCode).toBe(1);
  expect(String(graded.stderr)).toContain("only planner and reviewer");
});

test("anonymizing keeps common words such as high, medium and fast", async () => {
  const { harness, runId } = await gradedPlanner("\nThis is a high priority, medium risk and fast path change.\n");
  const { request } = await startGrader(harness, runId);
  expect(request.prompt).toContain("high priority, medium risk and fast path");
});

test("the grader gets its tool from the thread metadata, before the grader row is written", async () => {
  const { harness } = await gradedPlanner();
  expect((await agentConfig(harness, { role: "ab-grader", gradeId: "g-1" }, "thr-not-recorded")).tools).toEqual(["orch_ab_grade"]);
  expect((await agentConfig(harness, { role: "ab-grader" }, "thr-not-recorded")).tools).toEqual([]);
});

function lastJson(text: string): Record<string, unknown> {
  return JSON.parse(text.split("\n").filter((line) => line.startsWith("{")).at(-1)!) as Record<string, unknown>;
}

test("a second grade needs --regrade, a finished first grade and a calibration case", async () => {
  const { harness, runId } = await gradedPlanner();
  const first = await startGrader(harness, runId);
  const pending = await harness.runCli(["ab", "grade", runId, "--regrade"], LAUNCHER);
  expect(pending.exitCode).toBe(1);
  expect(String(pending.stderr)).toContain("not graded yet");
  await tool(harness, "orch_ab_grade", { scores: SCORES(2) }, roleCtx(first.threadId));
  const plain = await harness.runCli(["ab", "grade", runId], LAUNCHER);
  expect(plain.exitCode).toBe(1);
  expect(String(plain.stderr)).toContain("--regrade");
  const store = createRunStore(host!.bb.storage.database());
  const row = store.abByRef("role_run", runId)!;
  store.abUpdate(row.id, { ...row.payload, case_kind: "control" });
  const control = await harness.runCli(["ab", "grade", runId, "--regrade"], LAUNCHER);
  expect(control.exitCode).toBe(1);
  expect(String(control.stderr)).toContain("calibration");
  store.abUpdate(row.id, row.payload);
  const again = await harness.runCli(["ab", "grade", runId, "--regrade"], LAUNCHER);
  expect(again.exitCode, String(again.stderr)).toBe(0);
});

test("the first grade decides, every grade and their spread are in the record", async () => {
  const { harness, runId } = await gradedPlanner();
  const first = await startGrader(harness, runId);
  await tool(harness, "orch_ab_grade", { scores: SCORES(2) }, roleCtx(first.threadId));
  const regrade = await harness.runCli(["ab", "grade", runId, "--regrade"], LAUNCHER);
  const second = lastJson(String(regrade.stdout)) as { threadId: string };
  const low = SCORES(2).map((entry) => (entry.id === "acceptance" ? { ...entry, score: 0 } : entry));
  await tool(harness, "orch_ab_grade", { scores: low }, roleCtx(second.threadId));
  const collected = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(collected.exitCode, String(collected.stderr)).toBe(0);
  const record = JSON.parse(readFileSync(String(collected.stdout).split("\n")[0]!, "utf8")) as { quality: { accepted: boolean; details: string[] } };
  expect(record.quality.accepted).toBe(true);
  const text = record.quality.details.join("\n");
  expect(text).toContain("2 grades");
  expect(text).toContain("spread");
});

test("a regrade that is still pending does not change the decision", async () => {
  const { harness, runId } = await gradedPlanner();
  const first = await startGrader(harness, runId);
  await tool(harness, "orch_ab_grade", { scores: SCORES(2) }, roleCtx(first.threadId));
  await harness.runCli(["ab", "grade", runId, "--regrade"], LAUNCHER);
  const collected = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(collected.exitCode, String(collected.stderr)).toBe(0);
  expect(lastJson(String(collected.stdout))).toMatchObject({ accepted: true });
});

async function startedRole(role: "planner" | "reviewer") {
  state.root = makeStandRoot();
  roots.push(state.root);
  const harness = await activate();
  await seedProject(harness, "ORT", LAUNCHER_PROJECT);
  ortEnvironment();
  harness.sdk.stub("threads.events.list", () => []);
  const started = await harness.runCli(["ab", "run", role, role === "planner" ? "claude-opus-5-5-medium" : "gpt-6.2-sol-medium", "--case", "k1", "--repeat", "1"], LAUNCHER);
  expect(started.exitCode, String(started.stderr)).toBe(0);
  const json = lastJson(String(started.stdout)) as { runId: string; threadId: string };
  return { harness, ...json };
}

function recordAt(stdout: string) {
  return JSON.parse(readFileSync(stdout.split("\n")[0]!, "utf8")) as { quality: { accepted: boolean; details: string[] }; time: { wall_ms: number } };
}

test("a planner whose run was blocked by an invalid plan gets an accepted=false record without a grade", async () => {
  const { harness, runId, threadId } = await startedRole("planner");
  writeArtifact("planner", "---\nscope: [unclosed\n---\n# Plan\n", "ORT-1");
  const reported = await tool(harness, "orch_report", { verdict: { status: "ok", summary: "plan" } }, roleCtx(threadId));
  expect(reported.isError).toBe(true);
  expect(await getRun(harness, runId)).toMatchObject({ status: "blocked" });
  const graded = await harness.runCli(["ab", "grade", runId], LAUNCHER);
  expect(graded.exitCode).toBe(1);
  expect(String(graded.stderr)).toContain("no reported planner artifact");
  const collected = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(collected.exitCode, String(collected.stderr)).toBe(0);
  expect(lastJson(String(collected.stdout))).toMatchObject({ accepted: false });
  const record = recordAt(String(collected.stdout));
  expect(record.quality.accepted).toBe(false);
  expect(record.quality.details.join("\n")).toMatch(/blocked|rework|scope/i);
});

test("a reviewer step that ended without a report gets an accepted=false record with the reason", async () => {
  const { harness, runId, threadId } = await startedRole("reviewer");
  const store = createRunStore(host!.bb.storage.database());
  const step = store.stepByThread(threadId)!;
  store.failStep(step.id);
  store.recordEvent(runId, "run_finished", { status: "blocked", reason: "reviewer thread stopped", cause: "step_failed" });
  store.finishRun(runId, "blocked");
  const collected = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(collected.exitCode, String(collected.stderr)).toBe(0);
  const record = recordAt(String(collected.stdout));
  expect(record.quality.accepted).toBe(false);
  expect(record.quality.details.join("\n")).toContain("reviewer thread stopped");
});

test("a planner that reported normally still needs the grade", async () => {
  const { harness, runId } = await gradedPlanner();
  const collected = await harness.runCli(["ab", "collect", runId], LAUNCHER);
  expect(collected.exitCode).toBe(1);
  expect(String(collected.stderr)).toContain("not graded");
});
