import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test } from "vitest";

import { loadProfiles, loadProfilesFromSnapshot } from "../engine/profiles/load";

const fixtures = resolve("test/fixtures/profiles");
const head = () => execFileSync("git", ["rev-parse", "HEAD"]).toString().trim();
const temps: string[] = [];

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function load(name: string) {
  return loadProfiles(join(fixtures, name));
}

function loaded(name: string) {
  const result = load(name);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result;
}

function errorsOf(name: string) {
  const result = load(name);
  if (result.ok) throw new Error("expected load errors");
  return result.errors.join("\n");
}

test("parses role frontmatter into RoleDef", () => {
  const scout = loaded("valid").roles.get("scout");
  expect(scout).toMatchObject({
    id: "scout",
    providerId: "fixture-provider",
    model: "fixture-model",
    reasoningLevel: "low",
    skills: ["fixture-skill"],
    writes: false,
    artifact: "research.md",
  });
  const verdict = scout!.verdict!;
  expect(verdict.safeParse({ status: "ok", summary: "found it" }).success).toBe(true);
  expect(
    verdict.safeParse({ status: "ok", summary: "x", open_questions: ["why"] }).success,
  ).toBe(true);
  expect(verdict.safeParse({ status: "bogus", summary: "x" }).success).toBe(false);
  expect(verdict.safeParse({ status: "ok", summary: "x", extra: 1 }).success).toBe(false);
  expect(verdict.safeParse({ status: "ok" }).success).toBe(false);
  expect(scout!.verdictSpec).toMatchObject({ status: ["ok", "not_reproducible"] });
  const manager = loaded("valid").roles.get("manager");
  expect(manager).toMatchObject({ artifact: null, verdict: null, verdictSpec: null, skills: [], writes: false });
});

test("parses Profiles.md chains", () => {
  expect(loaded("valid").chains.get("research")).toEqual({
    id: "research",
    initial: "scout",
    states: ["scout", "done", "blocked"],
    terminals: ["done", "blocked"],
    transitions: { scout: ["done", "blocked"] },
    conditions: {},
    maxRework: 3,
    fixPushBudget: null,
  });
});

test("parses fix_push_budget into the chain", () => {
  expect(loaded("budget").chains.get("research")!.fixPushBudget).toBe(2);
});

test.each(["budget-zero", "budget-negative", "budget-float", "budget-string"])(
  "rejects an invalid fix_push_budget (%s)",
  (name) => {
    expect(errorsOf(name)).toContain("fix_push_budget");
  },
);

test("keeps role body as prompt text", () => {
  expect(loaded("valid").roles.get("scout")!.body).toBe(
    "Investigate the task.\n\nWrite findings to the artifact.",
  );
});

test("rejects transition to unknown state", () => {
  const errors = errorsOf("unknown-state");
  expect(errors).toContain("unknown state");
  expect(errors).toContain("ghost");
});

test("rejects chain referencing missing role", () => {
  const errors = errorsOf("missing-role");
  expect(errors).toContain("missing role");
  expect(errors).toContain("reviewer");
});

test("rejects missing max_rework", () => {
  expect(errorsOf("no-max-rework")).toContain("max_rework");
});

test("rejects verdict schema without a summary field", () => {
  expect(errorsOf("no-summary")).toContain("summary");
});

test("version is the git SHA of the repo", () => {
  expect(loaded("valid").version).toBe(head());
});

test("fails when the profiles root is not in a git repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "orch-profiles-"));
  temps.push(dir);
  cpSync(join(fixtures, "valid"), dir, { recursive: true });
  const result = loadProfiles(dir);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.errors.join("\n")).toContain("profile version unavailable");
});

test("shipped profiles load without errors", () => {
  const result = loadProfiles(resolve("."));
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect([...result.roles.keys()].sort()).toEqual(["manager", "planner", "retro", "reviewer", "scout", "shipper", "watcher", "worker"]);
  const research = result.chains.get("research")!;
  expect(research.states).toEqual(["scout", "done", "blocked"]);
  expect(research.states).not.toContain("manager");
});

test("parses a transition with a when condition into conditions", () => {
  const flow = loaded("when-ok").chains.get("flow")!;
  expect(flow.transitions.worker).toEqual(["done", "scout", "blocked"]);
  expect(flow.conditions).toEqual({ "worker>scout": "plan_invalid" });
});

test("rejects a when status the role cannot report", () => {
  const errors = errorsOf("when-unknown-status");
  expect(errors).toContain('chain "flow": transition worker>scout: status "bogus" is not a verdict status of role "worker"');
});

test("rejects a duplicate transition target", () => {
  expect(errorsOf("when-duplicate")).toContain("duplicate transition");
});

test("a snapshot loads to the same roles and chains and ignores later edits", () => {
  const dir = mkdtempSync(join(tmpdir(), "orch-snapshot-"));
  temps.push(dir);
  cpSync(join(fixtures, "when-ok"), dir, { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: dir });
  execFileSync("git", ["add", "-A"], { cwd: dir });
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "x"], { cwd: dir });
  const first = loadProfiles(dir);
  if (!first.ok) throw new Error(first.errors.join("\n"));
  const edited = join(dir, "roles/worker.md");
  writeFileSync(edited, readFileSync(edited, "utf8").replace("fixture-model", "other-model"));
  writeFileSync(join(dir, "profiles/Profiles.md"), "broken");
  const again = loadProfilesFromSnapshot(first.files, first.version);
  if (!again.ok) throw new Error(again.errors.join("\n"));
  const plain = (roles: typeof first.roles) =>
    [...roles.entries()].map(([id, role]) => [id, { ...role, verdict: null }]);
  expect(plain(again.roles)).toEqual(plain(first.roles));
  expect(again.chains).toEqual(first.chains);
  expect(again.version).toBe(first.version);
  expect(again.roles.get("worker")!.model).toBe("fixture-model");
  expect(loadProfilesFromSnapshot({ profiles: "x", roles: {} }, "v").ok).toBe(false);
});

test("long_lived defaults to false and is read from the frontmatter", () => {
  expect(loaded("valid").roles.get("scout")!.longLived).toBe(false);
  expect(loaded("valid").roles.get("manager")!.longLived).toBe(false);
  expect(loaded("long-lived").roles.get("scout")!.longLived).toBe(true);
});

test("rejects a long_lived that is not a boolean", () => {
  const errors = errorsOf("long-lived-bad");
  expect(errors).toContain("roles/scout.md");
  expect(errors).toContain("long_lived");
});
