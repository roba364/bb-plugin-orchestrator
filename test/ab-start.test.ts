import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { freezeStand } from "../engine/ab/freeze";
import { resultRecord } from "../engine/ab/types";
import { commitRoot, editRoot, makeStandRoot, ortEnvironment, resetEnvironment } from "./support/ab-stand";
import {
  activate,
  getRun,
  git,
  LAUNCHER,
  LAUNCHER_PROJECT,
  reportRole,
  seedProject,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { stubUsage, usageRow } from "./support/usage";

useEngineHarness();

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function stand(options: { ort?: boolean } = {}): Promise<Harness> {
  state.root = makeStandRoot();
  roots.push(state.root);
  const harness = await activate();
  await seedProject(harness, "ORT", LAUNCHER_PROJECT);
  if (options.ort !== false) ortEnvironment();
  return harness;
}

type Spawn = { providerId: string; model: string; reasoningLevel: string; serviceTier?: string; prompt: string; parentThreadId?: string; pluginMetadata: { role: string; runId?: string } };

function spawns(harness: Harness): Spawn[] {
  return harness.inspection.sdk.callsTo("threads.spawn").map((call) => call[0] as Spawn);
}

async function abRun(harness: Harness, role: string, candidate: string, extra: string[] = ["--case", "k1"]) {
  const result = await harness.runCli(["ab", "run", role, candidate, ...extra, "--repeat", "1"], LAUNCHER);
  return { ...result, json: result.exitCode === 0 ? (JSON.parse(String(result.stdout).split("\n").filter((line) => line.startsWith("{")).at(-1)!) as { runId: string; threadId: string; baseSha: string }) : null };
}

test("a role starts from the frozen snapshot", async () => {
  const harness = await stand();
  const started = await abRun(harness, "worker", "claude-sonnet-5-5-medium");
  expect(started.exitCode, String(started.stderr)).toBe(0);
  const run = await getRun(harness, started.json!.runId);
  expect(run).toMatchObject({ chain: "ab-worker", state: "worker", status: "active" });
  expect(run.steps.map((step: { role: string; status: string }) => `${step.role}:${step.status}`)).toEqual(["scout:reported", "planner:reported", "worker:running"]);
  const brief = spawns(harness).at(-1)!.prompt;
  expect(brief).toContain("docs/orch/ORT-1/plan.md");
  expect(brief).toContain("docs/orch/ORT-1/research.md");
  expect(git("show", "HEAD:docs/orch/ORT-1/plan.md")).toContain("src/duration.js");
});

test("the candidate settings reach threads.spawn", async () => {
  const harness = await stand();
  const started = await abRun(harness, "worker", "gpt-6-luna-high-fast");
  expect(spawns(harness).at(-1)).toMatchObject({ providerId: "codex", model: "gpt-6-luna", reasoningLevel: "high", serviceTier: "fast" });
  const run = await getRun(harness, started.json!.runId);
  expect(run.steps.at(-1).settings).toMatchObject({ model: "gpt-6-luna", serviceTier: "fast" });
});

test("two candidates of one case get the same base SHA and the same brief", async () => {
  const harness = await stand();
  const first = await abRun(harness, "scout", "claude-sonnet-5-5-medium");
  expect((await reportRole(harness, (await getRun(harness, first.json!.runId)).steps.at(-1).threadId, "scout", undefined, "ORT-1")).isError).toBe(false);
  resetEnvironment();
  const second = await abRun(harness, "scout", "gpt-6.2-sol-medium");
  expect(second.exitCode, String(second.stderr)).toBe(0);
  expect(second.json!.baseSha).toBe(first.json!.baseSha);
  const [one, two] = spawns(harness).filter((request) => request.pluginMetadata?.role === "scout").map((request) => request.prompt.replace(/## Worktree[\s\S]*?\n\n/, ""));
  expect(two).toBe(one);
  expect(spawns(harness).filter((request) => request.pluginMetadata?.role === "scout").map((request) => request.model)).toEqual(["claude-sonnet-5-5", "gpt-6.2-sol"]);
});

test("the run is marked stand", async () => {
  const harness = await stand();
  const started = await abRun(harness, "worker", "claude-sonnet-5-5-medium");
  const run = await getRun(harness, started.json!.runId);
  expect(JSON.stringify(run.events)).toContain("stand_event");
});

test("the run closes after the report and starts nothing else", async () => {
  const harness = await stand();
  const started = await abRun(harness, "scout", "claude-sonnet-5-5-medium");
  const before = spawns(harness).length;
  const threadId = (await getRun(harness, started.json!.runId)).steps.at(-1).threadId;
  expect((await reportRole(harness, threadId, "scout", undefined, "ORT-1")).isError).toBe(false);
  expect(await getRun(harness, started.json!.runId)).toMatchObject({ status: "done" });
  expect(spawns(harness)).toHaveLength(before);
  expect(harness.inspection.sdk.callsTo("threads.send")).toHaveLength(0);
});

test("the result record gets the snapshot fingerprint and the input revision", async () => {
  const harness = await stand();
  const rows = stubUsage(harness);
  const started = await abRun(harness, "scout", "claude-sonnet-5-5-medium");
  const run = (await getRun(harness, started.json!.runId)) as any;
  const threadId = run.steps.at(-1).threadId as string;
  rows[threadId] = [usageRow(threadId, { inputTokens: 1000, outputTokens: 500, cachedInputTokens: 0 })];
  await reportRole(harness, threadId, "scout", undefined, "ORT-1");
  const collected = await harness.runCli(["ab", "collect", started.json!.runId], LAUNCHER);
  expect(collected.exitCode, String(collected.stderr)).toBe(0);
  const file = join(state.root, "eval/results/scout/claude-sonnet-5-5-medium/k1-r1.json");
  const record = resultRecord.parse(JSON.parse(readFileSync(file, "utf8")));
  expect(record).toMatchObject({ role: "scout", candidate: "claude-sonnet-5-5-medium", case: "k1", case_kind: "calibration", repeat: 1, variable: "model", freeze_commit: null });
  expect(record.snapshot_fingerprint).toMatch(/^[0-9a-f]{64}$/);
  expect(record.input_revision.base_sha).toBe(started.json!.baseSha);
  expect(record.input_revision.frozen_sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(record.usage).toMatchObject({ input_tokens: 1000, output_tokens: 500, source: "thread_events" });
  expect(record.cost).toEqual({ usd: 0.007, source: "price_table" });
  expect(record.run_id).toBe(started.json!.runId);
});

test("the snapshot of a stand run holds the candidate profile and loads", async () => {
  const harness = await stand();
  const started = await abRun(harness, "worker", "gpt-6.2-sol-medium");
  const raw = await getRun(harness, started.json!.runId);
  expect(raw.profileVersion).toBeTruthy();
  expect(raw.steps.at(-1).settings).toMatchObject({ provider: "codex", model: "gpt-6.2-sol" });
  expect(raw.steps.find((step: { role: string }) => step.role === "scout").settings).toMatchObject({ provider: "claude-code", model: "claude-sonnet-5-5" });
});

test("a control measurement is refused without a freeze", async () => {
  const harness = await stand();
  const result = await abRun(harness, "worker", "claude-sonnet-5-5-medium", ["--case", "control"]);
  expect(result.exitCode).toBe(1);
  expect(String(result.stderr)).toContain("freeze");
  expect(spawns(harness)).toHaveLength(0);
});

test("a control run after the freeze carries the freeze commit and calibration is then refused", async () => {
  const harness = await stand();
  const frozen = freezeStand(state.root);
  if (!frozen.ok) throw new Error(frozen.error);
  const rows = stubUsage(harness);
  const started = await abRun(harness, "scout", "claude-sonnet-5-5-medium", ["--case", "control"]);
  expect(started.exitCode, String(started.stderr)).toBe(0);
  const threadId = (await getRun(harness, started.json!.runId)).steps.at(-1).threadId;
  rows[threadId] = [usageRow(threadId, { inputTokens: 1, outputTokens: 1, cachedInputTokens: 0 })];
  await reportRole(harness, threadId, "scout", undefined, "ORT-1");
  await harness.runCli(["ab", "collect", started.json!.runId], LAUNCHER);
  const record = JSON.parse(readFileSync(join(state.root, "eval/results/scout/claude-sonnet-5-5-medium/control-r1.json"), "utf8"));
  expect(record.freeze_commit).toBe(frozen.commit);
  resetEnvironment();
  const calibration = await abRun(harness, "scout", "claude-sonnet-5-5-medium", ["--case", "k1"]);
  expect(calibration.exitCode).toBe(1);
  expect(String(calibration.stderr)).toContain("calibration");
});

test("a candidate that changes the model and the route at once is refused", async () => {
  const harness = await stand();
  editRoot(state.root, "eval/candidates.yaml", (text) =>
    `${text}  - { id: both, role: worker, provider: codex, model: gpt-6.2-sol, reasoning: medium, route: { tools: [orch_report, orch_gate] } }\n`,
  );
  commitRoot(state.root);
  const result = await abRun(harness, "worker", "both");
  expect(result.exitCode).toBe(1);
  expect(String(result.stderr)).toContain("model and the route");
  expect(spawns(harness)).toHaveLength(0);
});

test("a run is refused when the checkout is not at the frozen base tree", async () => {
  const harness = await stand({ ort: false });
  const result = await abRun(harness, "worker", "claude-sonnet-5-5-medium");
  expect(result.exitCode).toBe(1);
  expect(String(result.stderr)).toContain("base tree");
});

test("an unknown candidate is refused", async () => {
  const harness = await stand();
  const result = await abRun(harness, "worker", "nope");
  expect(result.exitCode).toBe(1);
  expect(String(result.stderr)).toContain("nope");
});

test("the role checkout is created from the ab/base branch of the sandbox", async () => {
  const harness = await stand();
  const started = await abRun(harness, "worker", "claude-sonnet-5-5-medium");
  expect(started.exitCode, String(started.stderr)).toBe(0);
  const calls = harness.inspection.sdk.callsTo("environments.experimental_create").map((call) => call[0] as { provider?: unknown });
  expect(calls).toHaveLength(1);
  expect(calls[0]!.provider).toEqual({ id: "git-worktree", inputs: { branch: { kind: "named", name: "ab/base" }, folders: [] } });
});
