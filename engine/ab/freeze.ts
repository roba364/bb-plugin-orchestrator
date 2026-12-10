import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const FREEZE_FILE = "eval/freeze.json";

export const FROZEN_PATHS = {
  rubric: "eval/rubric",
  cases: "eval/ort",
  candidates: "eval/candidates.yaml",
  select: "engine/ab/select.ts",
  evaluate: "engine/ab/evaluate.ts",
  prices: "eval/prices.yaml",
} as const;

export type FreezeHashes = Record<keyof typeof FROZEN_PATHS, string>;
export type CaseKind = "calibration" | "control";

function listFiles(root: string, relative: string): string[] {
  const full = join(root, relative);
  if (!existsSync(full)) return [];
  if (!statSync(full).isDirectory()) return [relative];
  const out: string[] = [];
  for (const entry of readdirSync(full).sort()) out.push(...listFiles(root, `${relative}/${entry}`));
  return out;
}

export function hashPath(root: string, relative: string): string {
  const hash = createHash("sha256");
  for (const file of listFiles(root, relative)) {
    hash.update(`${file}\0`);
    hash.update(readFileSync(join(root, file)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function currentHashes(root: string): FreezeHashes {
  const entries = Object.entries(FROZEN_PATHS).map(([name, path]) => [name, hashPath(root, path)] as const);
  return Object.fromEntries(entries) as FreezeHashes;
}

function git(root: string, args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function tryGit(root: string, args: string[]): string | null {
  try {
    return git(root, args).trim();
  } catch {
    return null;
  }
}

export function freezeCommitOf(root: string): string | null {
  const commit = tryGit(root, ["log", "-1", "--format=%H", "--", FREEZE_FILE]);
  return commit ? commit : null;
}

export function freezeStand(root: string): { ok: true; commit: string; hashes: FreezeHashes } | { ok: false; error: string } {
  if (freezeCommitOf(root)) return { ok: false, error: "the stand is already frozen" };
  const status = tryGit(root, ["status", "--porcelain"]);
  if (status === null) return { ok: false, error: "not a git repository" };
  if (status !== "") return { ok: false, error: "the working tree is not clean: commit or stash the changes before freezing" };
  const hashes = currentHashes(root);
  writeFileSync(join(root, FREEZE_FILE), `${JSON.stringify(hashes, null, 2)}\n`);
  try {
    git(root, ["add", FREEZE_FILE]);
    git(root, ["commit", "-q", "-m", "eval: freeze the A/B criteria (ORCH-13)"]);
  } catch (error) {
    return { ok: false, error: `could not commit the freeze: ${error instanceof Error ? error.message : String(error)}` };
  }
  return { ok: true, commit: git(root, ["rev-parse", "HEAD"]).trim(), hashes };
}

export type FreezeCheck = { ok: true; freezeCommit: string | null } | { ok: false; error: string };

export function checkFreeze(root: string, kind: CaseKind): FreezeCheck {
  const commit = freezeCommitOf(root);
  if (kind === "calibration") {
    return commit ? { ok: false, error: "calibration measurements are refused after the freeze" } : { ok: true, freezeCommit: null };
  }
  if (!commit) return { ok: false, error: "no freeze commit: run `ab freeze` before measuring the control case" };
  if (tryGit(root, ["merge-base", "--is-ancestor", commit, "HEAD"]) === null) {
    return { ok: false, error: `the freeze commit ${commit} is not an ancestor of HEAD` };
  }
  let frozen: Partial<FreezeHashes>;
  try {
    frozen = JSON.parse(git(root, ["show", `${commit}:${FREEZE_FILE}`])) as Partial<FreezeHashes>;
  } catch {
    return { ok: false, error: "eval/freeze.json of the freeze commit is unreadable" };
  }
  const now = currentHashes(root);
  const changed = (Object.keys(FROZEN_PATHS) as (keyof FreezeHashes)[]).filter((name) => frozen[name] !== now[name]);
  if (changed.length > 0) {
    return { ok: false, error: `${changed.join(", ")} changed after the freeze commit ${commit}; a measurement needs the frozen criteria` };
  }
  return { ok: true, freezeCommit: commit };
}
