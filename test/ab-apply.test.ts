import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parse, stringify } from "yaml";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { loadStandConfig, resultPath } from "../engine/ab/config";
import { AB_ROLES, type ResultRecord } from "../engine/ab/types";
import { makeStandRoot } from "./support/ab-stand";
import { record } from "./support/ab-records";
import { activate, LAUNCHER, useEngineHarness } from "./support/engine-harness";

useEngineHarness();

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Plan = { accepted?: boolean[]; wall?: number[]; cost?: (number | null)[] };

function put(candidate: string, role: string, repeats: number, plan: Plan = {}) {
  const config = loadStandConfig(state.root);
  if (!config.ok) throw new Error(config.error);
  const def = config.config.candidates.find((entry) => entry.role === role && entry.id === candidate)!;
  for (let repeat = 1; repeat <= repeats; repeat += 1) {
    const value: ResultRecord = record({
      candidate,
      role: role as ResultRecord["role"],
      repeat,
      provider: def.provider,
      model: def.model,
      reasoning: def.reasoning,
      service_tier: def.service_tier ?? null,
      freeze_commit: "f".repeat(40),
      quality: { accepted: plan.accepted?.[repeat - 1] ?? true, score: null, details: [] },
      time: { wall_ms: plan.wall?.[repeat - 1] ?? 1000, compute_ms: null },
      cost: { usd: plan.cost ? (plan.cost[repeat - 1] ?? null) : 1, source: plan.cost && plan.cost[repeat - 1] === null ? "unknown" : "price_table" },
    });
    const file = join(state.root, resultPath(role, candidate, "control", repeat));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(value)}\n`);
  }
}

function putAllRoles(skip: string[] = []) {
  const config = loadStandConfig(state.root);
  if (!config.ok) throw new Error(config.error);
  for (const role of AB_ROLES.filter((entry) => !skip.includes(entry))) {
    const candidates = config.config.candidates.filter((entry) => entry.role === role);
    candidates.forEach((candidate, index) => put(candidate.id, role, 2, index === 0 ? { wall: [1000, 1000] } : { wall: [9000, 9000] }));
  }
}

function profile(role: string) {
  return parse(readFileSync(join(state.root, "profiles", `${role}.yaml`), "utf8")) as Record<string, any>;
}

function setSelection(role: string, selection: Record<string, unknown>) {
  const file = join(state.root, "profiles", `${role}.yaml`);
  const data = parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  data.selection = selection;
  writeFileSync(file, stringify(data));
}

async function stand() {
  state.root = makeStandRoot();
  roots.push(state.root);
  for (const role of ["shipper", "watcher"]) setSelection(role, { status: "pending" });
  return activate();
}

const EXCLUDED = { status: "excluded", reason: "not measured" };

test("select shows the decision table", async () => {
  const harness = await stand();
  put("claude-sonnet-5-5-medium", "worker", 2);
  put("gpt-6-luna-high-fast", "worker", 2, { wall: [5000, 5000] });
  const shown = await harness.runCli(["ab", "select", "--role", "worker"], LAUNCHER);
  expect(shown.exitCode).toBe(0);
  expect(String(shown.stdout)).toContain("## worker");
  expect(String(shown.stdout)).toContain("claude-sonnet-5-5-medium");
});

test("--apply writes the choice of every role into its profile with the link to the results", async () => {
  const harness = await stand();
  putAllRoles();
  const applied = await harness.runCli(["ab", "select", "--apply"], LAUNCHER);
  expect(applied.exitCode, String(applied.stderr)).toBe(0);
  const scout = profile("scout");
  expect(scout).toMatchObject({ provider: "claude-code", model: "claude-sonnet-5-5", reasoning: "medium" });
  expect(scout.selection).toEqual({ status: "selected", results: "eval/results/scout.md", freeze_commit: "f".repeat(40), runs: 2 });
  expect(readFileSync(join(state.root, "eval/results/scout.md"), "utf8")).toContain("claude-sonnet-5-5-medium");
  const planner = profile("planner");
  expect(planner.model).toBe("claude-opus-5-5");
  expect(profile("shipper")).toMatchObject({ model: "claude-haiku-5-5", reasoning: "medium" });
  expect(profile("shipper")).not.toHaveProperty("service_tier");
});

test("--apply writes the service tier of a chosen candidate and drops it when the next one has none", async () => {
  const harness = await stand();
  putAllRoles(["worker"]);
  put("gpt-6-luna-high-fast", "worker", 2, { wall: [500, 500] });
  put("claude-sonnet-5-5-medium", "worker", 2, { wall: [9000, 9000] });
  put("gpt-6.2-sol-medium", "worker", 2, { wall: [9000, 9000] });
  expect((await harness.runCli(["ab", "select", "--apply"], LAUNCHER)).exitCode).toBe(0);
  expect(profile("worker")).toMatchObject({ provider: "codex", model: "gpt-6-luna", reasoning: "high", service_tier: "fast" });
});

test("a tie is recorded as a tie with the cheaper candidate", async () => {
  const harness = await stand();
  putAllRoles(["watcher"]);
  put("claude-sonnet-5-5-medium", "watcher", 2, { wall: [1000, 1000], cost: [10, 10] });
  put("gpt-6.2-sol-medium", "watcher", 2, { wall: [1100, 1100], cost: [9, 9] });
  expect((await harness.runCli(["ab", "select", "--apply"], LAUNCHER)).exitCode).toBe(0);
  expect(profile("watcher")).toMatchObject({ provider: "codex", model: "gpt-6.2-sol" });
  expect(profile("watcher").selection).toMatchObject({ status: "tie", runs: 2 });
});

test.each([
  ["pending: a role without results", (_: unknown) => putAllRoles(["manager"]), "manager"],
  ["unstable", () => { putAllRoles(["scout"]); put("claude-sonnet-5-5-medium", "scout", 2, { accepted: [true, false] }); put("gpt-6-luna-high-fast", "scout", 2, { accepted: [true, false] }); put("gpt-6.2-sol-medium", "scout", 2, { accepted: [false, false] }); }, "unstable"],
  ["needs_cost", () => { putAllRoles(["scout"]); put("claude-sonnet-5-5-medium", "scout", 2, { cost: [null, null] }); put("gpt-6-luna-high-fast", "scout", 2, { cost: [1, 1], wall: [1050, 1050] }); }, "needs_cost"],
] as const)("--apply is refused on %s and changes nothing", async (_name, seed, word) => {
  const harness = await stand();
  seed(undefined);
  const before = readFileSync(join(state.root, "profiles/worker.yaml"), "utf8");
  const refused = await harness.runCli(["ab", "select", "--apply"], LAUNCHER);
  expect(refused.exitCode).toBe(1);
  expect(String(refused.stderr)).toContain(word);
  expect(readFileSync(join(state.root, "profiles/worker.yaml"), "utf8")).toBe(before);
});

test("calibration results never count for the selection", async () => {
  const harness = await stand();
  putAllRoles(["scout"]);
  const config = loadStandConfig(state.root);
  if (!config.ok) throw new Error(config.error);
  const calibration = record({ candidate: "claude-sonnet-5-5-medium", role: "scout", case: "k1", case_kind: "calibration", freeze_commit: null });
  const file = join(state.root, resultPath("scout", "claude-sonnet-5-5-medium", "k1", 1));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(calibration)}\n`);
  const refused = await harness.runCli(["ab", "select", "--apply"], LAUNCHER);
  expect(refused.exitCode).toBe(1);
  expect(String(refused.stderr)).toContain("scout");
});

test("excluded roles do not block --apply, keep their profile and are listed as excluded", async () => {
  const harness = await stand();
  putAllRoles(["shipper", "watcher"]);
  for (const role of ["shipper", "watcher"]) setSelection(role, EXCLUDED);
  const before = readFileSync(join(state.root, "profiles/shipper.yaml"), "utf8");
  const applied = await harness.runCli(["ab", "select", "--apply"], LAUNCHER);
  expect(applied.exitCode, String(applied.stderr)).toBe(0);
  expect(String(applied.stdout)).toContain("excluded: shipper, watcher");
  expect(String(applied.stdout)).toMatch(/applied: [a-z, ]*scout/);
  expect(String(applied.stdout)).not.toMatch(/applied: [a-z, ]*(shipper|watcher)/);
  expect(readFileSync(join(state.root, "profiles/shipper.yaml"), "utf8")).toBe(before);
  expect(profile("scout").selection).toMatchObject({ status: "selected" });
});

test("a pending role without results still blocks --apply next to excluded ones", async () => {
  const harness = await stand();
  putAllRoles(["shipper", "watcher", "scout"]);
  setSelection("shipper", EXCLUDED);
  const refused = await harness.runCli(["ab", "select", "--apply"], LAUNCHER);
  expect(refused.exitCode).toBe(1);
  expect(String(refused.stderr)).toContain("scout");
  expect(String(refused.stderr)).toContain("watcher");
  expect(String(refused.stderr)).not.toContain("shipper");
});
