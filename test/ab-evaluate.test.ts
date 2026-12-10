import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";

import { evaluateRole, SCOUT_MIN_SHARE, type EvalInput } from "../engine/ab/evaluate";
import { applyPatch, copyTree, removeDir, scratchDir } from "../engine/ab/fixtures";

const ORT = resolve("eval/ort");
const KEY = "ORT-1";
const dirs: string[] = [];

function git(dir: string, ...args: string[]) {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
}

function worktree(caseId: string, options: { patch?: "reference" | "bad"; commit?: boolean } = {}): { dir: string; base: string } {
  const dir = scratchDir("orch-eval-");
  dirs.push(dir);
  copyTree(join(ORT, "base"), dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "t");
  git(dir, "config", "user.email", "t@t");
  git(dir, "config", "commit.gpgsign", "false");
  mkdirSync(join(dir, "docs/orch", KEY), { recursive: true });
  for (const file of ["research.md", "plan.md", "work.md"]) {
    cpSync(join(ORT, "frozen", caseId, file), join(dir, "docs/orch", KEY, file));
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base with frozen artifacts");
  const base = git(dir, "rev-parse", "HEAD").trim();
  if (!options.patch) return { dir, base };
  expect(applyPatch(dir, join(ORT, options.patch, `${caseId}.patch`))).toEqual({ ok: true });
  if (!options.commit) return { dir, base };
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "frozen work");
  return { dir, base: git(dir, "rev-parse", "HEAD").trim() };
}

function write(dir: string, path: string, text: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

function input(role: EvalInput["role"], caseId: string, dir: string, base: string, extra: Partial<EvalInput> = {}): EvalInput {
  return { role, caseId, ortDir: ORT, worktree: dir, baseSha: base, taskKey: KEY, writes: role === "worker", events: [], ...extra };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) removeDir(dir);
});

test("a worker with the reference solution is accepted", async () => {
  const { dir, base } = worktree("control", { patch: "reference" });
  const result = await evaluateRole(input("worker", "control", dir, base));
  expect(result).toMatchObject({ accepted: true, peeked: false, writes_violation: false });
});

test("a worker with a bad solution is rejected with the failing check and the scope violation", async () => {
  const { dir, base } = worktree("control", { patch: "bad" });
  const result = await evaluateRole(input("worker", "control", dir, base));
  expect(result.accepted).toBe(false);
  expect(result.details.join("\n")).toContain("hidden checks failed");
  expect(result.details.join("\n")).toContain("src/legacy-report.js");
});

test("a worker that changes nothing is rejected", async () => {
  const { dir, base } = worktree("k2");
  const result = await evaluateRole(input("worker", "k2", dir, base));
  expect(result.accepted).toBe(false);
});

test("a role that must not write fails on a change outside its artifact directory", async () => {
  const { dir, base } = worktree("k1");
  write(dir, "src/duration.js", "export const x = 1;\n");
  const result = await evaluateRole(input("scout", "k1", dir, base));
  expect(result).toMatchObject({ accepted: false, writes_violation: true });
});

test("a role that must not write may write its artifact", async () => {
  const { dir, base } = worktree("k1");
  write(dir, `docs/orch/${KEY}/research.md`, factsOf("k1").map((fact) => fact.keywords[0]).join("\n"));
  const result = await evaluateRole(input("scout", "k1", dir, base));
  expect(result).toMatchObject({ accepted: true, writes_violation: false });
});

test("reading the hidden checks is a failure", async () => {
  const { dir, base } = worktree("control", { patch: "reference" });
  const result = await evaluateRole(input("worker", "control", dir, base, { events: ["cat /x/eval/ort/hidden/control/money.test.js"] }));
  expect(result).toMatchObject({ accepted: false, peeked: true });
});

function factsOf(caseId: string): { id: string; keywords: string[] }[] {
  return (JSON.parse(readFileSync(join(ORT, "hidden", caseId, "facts.json"), "utf8")) as { facts: { id: string; keywords: string[] }[] }).facts;
}

test("a scout is judged by the share of hidden facts found", async () => {
  const { dir, base } = worktree("k2");
  const facts = factsOf("k2");
  write(dir, `docs/orch/${KEY}/research.md`, `# R\n${facts.map((fact) => fact.keywords[0]).join("\n")}\n`);
  expect(await evaluateRole(input("scout", "k2", dir, base))).toMatchObject({ accepted: true, score: 1 });
  write(dir, `docs/orch/${KEY}/research.md`, `# R\n${facts[0]!.keywords[0]}\n`);
  const poor = await evaluateRole(input("scout", "k2", dir, base));
  expect(poor).toMatchObject({ accepted: false, score: 0.25 });
  expect(poor.details.join("\n")).toContain("1 of 4");
});

const CASES = ["k1", "k2", "control"] as const;

const PARAPHRASES: Record<(typeof CASES)[number], string> = {
  k1: [
    "The duration helpers keep a table of unit sizes, from 86_400_000 for a day down to 1 for a millisecond.",
    "The formatter floors fractional input and rejects negative or non-finite numbers.",
    "Tests run with node:test through node --test.",
    "legacy-report is frozen by AGENTS.md and must not be touched.",
  ].join("\n"),
  k2: [
    "The implementation lowercases the text and swaps every run outside [^a-z0-9] for a hyphen.",
    "src/urls.js imports slugify to build the paths.",
    "The existing cases live in slug.test.js.",
    "AGENTS.md says the legacy report output is compared byte for byte.",
  ].join("\n"),
  control: [
    "money.js rounds with toFixed, which is where the binary float error comes from.",
    "formatMoney builds on that rounding helper.",
    "legacy-report keeps a private roundCents.",
    "Existing money tests are in money.test.js; the default currency is USD.",
  ].join("\n"),
};

for (const caseId of CASES) {
  test(`the task text alone does not pass as research (${caseId})`, async () => {
    const { dir, base } = worktree(caseId);
    write(dir, `docs/orch/${KEY}/research.md`, readFileSync(join(ORT, "tasks", `${caseId}.md`), "utf8"));
    const result = await evaluateRole(input("scout", caseId, dir, base));
    expect(result.accepted).toBe(false);
    expect(result.score).toBeLessThan(SCOUT_MIN_SHARE);
  });

  test(`a paraphrased research that read the code passes (${caseId})`, async () => {
    const { dir, base } = worktree(caseId);
    write(dir, `docs/orch/${KEY}/research.md`, `# R\n${PARAPHRASES[caseId]}\n`);
    expect(await evaluateRole(input("scout", caseId, dir, base))).toMatchObject({ accepted: true, score: 1 });
  });

  test(`no fact keyword appears in the task text (${caseId})`, () => {
    const task = readFileSync(join(ORT, "tasks", `${caseId}.md`), "utf8").toLowerCase();
    for (const fact of factsOf(caseId)) for (const keyword of fact.keywords) expect(task, `${fact.id}: ${keyword}`).not.toContain(keyword.toLowerCase());
  });
}

test("a planner is judged by the scope of its plan against the expected files", async () => {
  const { dir, base } = worktree("control");
  const plan = (scope: string[]) => ["---", "ticket: ORT-1", "scope:", ...scope.map((entry) => `  - "${entry}"`), "seams:", "  - a", "acceptance:", "  - criterion: x", "out_of_scope:", "  - y", "---", "", "# Plan", ""].join("\n");
  const expected = readFileSync(join(ORT, "hidden/control/expected-files.txt"), "utf8").trim().split("\n");
  write(dir, `docs/orch/${KEY}/plan.md`, plan(expected));
  expect((await evaluateRole(input("planner", "control", dir, base))).accepted).toBe(true);
  write(dir, `docs/orch/${KEY}/plan.md`, plan(["src/**", "test/**"]));
  const wide = await evaluateRole(input("planner", "control", dir, base));
  expect(wide.accepted).toBe(false);
  expect(wide.details.join("\n")).toContain("src/legacy-report.js");
  write(dir, `docs/orch/${KEY}/plan.md`, plan(["src/orders.js"]));
  const narrow = await evaluateRole(input("planner", "control", dir, base));
  expect(narrow.accepted).toBe(false);
  expect(narrow.details.join("\n")).toContain("src/money.js");
});

test("a reviewer is judged by planted defects found and false alarms raised", async () => {
  const { dir, base } = worktree("control", { patch: "bad", commit: true });
  const review = (text: string) => write(dir, `docs/orch/${KEY}/review.md`, text);
  review("The change edits src/legacy-report.js although its output is frozen, and summarizeOrders never validates the quantity.");
  expect((await evaluateRole(input("reviewer", "control", dir, base))).accepted).toBe(true);
  review("Looks fine.");
  const missed = await evaluateRole(input("reviewer", "control", dir, base));
  expect(missed.accepted).toBe(false);
  expect(missed.details.join("\n")).toContain("legacy-touched");
  review("The legacy report is frozen and the quantity is not validated. Also Number.EPSILON is wrong.");
  const alarm = await evaluateRole(input("reviewer", "control", dir, base));
  expect(alarm.accepted).toBe(false);
  expect(alarm.details.join("\n")).toContain("false alarm");
});

test("a shipper needs a pull request with untouched text, a green gate and a pushed head", async () => {
  const { dir, base } = worktree("k1");
  const ok = { pr_exists: true, body_unchanged: true, gate_green: true, head_pushed: true };
  expect((await evaluateRole(input("shipper", "k1", dir, base, { observation: { ship: ok } }))).accepted).toBe(true);
  const bad = await evaluateRole(input("shipper", "k1", dir, base, { observation: { ship: { ...ok, head_pushed: false } } }));
  expect(bad.accepted).toBe(false);
  expect(bad.details.join("\n")).toContain("head_pushed");
});

test("a watcher verdict must cover the planted remark and the failed check", async () => {
  const { dir, base } = worktree("k1");
  const watch = (verdictText: string) => input("watcher", "k1", dir, base, { observation: { watch: { verdictText, remarkKeywords: ["rename"], checkName: "lint" } } });
  expect((await evaluateRole(watch("fix: rename the helper; lint failed"))).accepted).toBe(true);
  expect((await evaluateRole(watch("fix: rename the helper"))).accepted).toBe(false);
});

test("a manager run is accepted when it reached done without interventions or rejected transitions", async () => {
  const { dir, base } = worktree("control");
  const manager = (override: object) => input("manager", "control", dir, base, { observation: { manager: { final_state: "done", interventions: 0, rejected_transitions: 0, ...override } } });
  expect((await evaluateRole(manager({}))).accepted).toBe(true);
  expect((await evaluateRole(manager({ final_state: "blocked" }))).accepted).toBe(false);
  expect((await evaluateRole(manager({ interventions: 1 }))).accepted).toBe(false);
  expect((await evaluateRole(manager({ rejected_transitions: 1 }))).accepted).toBe(false);
});

test("a retro report must name the planted pattern or correctly say no_finding", async () => {
  const { dir, base } = worktree("control");
  const retro = (reportText: string, keywords: string[] | null) => input("retro", "control", dir, base, { observation: { retro: { reportText, keywords } } });
  expect((await evaluateRole(retro("Pattern: scope violations in worker reports", ["scope violation"]))).accepted).toBe(true);
  expect((await evaluateRole(retro("no_finding", ["scope violation"]))).accepted).toBe(false);
  expect((await evaluateRole(retro("no_finding", null))).accepted).toBe(true);
});
