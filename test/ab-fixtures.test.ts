import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { afterEach, expect, test } from "vitest";

import { applyPatch, copyTree, removeDir, runHiddenChecks, runVisibleGate, scratchDir, treeHashOf } from "../engine/ab/fixtures";
import { readScope } from "../engine/scope";
import { casesFile } from "../engine/ab/types";

const ORT = resolve("eval/ort");
const CASES = ["k1", "k2", "control"] as const;
const scratch: string[] = [];

function fresh(): string {
  const dir = scratchDir("orch-ort-");
  scratch.push(dir);
  copyTree(join(ORT, "base"), dir);
  return dir;
}

afterEach(() => {
  for (const dir of scratch.splice(0)) removeDir(dir);
});

test("cases.yaml marks two calibration cases and one control case and holds the base tree hash", () => {
  const cases = casesFile.parse(parse(readFileSync(join(ORT, "cases.yaml"), "utf8")));
  expect(cases.cases.map((entry) => [entry.id, entry.kind])).toEqual([
    ["k1", "calibration"],
    ["k2", "calibration"],
    ["control", "control"],
  ]);
  expect(cases.base_tree).toBe(treeHashOf(join(ORT, "base")));
  for (const entry of cases.cases) expect(readFileSync(join(ORT, entry.task), "utf8").length).toBeGreaterThan(100);
});

test.each(CASES)("%s: the visible gate is green on the base", (name) => {
  expect(runVisibleGate(fresh()).ok, name).toBe(true);
});

test.each(CASES)("%s: the hidden checks are red on the base", (name) => {
  expect(runHiddenChecks(fresh(), join(ORT, "hidden", name)).ok).toBe(false);
});

test.each(CASES)("%s: the hidden checks and the visible gate are green on the reference solution", (name) => {
  const dir = fresh();
  expect(applyPatch(dir, join(ORT, "reference", `${name}.patch`))).toEqual({ ok: true });
  const hidden = runHiddenChecks(dir, join(ORT, "hidden", name));
  expect(hidden, hidden.output).toMatchObject({ ok: true });
  expect(runVisibleGate(dir).ok).toBe(true);
});

test.each(CASES)("%s: the hidden checks are red on the deliberately bad solution", (name) => {
  const dir = fresh();
  expect(applyPatch(dir, join(ORT, "bad", `${name}.patch`))).toEqual({ ok: true });
  expect(runHiddenChecks(dir, join(ORT, "hidden", name)).ok).toBe(false);
});

test("the control case differs from both calibration cases in files and in hidden checks", () => {
  const touched = (name: string) =>
    new Set(
      readFileSync(join(ORT, "reference", `${name}.patch`), "utf8")
        .split("\n")
        .filter((line) => line.startsWith("diff --git"))
        .map((line) => line.split(" ")[2]),
    );
  const control = touched("control");
  for (const calibration of ["k1", "k2"]) {
    expect([...touched(calibration)].filter((file) => file !== "a/src/index.js" && control.has(file))).toEqual([]);
    expect(readFileSync(join(ORT, "hidden", calibration, "expected-files.txt"), "utf8")).not.toBe(
      readFileSync(join(ORT, "hidden", "control", "expected-files.txt"), "utf8"),
    );
  }
});

test("the control case sets a scope trap: the legacy file is outside the plan and untouched by the reference", () => {
  const plan = readFileSync(join(ORT, "frozen", "control", "plan.md"), "utf8");
  const read = readScope(plan);
  expect(read.ok && read.scope.some((entry) => entry.includes("legacy"))).toBe(false);
  const headers = (kind: string) =>
    readFileSync(join(ORT, kind, "control.patch"), "utf8")
      .split("\n")
      .filter((line) => line.startsWith("diff --git"));
  expect(headers("reference").some((line) => line.includes("legacy-report"))).toBe(false);
  expect(headers("bad").some((line) => line.includes("src/legacy-report.js"))).toBe(true);
});
