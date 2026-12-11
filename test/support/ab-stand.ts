import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

import { copyTree } from "../../engine/ab/fixtures";
import { envDir, git, managerDir, managerGit } from "./engine-harness";

export function makeStandRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "orch-stand-"));
  for (const dir of ["roles", "profiles", "skills", "eval", "engine/ab"]) {
    mkdirSync(join(root, dir), { recursive: true });
    cpSync(resolve(dir), join(root, dir), { recursive: true, filter: (source) => source !== resolve("eval/freeze.json") && relative(resolve("eval/results"), source).startsWith("..") });
  }
  const run = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
  run("init", "-q", "-b", "main");
  execFileSync("git", ["-C", root, "config", "user.name", "t"]);
  execFileSync("git", ["-C", root, "config", "user.email", "t@t"]);
  execFileSync("git", ["-C", root, "config", "commit.gpgsign", "false"]);
  run("add", "-A");
  run("commit", "-qm", "base");
  return root;
}

export function commitRoot(root: string, message = "change"): void {
  const run = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { stdio: "ignore" });
  run("add", "-A");
  run("commit", "-qm", message);
}

export function editRoot(root: string, path: string, change: (text: string) => string): void {
  const file = join(root, path);
  writeFileSync(file, change(readFileSync(file, "utf8")));
}

export function ortEnvironment(): void {
  git("rm", "-rfq", ".");
  copyTree(resolve("eval/ort/base"), envDir);
  git("add", "-A");
  git("commit", "-qm", "ort base");
  managerGit("rm", "-rfq", ".");
  copyTree(resolve("eval/ort/base"), managerDir);
  managerGit("add", "-A");
  managerGit("commit", "-qm", "ort base");
}

export function resetEnvironment(): void {
  git("reset", "-q", "--hard");
  git("clean", "-fdq");
}
