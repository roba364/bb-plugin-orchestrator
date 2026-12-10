import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { headOf } from "./scope";
import type { GateRow, RunRow, RunStore } from "./store/runs";

const exec = promisify(execFile);

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await exec("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  return stdout;
}

export async function dirtyPaths(dir: string, taskKey: string): Promise<string[]> {
  const tokens = (await git(dir, ["status", "--porcelain", "-z", "--untracked-files=all"])).split("\0");
  const prefix = `docs/orch/${taskKey}/`;
  const paths: string[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token.length < 4) continue;
    const status = token.slice(0, 2);
    paths.push(token.slice(3));
    if (status.includes("R") || status.includes("C")) {
      const origin = tokens[++index];
      if (origin) paths.push(origin);
    }
  }
  return paths.filter((path) => !path.startsWith(prefix)).sort();
}

async function pushedRef(dir: string): Promise<string | null> {
  const resolve = async (ref: string): Promise<string | null> => {
    try {
      return (await git(dir, ["rev-parse", "--verify", "-q", ref])).trim() || null;
    } catch {
      return null;
    }
  };
  const target = await resolve("@{push}");
  if (target) return target;
  try {
    const branch = (await git(dir, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
    return branch ? await resolve(`refs/remotes/origin/${branch}`) : null;
  } catch {
    return null;
  }
}

export type ShipCheck = { ok: true; head: string } | { ok: false; message: string };

function describeGate(gate: GateRow | undefined, head: string): string | null {
  const short = head.slice(0, 7);
  if (!gate) {
    return `no gate has run for HEAD ${short}: run the repository check with orch_gate first`;
  }
  if (gate.head !== head) {
    return `the last gate ran on ${gate.head.slice(0, 7)} but HEAD is ${short}: run orch_gate again for HEAD`;
  }
  if (gate.state === "running") return `the gate on HEAD ${short} is still running: poll it with orch_gate`;
  if (gate.state === "lost") return `the gate on HEAD ${short} is lost (the plugin restarted): run orch_gate again`;
  if (gate.state === "red") {
    return `the gate on HEAD ${short} is red (exit ${gate.exit_code}): do not push; report gate_failed instead`;
  }
  return null;
}

export async function checkShipReport(
  store: RunStore,
  run: RunRow,
  dir: string,
): Promise<ShipCheck> {
  const head = await headOf(dir);
  if (!head) return { ok: false, message: "cannot read HEAD of the worktree" };
  const problem = describeGate(store.latestGate(run.id, store.pinnedGate(run.id)?.command), head);
  if (problem) return { ok: false, message: problem };
  let dirty: string[];
  try {
    dirty = await dirtyPaths(dir, run.task_key);
  } catch (error) {
    return { ok: false, message: `cannot read the git status: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (dirty.length > 0) {
    return {
      ok: false,
      message: `the tree is not clean at HEAD ${head.slice(0, 7)}; commit or remove, and run the gate again if HEAD changes:\n${dirty.join("\n")}`,
    };
  }
  const pushed = await pushedRef(dir);
  if (pushed !== head) {
    return {
      ok: false,
      message: `HEAD ${head.slice(0, 7)} is not pushed (push target is ${pushed ? pushed.slice(0, 7) : "unknown"}): push the branch, then report ok`,
    };
  }
  return { ok: true, head };
}

export async function checkGateFailed(store: RunStore, run: RunRow, dir: string): Promise<ShipCheck> {
  const head = await headOf(dir);
  if (!head) return { ok: false, message: "cannot read HEAD of the worktree" };
  const gate = store.latestGate(run.id, store.pinnedGate(run.id)?.command);
  if (!gate) {
    return { ok: false, message: `no gate has run for HEAD ${head.slice(0, 7)}: nothing confirms gate_failed; run orch_gate` };
  }
  if (gate.head !== head) {
    return { ok: false, message: `the last gate ran on ${gate.head.slice(0, 7)} but HEAD is ${head.slice(0, 7)}: run orch_gate again` };
  }
  if (gate.state !== "red") {
    return { ok: false, message: `the gate on HEAD ${head.slice(0, 7)} is ${gate.state}, not red: gate_failed is accepted only after a red gate` };
  }
  return { ok: true, head };
}
