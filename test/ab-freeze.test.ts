import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

import { checkFreeze, freezeStand } from "../engine/ab/freeze";

let repo = "";

function git(...args: string[]) {
  return execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" });
}

function put(path: string, text: string) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), text);
}

function commitAll(message: string) {
  git("add", "-A");
  git("commit", "-q", "-m", message);
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "orch-freeze-"));
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  put("eval/rubric/planner.md", "rubric\n");
  put("eval/ort/cases.yaml", "cases\n");
  put("eval/ort/hidden/control/a.test.js", "hidden\n");
  put("eval/candidates.yaml", "candidates\n");
  put("eval/prices.yaml", "prices\n");
  put("engine/ab/select.ts", "select\n");
  put("engine/ab/evaluate.ts", "evaluate\n");
  commitAll("base");
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

test("a measurement is refused without a freeze commit", () => {
  const result = checkFreeze(repo, "control");
  expect(result).toMatchObject({ ok: false });
  if (!result.ok) expect(result.error).toContain("freeze commit");
});

test("calibration needs no freeze and carries no freeze commit", () => {
  expect(checkFreeze(repo, "calibration")).toEqual({ ok: true, freezeCommit: null });
});

test("ab freeze writes eval/freeze.json and commits it", () => {
  const frozen = freezeStand(repo);
  expect(frozen.ok).toBe(true);
  if (!frozen.ok) return;
  const file = JSON.parse(readFileSync(join(repo, "eval/freeze.json"), "utf8"));
  expect(Object.keys(file).sort()).toEqual(["candidates", "cases", "evaluate", "prices", "rubric", "select"]);
  expect(git("rev-parse", "HEAD").trim()).toBe(frozen.commit);
  expect(git("status", "--porcelain")).toBe("");
});

test("freeze needs a clean tree", () => {
  put("eval/candidates.yaml", "changed\n");
  const result = freezeStand(repo);
  expect(result).toMatchObject({ ok: false });
});

test("a control measurement is accepted after the freeze and every result carries the freeze commit", () => {
  const frozen = freezeStand(repo);
  if (!frozen.ok) throw new Error(frozen.error);
  expect(checkFreeze(repo, "control")).toEqual({ ok: true, freezeCommit: frozen.commit });
  put("eval/results/worker/a/r1.json", "{}\n");
  commitAll("results");
  expect(checkFreeze(repo, "control")).toEqual({ ok: true, freezeCommit: frozen.commit });
});

test.each([
  ["rubric", "eval/rubric/planner.md"],
  ["cases", "eval/ort/hidden/control/a.test.js"],
  ["candidates", "eval/candidates.yaml"],
  ["select", "engine/ab/select.ts"],
  ["evaluate", "engine/ab/evaluate.ts"],
  ["prices", "eval/prices.yaml"],
])("a measurement is refused when %s changed after the freeze", (name, path) => {
  freezeStand(repo);
  put(path, "tampered\n");
  commitAll("tamper");
  const result = checkFreeze(repo, "control");
  expect(result).toMatchObject({ ok: false });
  if (!result.ok) expect(result.error).toContain(name);
});

test("a measurement is refused when the files changed but are not committed", () => {
  freezeStand(repo);
  put("engine/ab/select.ts", "tampered\n");
  expect(checkFreeze(repo, "control")).toMatchObject({ ok: false });
});

test("calibration is refused after the freeze and control before it", () => {
  expect(checkFreeze(repo, "control")).toMatchObject({ ok: false });
  freezeStand(repo);
  const result = checkFreeze(repo, "calibration");
  expect(result).toMatchObject({ ok: false });
  if (!result.ok) expect(result.error).toContain("calibration");
});
