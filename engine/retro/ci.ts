import { execFile } from "node:child_process";

import type { EngineContext } from "../context";
import { parsePrUrl } from "../pr";
import type { CiRunRow, RunRow } from "../store/runs";

export const CI_BACKFILL_LIMIT = 20;
const RUN_FIELDS = "databaseId,conclusion,status,headSha,workflowName,createdAt,updatedAt";

function gh(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("gh", args, { maxBuffer: 16 * 1024 * 1024, timeout: 60_000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${(stderr || error.message).trim()}`));
      else resolve(stdout);
    });
  });
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

async function readCiRuns(prUrl: string): Promise<CiRunRow[]> {
  const { owner, repo } = parsePrUrl(prUrl);
  const view = JSON.parse(await gh(["pr", "view", prUrl, "--json", "headRefName"])) as { headRefName?: unknown };
  const branch = text(view.headRefName);
  if (!branch) throw new Error("the pull request has no head branch name");
  const listed = JSON.parse(
    await gh(["run", "list", "-R", `${owner}/${repo}`, "--branch", branch, "--event", "pull_request", "--limit", "100", "--json", RUN_FIELDS]),
  ) as unknown;
  if (!Array.isArray(listed)) throw new Error("gh run list did not return a list");
  return listed.map((entry: Record<string, unknown>) => ({
    databaseId: String(entry.databaseId),
    conclusion: text(entry.conclusion) || null,
    status: text(entry.status) ?? "",
    headSha: text(entry.headSha),
    workflowName: text(entry.workflowName),
    createdAt: text(entry.createdAt),
    updatedAt: text(entry.updatedAt),
  }));
}

const lastError = new Map<string, string>();
const inFlight = new Set<Promise<unknown>>();

export async function snapshotCi(context: Pick<EngineContext, "store">, run: RunRow): Promise<boolean> {
  const { store } = context;
  if (!run.pr_url) return false;
  try {
    const runs = await readCiRuns(run.pr_url);
    store.saveCiSnapshot(run.id, { fetchedAt: Date.now(), ok: true, error: null, runs });
    lastError.delete(run.id);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    try {
      if (store.ciSnapshot(run.id)?.ok !== 1) {
        store.saveCiSnapshot(run.id, { fetchedAt: Date.now(), ok: false, error: message, runs: [] });
      }
      if (lastError.get(run.id) !== message) {
        lastError.set(run.id, message);
        store.recordEvent(run.id, "ci_snapshot_failed", { error: message });
      }
    } catch {
      return false;
    }
    return false;
  }
}

export function launchCiSnapshot(context: Pick<EngineContext, "store">, run: RunRow): void {
  if (!run.pr_url) return;
  const task = snapshotCi(context, run).catch(() => false);
  inFlight.add(task);
  void task.finally(() => inFlight.delete(task));
}

export async function idleCiSnapshots(): Promise<void> {
  while (inFlight.size > 0) await Promise.all([...inFlight]);
}

export async function backfillCiSnapshots(
  context: Pick<EngineContext, "store">,
  runs: RunRow[],
  limit = CI_BACKFILL_LIMIT,
): Promise<number> {
  const { store } = context;
  const pending = store.listPrRunsWithoutCiSnapshot(runs.map((run) => run.id)).slice(0, limit);
  for (const run of pending) await snapshotCi(context, run);
  return pending.length;
}
