import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ root: "" }));

vi.mock("../engine/profiles/root", () => ({ pluginRoot: () => state.root }));

import { activate, getRun, useEngineHarness } from "./support/engine-harness";
import { completeFixRounds, openPullRequest, startFixRound } from "./support/rounds";

useEngineHarness();

const roots: string[] = [];

function git(args: string[]) {
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: state.root, stdio: "ignore" });
}

function makeRoot() {
  state.root = mkdtempSync(join(tmpdir(), "orch-root-"));
  roots.push(state.root);
  cpSync(resolve("roles"), join(state.root, "roles"), { recursive: true });
  cpSync(resolve("profiles"), join(state.root, "profiles"), { recursive: true });
  git(["init", "-q"]);
  git(["add", "-A"]);
  git(["commit", "-qm", "base"]);
}

function editProfiles(change: (text: string) => string) {
  const path = join(state.root, "profiles/Profiles.md");
  writeFileSync(path, change(readFileSync(path, "utf8")));
  git(["add", "-A"]);
  git(["commit", "-qm", "edit"]);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("the budget is read from the profile version of the run", async () => {
  makeRoot();
  editProfiles((text) => text.replace(/^ {4}fix_push_budget: 3$/gm, "    fix_push_budget: 1"));
  const harness = await activate();
  const { runId, watcher } = await openPullRequest(harness);
  editProfiles((text) => text.replace(/^ {4}fix_push_budget: 1$/gm, "    fix_push_budget: 5"));
  expect((await getRun(harness, runId)).fixPushes).toEqual({ used: 0, max: 1 });
  const last = await completeFixRounds(harness, runId, watcher, 1);
  const refused = await startFixRound(harness, runId, last);
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("fix-push budget 1 spent");
});

test("a chain without the key has no budget and keeps max_rework", async () => {
  makeRoot();
  editProfiles((text) => text.replace(/^ {4}fix_push_budget: 3\n/gm, ""));
  const harness = await activate();
  const { runId, watcher } = await openPullRequest(harness);
  expect((await getRun(harness, runId)).fixPushes).toEqual({ used: 0, max: null });
  const last = await completeFixRounds(harness, runId, watcher, 3);
  const refused = await startFixRound(harness, runId, last);
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("passed 3 reworks");
  const run = await getRun(harness, runId);
  expect(run.status).toBe("blocked");
  expect(run.events.some((event: { kind: string }) => event.kind === "fix_budget_exhausted")).toBe(false);
});
