import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { resultPath } from "../engine/ab/config";
import { checkFreeze, freezeStand } from "../engine/ab/freeze";
import { treeHashOf } from "../engine/ab/fixtures";
import { record } from "./support/ab-records";
import { commitRoot, makeStandRoot, ortEnvironment } from "./support/ab-stand";
import { activate, LAUNCHER, LAUNCHER_PROJECT, seedProject, useEngineHarness } from "./support/engine-harness";

useEngineHarness();

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function stand() {
  state.root = makeStandRoot();
  dirs.push(state.root);
  const harness = await activate();
  await seedProject(harness, "ORT", LAUNCHER_PROJECT);
  return harness;
}

function put(role: string, candidate: string, caseId: string, repeat: number, kind: "calibration" | "control" = "control") {
  const file = join(state.root, resultPath(role, candidate, caseId, repeat));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(record({ candidate, role: role as never, case: caseId, case_kind: kind, repeat, freeze_commit: kind === "control" ? "f".repeat(40) : null }))}\n`);
}

test("ab freeze writes the freeze commit and refuses a second freeze", async () => {
  const harness = await stand();
  const first = await harness.runCli(["ab", "freeze"], LAUNCHER);
  expect(first.exitCode, String(first.stderr)).toBe(0);
  expect(String(first.stdout).trim()).toMatch(/^[0-9a-f]{40}$/);
  expect((await harness.runCli(["ab", "freeze"], LAUNCHER)).exitCode).toBe(1);
});

test("ab freeze refuses a dirty tree", async () => {
  const harness = await stand();
  writeFileSync(join(state.root, "eval/candidates.yaml"), "changed\n");
  const result = await harness.runCli(["ab", "freeze"], LAUNCHER);
  expect(result.exitCode).toBe(1);
  expect(String(result.stderr)).toContain("clean");
});

test("ab prepare commits the base into the sandbox on ab/base and leaves the frozen files alone", async () => {
  const harness = await stand();
  const sandbox = mkdtempSync(join(tmpdir(), "orch-sandbox-"));
  dirs.push(sandbox);
  const result = await harness.runCli(["ab", "prepare", sandbox], LAUNCHER);
  expect(result.exitCode, String(result.stderr)).toBe(0);
  const sha = String(result.stdout).trim();
  expect(execFileSync("git", ["-C", sandbox, "rev-parse", "HEAD"], { encoding: "utf8" }).trim()).toBe(sha);
  expect(execFileSync("git", ["-C", sandbox, "branch", "--show-current"], { encoding: "utf8" }).trim()).toBe("ab/base");
  expect(execFileSync("git", ["-C", sandbox, "rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim()).toBe(treeHashOf(join(state.root, "eval/ort/base")));
  expect(existsSync(join(state.root, "eval/ort/base.sha"))).toBe(false);
  expect(freezeStand(state.root).ok).toBe(true);
  const again = await harness.runCli(["ab", "prepare", sandbox], LAUNCHER);
  expect(again.exitCode, String(again.stderr)).toBe(0);
  expect(checkFreeze(state.root, "control")).toMatchObject({ ok: true });
});

test("an extra run needs the user's approval flag", async () => {
  const harness = await stand();
  ortEnvironment();
  expect(freezeStand(state.root).ok).toBe(true);
  put("worker", "claude-sonnet-5-5-medium", "control", 1);
  put("worker", "claude-sonnet-5-5-medium", "control", 2);
  const refused = await harness.runCli(["ab", "run", "worker", "claude-sonnet-5-5-medium", "--case", "control", "--repeat", "3"], LAUNCHER);
  expect(refused.exitCode).toBe(1);
  expect(String(refused.stderr)).toContain("--approved-extra");
  const allowed = await harness.runCli(["ab", "run", "worker", "claude-sonnet-5-5-medium", "--case", "control", "--repeat", "3", "--approved-extra"], LAUNCHER);
  expect(allowed.exitCode, String(allowed.stderr)).toBe(0);
});

test("at most one extra run per candidate and eight in total", async () => {
  const harness = await stand();
  ortEnvironment();
  expect(freezeStand(state.root).ok).toBe(true);
  put("worker", "claude-sonnet-5-5-medium", "control", 3);
  const second = await harness.runCli(["ab", "run", "worker", "claude-sonnet-5-5-medium", "--case", "control", "--repeat", "4", "--approved-extra"], LAUNCHER);
  expect(second.exitCode).toBe(1);
  expect(String(second.stderr)).toContain("extra run");
  const candidates = [["scout", "claude-sonnet-5-5-medium"], ["scout", "gpt-6-luna-high-fast"], ["scout", "gpt-6.2-sol-medium"], ["planner", "claude-opus-5-5-medium"], ["planner", "gpt-6.2-sol-medium"], ["reviewer", "claude-opus-5-5-high"], ["reviewer", "gpt-6.2-sol-medium"]];
  for (const [role, candidate] of candidates) put(role!, candidate!, "control", 3);
  const spent = await harness.runCli(["ab", "run", "worker", "gpt-6.2-sol-medium", "--case", "control", "--repeat", "3", "--approved-extra"], LAUNCHER);
  expect(spent.exitCode).toBe(1);
  expect(String(spent.stderr)).toContain("budget");
});

test("a measurement that already exists is refused", async () => {
  const harness = await stand();
  put("worker", "claude-sonnet-5-5-medium", "k1", 1, "calibration");
  const repeated = await harness.runCli(["ab", "run", "worker", "claude-sonnet-5-5-medium", "--case", "k1", "--repeat", "1"], LAUNCHER);
  expect(repeated.exitCode).toBe(1);
  expect(String(repeated.stderr)).toContain("already measured");
});

test("ab report writes a table per role with the number of runs", async () => {
  const harness = await stand();
  put("worker", "claude-sonnet-5-5-medium", "control", 1);
  put("worker", "claude-sonnet-5-5-medium", "control", 2);
  const report = await harness.runCli(["ab", "report"], LAUNCHER);
  expect(report.exitCode).toBe(0);
  expect(existsSync(join(state.root, "eval/results/worker.md"))).toBe(true);
  expect(readFileSync(join(state.root, "eval/results/worker.md"), "utf8")).toMatch(/\| claude-sonnet-5-5-medium \| 2 \|/);
  commitRoot(state.root);
});

test("an unknown subcommand shows the usage", async () => {
  const harness = await stand();
  const result = await harness.runCli(["ab", "nope"], LAUNCHER);
  expect(result.exitCode).toBe(1);
  expect(String(result.stderr)).toContain("usage");
});
