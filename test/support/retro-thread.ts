import { createRunStore } from "../../engine/store/runs";
import { host, LAUNCHER_PROJECT } from "./engine-harness";

export const RETRO_THREAD = "thr-retro";
export const RETRO_CTX = { threadId: RETRO_THREAD, projectId: LAUNCHER_PROJECT };

export function enrollRetroThread(threadId = RETRO_THREAD): void {
  createRunStore(host!.bb.storage.database()).addRetroThread(threadId);
}

let runSeq = 0;

export function insertRun(taskKey: string, profileVersion = "profile-v1"): string {
  runSeq += 1;
  return createRunStore(host!.bb.storage.database()).createRun({
    taskKey,
    taskId: `0${String(runSeq).padStart(25, "0")}`,
    chain: "oneshot",
    state: "worker",
    managerThreadId: "thr-m",
    worktreeEnvId: `env-${runSeq}`,
    worktreePath: "/tmp/none",
    worktreeBranch: `bb/orch/${taskKey}`,
    projectId: "proj_x",
    profileVersion,
    profileSnapshot: "{}",
  }).id;
}

export const CARD = {
  dedupKey: "worker:retry-loop",
  title: "Worker retries the same failing gate",
  observation: "Worker re-ran the gate three times with the same input (run step 4)",
  cause: "The gate output is not read before the retry",
  alternatives: ["The gate is flaky", "The plan scope is too wide"],
  change: "Tell the worker to read the gate tail before any retry",
  baseline: "worker rework share 2 of 4",
  targetMetric: { role: "worker", metric: "reworkShare" },
  qualityGuard: "reviewer verdicts stay ok on first pass for small plans",
  controlExample: "run with a flaky gate that is green on the second attempt",
  nextComparable: "next oneshot run of a sub-100-line change",
};

export function mergeRun(runId: string, mergedAt: number): void {
  createRunStore(host!.bb.storage.database()).setMergedAt(runId, mergedAt);
}
