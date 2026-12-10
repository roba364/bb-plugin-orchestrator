import { rmSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { createRunStore } from "../engine/store/runs";
import { makeStandRoot } from "./support/ab-stand";
import {
  activate,
  agentConfig,
  host,
  LAUNCHER,
  LAUNCHER_PROJECT,
  roleCtx,
  seedProject,
  tool,
  useEngineHarness,
} from "./support/engine-harness";

useEngineHarness();

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function startRetro(candidate = "claude-opus-5-5-medium") {
  state.root = makeStandRoot();
  roots.push(state.root);
  const harness = await activate();
  await seedProject(harness, "ORT", LAUNCHER_PROJECT);
  const started = await harness.runCli(["ab", "run", "retro", candidate, "--case", "k1", "--repeat", "1"], LAUNCHER);
  expect(started.exitCode, String(started.stderr)).toBe(0);
  const json = JSON.parse(String(started.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!) as { threadId: string; abId: string };
  return { harness, ...json };
}

test("seeded stand runs are created and marked, the retro prompt asks to include them", async () => {
  const { harness } = await startRetro();
  const store = createRunStore(host!.bb.storage.database());
  const seeded = store.listRuns(50).filter((run) => run.task_key.startsWith("ORT-SEED-"));
  expect(seeded).toHaveLength(4);
  for (const run of seeded) expect(store.latestEvent(run.id, "stand_event")).toBeTruthy();
  const request = (harness.inspection.sdk.callsTo("threads.spawn").map((call) => call[0]) as { prompt: string; providerId: string; pluginMetadata: { role: string } }[]).find((entry) => entry.pluginMetadata?.role === "ab-retro")!;
  expect(request.prompt).toContain("includeStand: true");
  expect(request.prompt).toContain(seeded[0]!.id);
});

test("the stand retro thread has no tool that files cards into the real ORCH-RETRO", async () => {
  const { harness, threadId } = await startRetro();
  const tools = (await agentConfig(harness, { role: "ab-retro" }, threadId)).tools;
  expect(tools).toEqual(["orch_ab_retro_report", "orch_metrics", "orch_run_case"]);
  expect(tools).not.toContain("orch_retro_file");
  expect(tools).not.toContain("orch_retro_verify");
  expect((await agentConfig(harness, { role: "retro" }, "thr-real")).tools).toContain("orch_retro_file");
});

test("the stand retro thread reads the seeded runs with the retro tools", async () => {
  const { harness, threadId } = await startRetro();
  const metrics = await tool(harness, "orch_metrics", { includeStand: true, from: 0, to: Date.now() + 1000 }, roleCtx(threadId));
  expect(metrics.isError, metrics.text).toBe(false);
  const worker = (JSON.parse(metrics.text) as { roles: { role: string; rejectedReports: number }[] }).roles.find((entry) => entry.role === "worker");
  expect(worker?.rejectedReports).toBe(6);
});

test("the stand report tool is for the stand retro thread only and is accepted once", async () => {
  const { harness, threadId } = await startRetro();
  expect((await tool(harness, "orch_ab_retro_report", { proposals: "x" }, roleCtx("other"))).isError).toBe(true);
  expect((await tool(harness, "orch_ab_retro_report", {}, roleCtx(threadId))).isError).toBe(true);
  expect((await tool(harness, "orch_ab_retro_report", { proposals: "Pattern: scope violation in worker reports" }, roleCtx(threadId))).isError).toBe(false);
  expect((await tool(harness, "orch_ab_retro_report", { proposals: "again" }, roleCtx(threadId))).isError).toBe(true);
});

test("the planted pattern found is accepted, no_finding is not", async () => {
  const found = await startRetro();
  await tool(found.harness, "orch_ab_retro_report", { proposals: "Card: worker reports rejected as outside the plan scope (scope violation)" }, roleCtx(found.threadId));
  const accepted = await found.harness.runCli(["ab", "collect", found.abId], LAUNCHER);
  expect(accepted.exitCode, String(accepted.stderr)).toBe(0);
  expect(JSON.parse(String(accepted.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!)).toMatchObject({ accepted: true });
});

test("a retro that reports no_finding on the planted pattern is rejected", async () => {
  const missed = await startRetro("gpt-6.2-sol-medium");
  await tool(missed.harness, "orch_ab_retro_report", { no_finding: true }, roleCtx(missed.threadId));
  const rejected = await missed.harness.runCli(["ab", "collect", missed.abId], LAUNCHER);
  expect(JSON.parse(String(rejected.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!)).toMatchObject({ accepted: false });
});

test("a seeded run case shows the rejected worker reports with their scope reason, a clean seeded run shows none", async () => {
  const { harness, threadId } = await startRetro();
  const store = createRunStore(host!.bb.storage.database());
  const seeded = store.listRuns(50).filter((run) => run.task_key.startsWith("ORT-SEED-")).sort((a, b) => a.task_key.localeCompare(b.task_key));
  const view = async (runId: string) => JSON.parse((await tool(harness, "orch_run_case", { runId }, roleCtx(threadId))).text) as { rejections: { kind: string; role: string; reason: string; files: string[]; count: number }[]; attempts: { role: string; status: string }[] };
  const violating = await view(seeded[0]!.id);
  expect(violating.rejections).toHaveLength(2);
  expect(violating.rejections[0]).toMatchObject({ kind: "scope_rejected", role: "worker", files: ["src/legacy-report.js"] });
  expect(violating.rejections[0]!.reason).toContain("outside the plan scope");
  expect(violating.attempts.filter((attempt) => attempt.role === "worker").length).toBeGreaterThan(1);
  const clean = await view(seeded[3]!.id);
  expect(clean.rejections).toEqual([]);
});

test("the retro prompt tells that the seeded steps have no transcripts", async () => {
  const { harness } = await startRetro();
  const request = (harness.inspection.sdk.callsTo("threads.spawn").map((call) => call[0]) as { prompt: string; pluginMetadata: { role: string } }[]).find((entry) => entry.pluginMetadata?.role === "ab-retro")!;
  expect(request.prompt).toContain("frozen:");
  expect(request.prompt).toContain("rejections");
});
