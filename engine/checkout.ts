import type { PluginAgentToolResult } from "@get-bb/plugin-sdk";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";

import { blockRun } from "./block";
import type { EngineContext } from "./context";
import type { ManagerRow } from "./store/runs";

const run = promisify(execFile);
const LISTED_PATHS = 20;

export type CheckoutInspection =
  | { ok: true }
  | { ok: false; kind: "dirty"; files: string[]; headChanged: boolean; sig: string }
  | { ok: false; kind: "unverifiable"; message: string };

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function git(dir: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["-C", dir, ...args], {
    encoding: "utf8",
    timeout: 30_000,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
  return stdout;
}

export async function currentRef(dir: string): Promise<string | null> {
  try {
    const out = (await git(dir, ["rev-parse", "--symbolic-full-name", "HEAD"])).trim();
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

function statusPaths(output: string): string[] {
  const tokens = output.split("\0");
  const paths = new Set<string>();
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token.length === 0) continue;
    if (token.length < 4 || token[2] !== " ") throw new Error(`unreadable git status entry ${JSON.stringify(token)}`);
    paths.add(token.slice(3));
    if (token[0] === "R" || token[0] === "C" || token[1] === "R" || token[1] === "C") index += 1;
  }
  return [...paths].sort();
}

export async function inspectManagerCheckout(
  context: EngineContext,
  manager: ManagerRow,
): Promise<CheckoutInspection> {
  if (!manager.checkout_env_id || !manager.checkout_base_sha || !manager.checkout_base_ref) {
    return {
      ok: false,
      kind: "unverifiable",
      message: "this Manager has no recorded checkout, so its checkout cannot be verified; start a new Manager",
    };
  }
  let path: string | null;
  try {
    const environment = await context.bb.sdk.environments.get({ environmentId: manager.checkout_env_id });
    path = environment.status === "ready" ? (environment.path ?? null) : null;
  } catch (error) {
    return { ok: false, kind: "unverifiable", message: `the Manager checkout cannot be read: ${reasonOf(error)}` };
  }
  if (!path) {
    return { ok: false, kind: "unverifiable", message: "the Manager checkout environment has no usable path" };
  }
  try {
    const files = statusPaths(await git(path, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]));
    const head = (await git(path, ["rev-parse", "HEAD"])).trim();
    if (!head) throw new Error("HEAD is unreadable");
    const ref = await currentRef(path);
    if (!ref) throw new Error("the current branch is unreadable");
    const headChanged = head !== manager.checkout_base_sha || ref !== manager.checkout_base_ref;
    if (files.length === 0 && !headChanged) return { ok: true };
    const sig = createHash("sha256").update(JSON.stringify({ files, head, ref })).digest("hex");
    return { ok: false, kind: "dirty", files, headChanged, sig };
  } catch (error) {
    return { ok: false, kind: "unverifiable", message: `git failed in the Manager checkout: ${reasonOf(error)}` };
  }
}

function refusal(text: string): PluginAgentToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

function describeDirty(files: string[], headChanged: boolean): string {
  const shown = files.slice(0, LISTED_PATHS).join(", ");
  const more = files.length > LISTED_PATHS ? ` and ${files.length - LISTED_PATHS} more` : "";
  const parts = [files.length > 0 ? `${shown}${more}` : null, headChanged ? "HEAD or the branch moved from the base" : null];
  return parts.filter(Boolean).join("; ");
}

export async function enforceManagerCheckout(
  context: EngineContext,
  threadId: string,
): Promise<PluginAgentToolResult | null> {
  const { store } = context;
  const manager = store.getActingManager(threadId);
  if (!manager) return null;
  const active = store.activeRunForManager(threadId);
  const inspection = await inspectManagerCheckout(context, manager);
  if (inspection.ok) {
    if (manager.dirty_sig !== null) store.setDirtySig(threadId, null);
    return null;
  }
  if (inspection.kind === "unverifiable") {
    if (active) store.recordEvent(active.id, "manager_check_failed", { reason: inspection.message });
    return refusal(`could not verify the Manager checkout: ${inspection.message}; nothing was changed, try again`);
  }
  const detail = describeDirty(inspection.files, inspection.headChanged);
  const reason = `the Manager checkout was changed (${detail}); the Manager must not edit files or commit`;
  const fresh = manager.dirty_sig !== inspection.sig;
  if (active) {
    if (fresh) {
      store.setDirtySig(threadId, inspection.sig);
      store.recordEvent(active.id, "manager_checkout_dirty", {
        files: inspection.files,
        headChanged: inspection.headChanged,
      });
    }
    await blockRun(context, active, reason, "manager");
    return refusal(`run blocked: ${reason}; the user was notified`);
  }
  if (fresh) {
    try {
      await context.needsYou({
        task: manager.task_key,
        question: `The Manager checkout of ${manager.task_key} was changed (${detail}); remove the changes in ${manager.checkout_env_id ?? "its checkout"} and start again`,
        taskKey: manager.task_key,
        threadId: manager.thread_id,
        projectId: manager.project_id,
      });
      store.setDirtySig(threadId, inspection.sig);
    } catch {
      return refusal(`${reason}; raising the Needs you card failed`);
    }
  }
  return refusal(`${reason}; the user was notified`);
}
