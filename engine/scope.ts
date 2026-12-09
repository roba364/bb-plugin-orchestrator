import { execFile } from "node:child_process";
import { promisify } from "node:util";
import picomatch from "picomatch";

import { splitFrontmatter } from "./profiles/load";

const run = promisify(execFile);

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  return stdout;
}

export async function headOf(dir: string): Promise<string | null> {
  try {
    const out = (await git(dir, ["rev-parse", "HEAD"])).trim();
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

export type ScopeResult =
  | { ok: true }
  | { ok: false; kind: "violation"; files: string[]; scope: string[] }
  | { ok: false; kind: "plan" | "git"; message: string };

export function readScope(text: string): { ok: true; scope: string[] } | { ok: false; message: string } {
  const split = splitFrontmatter(text);
  if ("error" in split) return { ok: false, message: split.error };
  const scope = (split.data as { scope?: unknown } | null)?.scope;
  if (!Array.isArray(scope)) return { ok: false, message: "scope is missing" };
  return { ok: true, scope: scope as string[] };
}

export async function changedPaths(dir: string, base: string): Promise<string[]> {
  const paths = new Set<string>();
  const tokens = (await git(dir, ["diff", "--name-status", "-z", "-M", "--no-color", "--no-ext-diff", base, "--"])).split("\0");
  for (let index = 0; index < tokens.length; ) {
    const status = tokens[index++] ?? "";
    if (!status) continue;
    const count = status.startsWith("R") || status.startsWith("C") ? 2 : 1;
    for (let part = 0; part < count; part += 1) {
      const path = tokens[index++];
      if (path) paths.add(path);
    }
  }
  for (const path of (await git(dir, ["ls-files", "--others", "--exclude-standard", "-z"])).split("\0")) {
    if (path) paths.add(path);
  }
  return [...paths].sort();
}

export async function checkScope(input: {
  dir: string;
  base: string | null;
  planText: string;
  excluded: string[];
}): Promise<ScopeResult> {
  const read = readScope(input.planText);
  if (!read.ok) return { ok: false, kind: "plan", message: read.message };
  if (!input.base) return { ok: false, kind: "git", message: "the run has no base commit recorded" };
  let changed: string[];
  try {
    changed = await changedPaths(input.dir, input.base);
  } catch (error) {
    return { ok: false, kind: "git", message: `could not read the git changes: ${error instanceof Error ? error.message : String(error)}` };
  }
  const matches = picomatch(read.scope, { dot: true });
  const skip = new Set(input.excluded);
  const files = changed.filter((path) => !skip.has(path) && !matches(path));
  return files.length === 0 ? { ok: true } : { ok: false, kind: "violation", files, scope: read.scope };
}
