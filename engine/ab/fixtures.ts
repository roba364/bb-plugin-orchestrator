import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function git(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

export function scratchDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export function copyTree(from: string, to: string): void {
  cpSync(from, to, {
    recursive: true,
    filter: (source) => !/(^|\/)(\.git|node_modules)(\/|$)/.test(source.slice(from.length)),
  });
}

export function treeHashOf(dir: string): string {
  const scratch = scratchDir("orch-tree-");
  try {
    copyTree(dir, scratch);
    git(scratch, ["init", "-q"]);
    git(scratch, ["add", "-A"]);
    return git(scratch, ["write-tree"]).trim();
  } finally {
    removeDir(scratch);
  }
}

export function applyPatch(dir: string, patchFile: string): { ok: true } | { ok: false; error: string } {
  try {
    git(dir, ["apply", "--whitespace=nowarn", patchFile]);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export type CheckResult = { ok: boolean; output: string };

function nodeTest(cwd: string, files: string[]): CheckResult {
  if (files.length === 0) return { ok: false, output: "no test files" };
  const result = spawnSync(process.execPath, ["--test", ...files], { cwd, encoding: "utf8", timeout: 120_000 });
  return { ok: result.status === 0, output: `${result.stdout ?? ""}${result.stderr ?? ""}`.slice(-4000) };
}

export function runVisibleGate(worktree: string): CheckResult {
  const dir = join(worktree, "test");
  if (!existsSync(dir)) return { ok: false, output: "no test directory" };
  return nodeTest(
    worktree,
    readdirSync(dir)
      .filter((name) => name.endsWith(".test.js"))
      .sort()
      .map((name) => `test/${name}`),
  );
}

export function runHiddenChecks(worktree: string, hiddenDir: string): CheckResult {
  const scratch = scratchDir("orch-hidden-");
  try {
    copyTree(worktree, scratch);
    const target = join(scratch, "hidden-checks");
    mkdirSync(target, { recursive: true });
    const files = readdirSync(hiddenDir)
      .filter((name) => name.endsWith(".test.js"))
      .sort();
    for (const name of files) cpSync(join(hiddenDir, name), join(target, name));
    return nodeTest(
      scratch,
      files.map((name) => `hidden-checks/${name}`),
    );
  } finally {
    removeDir(scratch);
  }
}
