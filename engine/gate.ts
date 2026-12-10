import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

import type { EngineContext } from "./context";
import { headOf } from "./scope";
import { dirtyPaths } from "./ship-check";
import type { GateRow, RunRow } from "./store/runs";

export type GateLimits = { waitMs: number; timeoutMs: number };

const DEFAULT_LIMITS: GateLimits = { waitMs: 50_000, timeoutMs: 30 * 60_000 };

const KILL_GRACE_MS = 500;

export function gateLimits(): GateLimits {
  return DEFAULT_LIMITS;
}

const TAIL_BYTES = 8 * 1024;

const inflight = new Map<string, Promise<void>>();

export type GateAnswer = {
  state: GateRow["state"];
  gateId: string;
  head: string;
  exitCode: number | null;
  tail: string;
  reused?: boolean;
};

export type GateResult = { ok: true; gate: GateAnswer } | { ok: false; message: string };

function answer(row: GateRow, reused = false): GateAnswer {
  return {
    state: row.state,
    gateId: row.id,
    head: row.head,
    exitCode: row.exit_code,
    tail: row.tail ?? "",
    ...(reused ? { reused: true } : {}),
  };
}

function launch(context: EngineContext, run: RunRow, gate: GateRow, cwd: string, limits: GateLimits): Promise<void> {
  const { store } = context;
  return new Promise<void>((resolve) => {
    let tail = "";
    let timedOut = false;
    let settled = false;
    const keep = (chunk: Buffer) => {
      tail = (tail + chunk.toString("utf8")).slice(-TAIL_BYTES);
    };
    const child = spawn("sh", ["-c", gate.command], { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
      setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        settle(null, `timeout after ${limits.timeoutMs} ms`);
      }, KILL_GRACE_MS);
    }, limits.timeoutMs);
    const settle = (code: number | null, extra: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const text = extra ? `${tail}\n${extra}`.slice(-TAIL_BYTES) : tail;
      const green = code === 0 && !timedOut;
      try {
        if (store.finishGate(gate.id, green ? "green" : "red", code, text)) {
          store.recordEvent(run.id, "gate_finished", {
            gateId: gate.id,
            head: gate.head,
            state: green ? "green" : "red",
            exitCode: code,
          });
        }
      } catch (error) {
        try {
          store.recordEvent(run.id, "gate_finish_failed", { gateId: gate.id, error: String(error) });
        } catch {
          context.bb.log.error(`gate ${gate.id} could not be recorded: ${String(error)}`);
        }
      }
      resolve();
    };
    child.on("error", (error) => settle(null, error.message));
    child.on("close", (code) => settle(code, timedOut ? `timeout after ${limits.timeoutMs} ms` : ""));
  });
}

async function waitFor(context: EngineContext, gateId: string, limits: GateLimits): Promise<GateRow> {
  const pending = inflight.get(gateId);
  if (pending) {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      pending,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, limits.waitMs);
      }),
    ]);
    clearTimeout(timer);
  }
  return context.store.getGate(gateId)!;
}

export async function runGate(
  context: EngineContext,
  run: RunRow,
  cwd: string,
  command: string | undefined,
  limits: GateLimits,
): Promise<GateResult> {
  const { store } = context;
  const running = store.runningGate(run.id);
  if (command === undefined) {
    if (running) return { ok: true, gate: answer(await waitFor(context, running.id, limits)) };
    const latest = store.latestGate(run.id);
    if (!latest) return { ok: false, message: "no gate has run yet; call orch_gate with the check command of the repository" };
    return { ok: true, gate: answer(latest) };
  }
  const trimmed = command.trim();
  if (trimmed.length === 0) return { ok: false, message: "the gate command is empty" };
  const head = await headOf(cwd);
  if (!head) return { ok: false, message: "cannot read HEAD of the worktree" };
  if (running) {
    if (running.command === trimmed && running.head === head) {
      return { ok: true, gate: answer(await waitFor(context, running.id, limits)) };
    }
    return {
      ok: false,
      message: `a gate is already running (${running.command} on ${running.head.slice(0, 7)}); poll it with orch_gate without a command`,
    };
  }
  const pinned = store.pinnedGate(run.id)?.command;
  if (pinned !== undefined && pinned !== trimmed) {
    return {
      ok: false,
      message: `the gate command of this run is fixed by its first gate: ${pinned}; run that command (you sent ${trimmed})`,
    };
  }
  const green = store.gateFor(run.id, head, trimmed);
  if (green) return { ok: true, gate: answer(green, true) };
  let dirty: string[];
  try {
    dirty = await dirtyPaths(cwd, run.task_key);
  } catch (error) {
    return { ok: false, message: `cannot read the git status: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (dirty.length > 0) {
    return {
      ok: false,
      message: `the tree is not clean, so a gate would prove nothing about the commit you push; commit or remove:\n${dirty.join("\n")}`,
    };
  }
  const gate: GateRow = {
    id: randomUUID(),
    run_id: run.id,
    head,
    command: trimmed,
    state: "running",
    exit_code: null,
    tail: null,
    started_at: Date.now(),
    ended_at: null,
  };
  if (!store.startGate({ id: gate.id, runId: run.id, head, command: trimmed })) {
    return { ok: false, message: "a gate is already running; poll it with orch_gate without a command" };
  }
  store.recordEvent(run.id, "gate_started", { gateId: gate.id, head, command: trimmed });
  const promise = launch(context, run, gate, cwd, limits).finally(() => inflight.delete(gate.id));
  inflight.set(gate.id, promise);
  return { ok: true, gate: answer(await waitFor(context, gate.id, limits)) };
}
