import { randomUUID } from "node:crypto";

import type { EngineDb } from "./migrations";

export type RunStatus = "active" | "blocked" | "done" | "failed";
export type StepStatus = "running" | "reported" | "failed";

export type ManagerRow = {
  thread_id: string;
  project_id: string;
  task_key: string;
  task_id: string | null;
  epic: number;
  fixed_chain: string | null;
  checkout_env_id: string | null;
  checkout_base_sha: string | null;
  dirty_sig: string | null;
  checkout_base_ref: string | null;
  replaced_by: string | null;
  requested_at: number | null;
  created_at: number;
};

export type RunRow = {
  id: string;
  task_key: string;
  task_id: string | null;
  chain: string;
  state: string;
  status: RunStatus;
  manager_thread_id: string;
  worktree_env_id: string;
  worktree_path: string | null;
  worktree_branch: string | null;
  project_id: string;
  profile_version: string;
  profile_snapshot: string | null;
  base_sha: string | null;
  plan_sha: string | null;
  pr_url: string | null;
  merged_at: number | null;
  created_at: number;
  finished_at: number | null;
  recovery_count: number;
  attention_json: string | null;
  fix_pushes: number;
  pushed_head: string | null;
  pr_text_sha: string | null;
};

export type GateState = "running" | "green" | "red" | "lost";

export type GateRow = {
  id: string;
  run_id: string;
  head: string;
  command: string;
  state: GateState;
  exit_code: number | null;
  tail: string | null;
  started_at: number;
  ended_at: number | null;
};

export type SpawnState = "pending" | "bound" | "lost" | "conflict";

export type SpawnRow = {
  id: string;
  run_id: string;
  role: string;
  manager_thread_id: string;
  thread_id: string | null;
  state: SpawnState;
  resolve_attempts: number;
  note: string | null;
  created_at: number;
  resolved_at: number | null;
};

export type ReadyRow = {
  run_id: string;
  head: string;
  state: "candidate" | "notified";
  item_id: string | null;
  updated_at: number;
};

export type StepRow = {
  id: string;
  run_id: string;
  role: string;
  thread_id: string;
  attempt: number;
  status: StepStatus;
  verdict_json: string | null;
  artifact_path: string | null;
  started_at: number;
  ended_at: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cached_input_tokens: number | null;
  usage_at: number | null;
  artifact_text: string | null;
  artifact_sha256: string | null;
  handoff_attempts: number;
  handoff_next_at: number | null;
  handoff_delivered_at: number | null;
  handoff_error: string | null;
};

export type EventRow = {
  id: number;
  run_id: string;
  ts: number;
  kind: string;
  payload_json: string;
};

export class ActiveRunExistsError extends Error {
  constructor(
    readonly taskId: string,
    readonly existing: RunRow | undefined,
  ) {
    super(`task ${taskId} already has an active run${existing ? ` ${existing.id}` : ""}`);
  }
}

export type RetroCardRow = {
  id: string;
  dedup_key: string;
  task_id: string | null;
  state: "creating" | "filed" | "closed";
  fields_json: string;
  profile_version: string;
  baseline_json: string;
  created_at: number;
};

export type RetroCaseRow = { card_id: string; run_id: string; step_id: string | null; observation: string; created_at: number };

export type RetroCheckRow = {
  card_id: string;
  outcome: string;
  decision: string;
  run_ids_json: string;
  evidence: string;
  created_at: number;
};

export type NewRun = {
  taskKey: string;
  taskId: string;
  chain: string;
  state: string;
  managerThreadId: string;
  worktreeEnvId: string;
  worktreePath: string;
  worktreeBranch: string;
  projectId: string;
  profileVersion: string;
  profileSnapshot: string;
  baseSha?: string | null;
};

export type CiRunRow = {
  databaseId: string;
  conclusion: string | null;
  status: string;
  headSha: string | null;
  workflowName: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type CiSnapshotRow = { run_id: string; fetched_at: number; ok: number; error: string | null };

export type CiStoredRun = {
  run_id: string;
  database_id: string;
  conclusion: string | null;
  status: string;
  head_sha: string | null;
  workflow_name: string | null;
  created_at: string | null;
  updated_at: string | null;
};

export type RunStoreOptions = { onEvent?: (runId: string, eventId: number, kind: string) => void };

export function createRunStore(db: EngineDb, options: RunStoreOptions = {}) {
  function createManager(
    threadId: string,
    projectId: string,
    taskKey: string,
    options: {
      epic: boolean;
      fixedChain: string | null;
      checkoutEnvId?: string | null;
      checkoutBaseSha?: string | null;
      checkoutBaseRef?: string | null;
      taskId?: string | null;
      requestedAt?: number | null;
    } = { epic: false, fixedChain: null },
  ): void {
    db.prepare(
      `INSERT OR REPLACE INTO orch_managers
         (thread_id, project_id, task_key, task_id, epic, fixed_chain, checkout_env_id, checkout_base_sha, checkout_base_ref, requested_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      threadId,
      projectId,
      taskKey,
      options.taskId ?? null,
      options.epic ? 1 : 0,
      options.fixedChain,
      options.checkoutEnvId ?? null,
      options.checkoutBaseSha ?? null,
      options.checkoutBaseRef ?? null,
      options.requestedAt ?? null,
      Date.now(),
    );
  }

  function setDirtySig(threadId: string, sig: string | null): void {
    db.prepare("UPDATE orch_managers SET dirty_sig = ? WHERE thread_id = ?").run(sig, threadId);
  }

  function getManager(threadId: string): ManagerRow | undefined {
    return db.prepare("SELECT * FROM orch_managers WHERE thread_id = ?").get(threadId) as
      | ManagerRow
      | undefined;
  }

  function getActingManager(threadId: string): ManagerRow | undefined {
    const manager = getManager(threadId);
    return manager && manager.replaced_by === null ? manager : undefined;
  }

  function createRun(input: NewRun): RunRow {
    const id = randomUUID();
    try {
      db.prepare(
        `INSERT INTO orch_runs (id, task_key, task_id, chain, state, status, manager_thread_id,
           worktree_env_id, worktree_path, worktree_branch, project_id, profile_version, profile_snapshot, base_sha, created_at)
         VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        input.taskKey,
        input.taskId,
        input.chain,
        input.state,
        input.managerThreadId,
        input.worktreeEnvId,
        input.worktreePath,
        input.worktreeBranch,
        input.projectId,
        input.profileVersion,
        input.profileSnapshot,
        input.baseSha ?? null,
        Date.now(),
      );
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) {
        throw new ActiveRunExistsError(input.taskId, activeRunForTask({ id: input.taskId, key: input.taskKey }));
      }
      throw error;
    }
    return getRun(id)!;
  }

  function setPlanSha(runId: string, sha: string): void {
    db.prepare("UPDATE orch_runs SET plan_sha = ? WHERE id = ?").run(sha, runId);
  }

  function setPrUrl(runId: string, url: string): void {
    db.prepare("UPDATE orch_runs SET pr_url = ? WHERE id = ?").run(url, runId);
  }

  function setMergedAt(runId: string, mergedAt: number): void {
    db.prepare("UPDATE orch_runs SET merged_at = ? WHERE id = ?").run(mergedAt, runId);
  }

  function listActiveRuns(): RunRow[] {
    return db.prepare("SELECT * FROM orch_runs WHERE status = 'active' ORDER BY created_at, rowid").all() as RunRow[];
  }

  function listWatchingRuns(): RunRow[] {
    return db
      .prepare(
        "SELECT * FROM orch_runs WHERE status = 'active' AND state = 'watcher' AND pr_url IS NOT NULL ORDER BY created_at, rowid",
      )
      .all() as RunRow[];
  }

  function deliveredKeys(runId: string): Set<string> {
    const rows = db.prepare("SELECT key FROM orch_pr_feedback WHERE run_id = ?").all(runId) as { key: string }[];
    return new Set(rows.map((row) => row.key));
  }

  function markDelivered(runId: string, items: { key: string; kind: string }[], stepId: string): void {
    const insert = db.prepare(
      "INSERT OR IGNORE INTO orch_pr_feedback (run_id, key, kind, step_id, delivered_at) VALUES (?, ?, ?, ?, ?)",
    );
    const now = Date.now();
    for (const item of items) insert.run(runId, item.key, item.kind, stepId, now);
  }

  function getReady(runId: string): ReadyRow | undefined {
    return db.prepare("SELECT * FROM orch_pr_ready WHERE run_id = ?").get(runId) as ReadyRow | undefined;
  }

  function listReady(): ReadyRow[] {
    return db.prepare("SELECT * FROM orch_pr_ready ORDER BY updated_at, rowid").all() as ReadyRow[];
  }

  function setReadyCandidate(runId: string, head: string): void {
    db.prepare(
      `INSERT INTO orch_pr_ready (run_id, head, state, item_id, updated_at) VALUES (?, ?, 'candidate', NULL, ?)
       ON CONFLICT(run_id) DO UPDATE SET head = excluded.head, state = 'candidate', item_id = NULL, updated_at = excluded.updated_at`,
    ).run(runId, head, Date.now());
  }

  function setReadyNotified(runId: string, head: string, itemId: string | null): void {
    db.prepare(
      `INSERT INTO orch_pr_ready (run_id, head, state, item_id, updated_at) VALUES (?, ?, 'notified', ?, ?)
       ON CONFLICT(run_id) DO UPDATE SET head = excluded.head, state = 'notified', item_id = excluded.item_id, updated_at = excluded.updated_at`,
    ).run(runId, head, itemId, Date.now());
  }

  function deleteReady(runId: string): void {
    db.prepare("DELETE FROM orch_pr_ready WHERE run_id = ?").run(runId);
  }

  function releaseFeedback(stepId: string): void {
    db.prepare("DELETE FROM orch_pr_feedback WHERE step_id = ?").run(stepId);
  }

  function getRun(id: string): RunRow | undefined {
    return db.prepare("SELECT * FROM orch_runs WHERE id = ?").get(id) as RunRow | undefined;
  }

  function activeRunForTask(task: { id: string; key: string }): RunRow | undefined {
    return db
      .prepare(
        "SELECT * FROM orch_runs WHERE status = 'active' AND (task_id = ? OR (task_id IS NULL AND task_key = ?)) ORDER BY created_at, rowid LIMIT 1",
      )
      .get(task.id, task.key) as RunRow | undefined;
  }

  function activeRunForManager(threadId: string): RunRow | undefined {
    return db
      .prepare("SELECT * FROM orch_runs WHERE manager_thread_id = ? AND status = 'active' LIMIT 1")
      .get(threadId) as RunRow | undefined;
  }

  function startStep(runId: string, role: string, threadId: string): StepRow {
    const id = randomUUID();
    const previous = db
      .prepare("SELECT COUNT(*) AS count FROM orch_steps WHERE run_id = ? AND role = ?")
      .get(runId, role) as { count: number };
    db.prepare(
      `INSERT INTO orch_steps (id, run_id, role, thread_id, attempt, status, started_at)
       VALUES (?, ?, ?, ?, ?, 'running', ?)`,
    ).run(id, runId, role, threadId, previous.count + 1, Date.now());
    return db.prepare("SELECT * FROM orch_steps WHERE id = ?").get(id) as StepRow;
  }

  function finishStep(
    stepId: string,
    verdict: unknown,
    artifactPath: string,
    artifact?: { text: string; sha256: string },
  ): boolean {
    return (
      db
        .prepare(
          `UPDATE orch_steps SET status = 'reported', verdict_json = ?, artifact_path = ?, artifact_text = ?,
             artifact_sha256 = ?, ended_at = ? WHERE id = ? AND status = 'running'`,
        )
        .run(
          JSON.stringify(verdict),
          artifactPath,
          artifact?.text ?? null,
          artifact?.sha256 ?? null,
          Date.now(),
          stepId,
        ).changes === 1
    );
  }

  function acceptReport(input: {
    stepId: string;
    runId: string;
    verdict: unknown;
    artifactPath: string;
    artifact: { text: string; sha256: string };
    planSha?: string;
    prUrl?: string;
    pushedHead?: string;
    status: string;
  }): boolean {
    return db.transaction(() => {
      if (!finishStep(input.stepId, input.verdict, input.artifactPath, input.artifact)) return false;
      if (input.planSha) setPlanSha(input.runId, input.planSha);
      if (input.prUrl) {
        if (input.pushedHead) {
          const before = getRun(input.runId);
          const counts = before?.pr_url != null && before.pushed_head !== input.pushedHead;
          db.prepare("UPDATE orch_runs SET pushed_head = ?, fix_pushes = fix_pushes + ? WHERE id = ?").run(
            input.pushedHead,
            counts ? 1 : 0,
            input.runId,
          );
        }
        setPrUrl(input.runId, input.prUrl);
      }
      recordEvent(input.runId, "step_reported", { stepId: input.stepId, status: input.status });
      return true;
    })();
  }

  function startGate(input: { id: string; runId: string; head: string; command: string }): boolean {
    try {
      db.prepare(
        "INSERT INTO orch_gates (id, run_id, head, command, state, started_at) VALUES (?, ?, ?, ?, 'running', ?)",
      ).run(input.id, input.runId, input.head, input.command, Date.now());
      return true;
    } catch (error) {
      if ((error as { code?: string }).code?.startsWith("SQLITE_CONSTRAINT")) return false;
      throw error;
    }
  }

  function finishGate(id: string, state: "green" | "red", exitCode: number | null, tail: string): boolean {
    return (
      db
        .prepare(
          "UPDATE orch_gates SET state = ?, exit_code = ?, tail = ?, ended_at = ? WHERE id = ? AND state = 'running'",
        )
        .run(state, exitCode, tail, Date.now(), id).changes === 1
    );
  }

  function getGate(id: string): GateRow | undefined {
    return db.prepare("SELECT * FROM orch_gates WHERE id = ?").get(id) as GateRow | undefined;
  }

  function latestGate(runId: string, command?: string): GateRow | undefined {
    return db
      .prepare(
        `SELECT * FROM orch_gates WHERE run_id = ? AND (? IS NULL OR command = ?)
         ORDER BY started_at DESC, rowid DESC LIMIT 1`,
      )
      .get(runId, command ?? null, command ?? null) as GateRow | undefined;
  }

  function pinnedGate(runId: string): GateRow | undefined {
    return db
      .prepare(
        `SELECT * FROM orch_gates WHERE run_id = ?
           AND (state = 'green' OR (state = 'red' AND exit_code IS NOT NULL AND exit_code NOT IN (126, 127)))
         ORDER BY started_at, rowid LIMIT 1`,
      )
      .get(runId) as GateRow | undefined;
  }

  function gateFor(runId: string, head: string, command: string): GateRow | undefined {
    return db
      .prepare(
        `SELECT * FROM orch_gates WHERE run_id = ? AND head = ? AND command = ? AND state = 'green'
         ORDER BY started_at DESC, rowid DESC LIMIT 1`,
      )
      .get(runId, head, command) as GateRow | undefined;
  }

  function runningGate(runId: string): GateRow | undefined {
    return db.prepare("SELECT * FROM orch_gates WHERE run_id = ? AND state = 'running'").get(runId) as
      | GateRow
      | undefined;
  }

  function markLostGates(): number {
    return db
      .prepare("UPDATE orch_gates SET state = 'lost', ended_at = ? WHERE state = 'running'")
      .run(Date.now()).changes;
  }

  function setPrTextSha(runId: string, sha: string): void {
    db.prepare("UPDATE orch_runs SET pr_text_sha = ? WHERE id = ?").run(sha, runId);
  }

  function listUndeliveredHandoffs(): StepRow[] {
    return db
      .prepare(
        `SELECT s.* FROM orch_steps s JOIN orch_runs r ON r.id = s.run_id
         WHERE s.status IN ('reported', 'failed') AND s.handoff_delivered_at IS NULL AND r.status = 'active'
         ORDER BY s.started_at, s.rowid`,
      )
      .all() as StepRow[];
  }

  function claimHandoffAttempt(stepId: string): number | null {
    const changed = db
      .prepare(
        "UPDATE orch_steps SET handoff_attempts = handoff_attempts + 1 WHERE id = ? AND handoff_delivered_at IS NULL",
      )
      .run(stepId).changes;
    if (changed !== 1) return null;
    return (getStep(stepId) as StepRow).handoff_attempts;
  }

  function markHandoffDelivered(stepId: string): boolean {
    return (
      db
        .prepare(
          `UPDATE orch_steps SET handoff_delivered_at = ?, handoff_error = NULL, handoff_next_at = NULL
           WHERE id = ? AND handoff_delivered_at IS NULL`,
        )
        .run(Date.now(), stepId).changes === 1
    );
  }

  function markHandoffFailed(stepId: string, error: string, nextAt: number | null): void {
    db.prepare(
      "UPDATE orch_steps SET handoff_error = ?, handoff_next_at = ? WHERE id = ? AND handoff_delivered_at IS NULL",
    ).run(error, nextAt, stepId);
  }

  function resetHandoff(stepId: string): void {
    db.prepare(
      `UPDATE orch_steps SET handoff_attempts = 0, handoff_next_at = NULL, handoff_error = NULL
       WHERE id = ? AND handoff_delivered_at IS NULL`,
    ).run(stepId);
  }

  function createSpawn(input: { id: string; runId: string; role: string; managerThreadId: string }): boolean {
    try {
      db.prepare(
        `INSERT INTO orch_spawns (id, run_id, role, manager_thread_id, state, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?)`,
      ).run(input.id, input.runId, input.role, input.managerThreadId, Date.now());
      return true;
    } catch (error) {
      if ((error as { code?: string }).code?.startsWith("SQLITE_CONSTRAINT")) return false;
      throw error;
    }
  }

  function getSpawn(id: string): SpawnRow | undefined {
    return db.prepare("SELECT * FROM orch_spawns WHERE id = ?").get(id) as SpawnRow | undefined;
  }

  function pendingSpawns(): SpawnRow[] {
    return db
      .prepare("SELECT * FROM orch_spawns WHERE state = 'pending' ORDER BY created_at, rowid")
      .all() as SpawnRow[];
  }

  function pendingSpawnForRun(runId: string): SpawnRow | undefined {
    return db.prepare("SELECT * FROM orch_spawns WHERE run_id = ? AND state = 'pending'").get(runId) as
      | SpawnRow
      | undefined;
  }

  function bindSpawn(spawnId: string, threadId: string): StepRow | null {
    return db.transaction(() => {
      const spawn = getSpawn(spawnId);
      if (!spawn) return null;
      const bound = db
        .prepare(
          "UPDATE orch_spawns SET state = 'bound', thread_id = ?, resolved_at = ? WHERE id = ? AND state = 'pending'",
        )
        .run(threadId, Date.now(), spawnId).changes;
      if (bound !== 1) return null;
      return startStep(spawn.run_id, spawn.role, threadId);
    })();
  }

  function markSpawn(spawnId: string, state: "lost" | "conflict", note: string): boolean {
    return (
      db
        .prepare("UPDATE orch_spawns SET state = ?, note = ?, resolved_at = ? WHERE id = ? AND state = 'pending'")
        .run(state, note, Date.now(), spawnId).changes === 1
    );
  }

  function failSpawnResolution(spawnId: string): number {
    db.prepare("UPDATE orch_spawns SET resolve_attempts = resolve_attempts + 1 WHERE id = ?").run(spawnId);
    return (getSpawn(spawnId) as SpawnRow).resolve_attempts;
  }

  function stepForSpawnThread(threadId: string): StepRow | undefined {
    return db.prepare("SELECT * FROM orch_steps WHERE thread_id = ? LIMIT 1").get(threadId) as StepRow | undefined;
  }

  function setAttention(runId: string, attention: { kind: string; reason: string; action: string; at: number }): void {
    db.prepare("UPDATE orch_runs SET attention_json = ? WHERE id = ?").run(JSON.stringify(attention), runId);
  }

  function clearAttention(runId: string): void {
    db.prepare("UPDATE orch_runs SET attention_json = NULL WHERE id = ?").run(runId);
  }

  function bumpRecovery(runId: string): number {
    db.prepare("UPDATE orch_runs SET recovery_count = recovery_count + 1 WHERE id = ?").run(runId);
    return (getRun(runId) as RunRow).recovery_count;
  }

  function resetRecovery(runId: string): void {
    db.prepare("UPDATE orch_runs SET recovery_count = 0 WHERE id = ?").run(runId);
  }

  function replaceManager(runId: string, oldThreadId: string, newThreadId: string): boolean {
    return db.transaction(() => {
      const changed = db
        .prepare(
          "UPDATE orch_runs SET manager_thread_id = ? WHERE id = ? AND manager_thread_id = ? AND status = 'active'",
        )
        .run(newThreadId, runId, oldThreadId).changes;
      if (changed !== 1) return false;
      db.prepare("UPDATE orch_managers SET replaced_by = ? WHERE thread_id = ?").run(newThreadId, oldThreadId);
      return true;
    })();
  }

  function getStep(stepId: string): StepRow | undefined {
    return db.prepare("SELECT * FROM orch_steps WHERE id = ?").get(stepId) as StepRow | undefined;
  }

  function runningStepByThread(threadId: string): StepRow | undefined {
    return db
      .prepare("SELECT * FROM orch_steps WHERE thread_id = ? AND status = 'running' LIMIT 1")
      .get(threadId) as StepRow | undefined;
  }

  function seedStep(input: {
    runId: string;
    role: string;
    artifactPath: string;
    artifactText: string;
    sha256?: string;
    verdict: unknown;
  }): StepRow {
    const id = randomUUID();
    const previous = db
      .prepare("SELECT COUNT(*) AS count FROM orch_steps WHERE run_id = ? AND role = ?")
      .get(input.runId, input.role) as { count: number };
    const now = Date.now();
    db.prepare(
      `INSERT INTO orch_steps (id, run_id, role, thread_id, attempt, status, verdict_json, artifact_path, artifact_text,
         artifact_sha256, started_at, ended_at, handoff_delivered_at)
       VALUES (?, ?, ?, ?, ?, 'reported', ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      input.runId,
      input.role,
      `frozen:${id}`,
      previous.count + 1,
      JSON.stringify(input.verdict),
      input.artifactPath,
      input.artifactText,
      input.sha256 ?? null,
      now,
      now,
      now,
    );
    return db.prepare("SELECT * FROM orch_steps WHERE id = ?").get(id) as StepRow;
  }

  type AbRow = { id: string; kind: string; ref: string; payload: Record<string, unknown>; created_at: number };

  function abRowOf(row: { id: string; kind: string; ref: string; payload_json: string; created_at: number } | undefined): AbRow | undefined {
    return row ? { id: row.id, kind: row.kind, ref: row.ref, payload: JSON.parse(row.payload_json) as Record<string, unknown>, created_at: row.created_at } : undefined;
  }

  function abPut(input: { id: string; kind: string; ref: string; payload: Record<string, unknown> }): void {
    db.prepare("INSERT INTO orch_ab (id, kind, ref, payload_json, created_at) VALUES (?, ?, ?, ?, ?)").run(
      input.id,
      input.kind,
      input.ref,
      JSON.stringify(input.payload),
      Date.now(),
    );
  }

  function abGet(id: string): AbRow | undefined {
    return abRowOf(db.prepare("SELECT * FROM orch_ab WHERE id = ?").get(id) as never);
  }

  function abByRef(kind: string, ref: string): AbRow | undefined {
    return abRowOf(db.prepare("SELECT * FROM orch_ab WHERE kind = ? AND ref = ? ORDER BY created_at DESC LIMIT 1").get(kind, ref) as never);
  }

  function abList(kind: string): AbRow[] {
    return (db.prepare("SELECT * FROM orch_ab WHERE kind = ? ORDER BY created_at, rowid").all(kind) as never[]).map((row) => abRowOf(row)!);
  }

  function abUpdate(id: string, payload: Record<string, unknown>): void {
    db.prepare("UPDATE orch_ab SET payload_json = ? WHERE id = ?").run(JSON.stringify(payload), id);
  }

  function failStep(stepId: string): boolean {
    return (
      db
        .prepare("UPDATE orch_steps SET status = 'failed', ended_at = ? WHERE id = ? AND status = 'running'")
        .run(Date.now(), stepId).changes === 1
    );
  }

  function stepByThread(threadId: string): StepRow | undefined {
    return db
      .prepare("SELECT * FROM orch_steps WHERE thread_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 1")
      .get(threadId) as StepRow | undefined;
  }

  function setStepUsage(
    stepId: string,
    usage: { inputTokens: number; outputTokens: number; cachedInputTokens: number },
  ): boolean {
    return (
      db
        .prepare(
          `UPDATE orch_steps SET input_tokens = ?, output_tokens = ?, cached_input_tokens = ?, usage_at = ?
           WHERE id = ? AND (input_tokens IS NOT ? OR output_tokens IS NOT ? OR cached_input_tokens IS NOT ?)`,
        )
        .run(
          usage.inputTokens,
          usage.outputTokens,
          usage.cachedInputTokens,
          Date.now(),
          stepId,
          usage.inputTokens,
          usage.outputTokens,
          usage.cachedInputTokens,
        ).changes === 1
    );
  }

  function listStepsWithoutUsage(limit: number): StepRow[] {
    return db
      .prepare(
        `SELECT s.* FROM orch_steps s WHERE s.usage_at IS NULL AND s.status != 'running'
         ORDER BY s.started_at DESC, s.rowid DESC LIMIT ?`,
      )
      .all(limit) as StepRow[];
  }

  function listRunningSteps(): StepRow[] {
    return db
      .prepare(
        `SELECT s.* FROM orch_steps s JOIN orch_runs r ON r.id = s.run_id
         WHERE s.status = 'running' AND r.status = 'active' ORDER BY s.started_at, s.rowid`,
      )
      .all() as StepRow[];
  }

  function runningStep(runId: string): StepRow | undefined {
    return db
      .prepare("SELECT * FROM orch_steps WHERE run_id = ? AND status = 'running' LIMIT 1")
      .get(runId) as StepRow | undefined;
  }

  function moveRun(runId: string, from: string, to: string): boolean {
    return (
      db
        .prepare("UPDATE orch_runs SET state = ? WHERE id = ? AND status = 'active' AND state = ?")
        .run(to, runId, from).changes === 1
    );
  }

  function blockRun(runId: string): boolean {
    return (
      db
        .prepare(
          "UPDATE orch_runs SET state = 'blocked', status = 'blocked', finished_at = ? WHERE id = ? AND status = 'active'",
        )
        .run(Date.now(), runId).changes === 1
    );
  }

  function finishRun(runId: string, status: "done" | "failed"): boolean {
    return (
      db
        .prepare("UPDATE orch_runs SET state = ?, status = ?, finished_at = ? WHERE id = ? AND status = 'active'")
        .run(status, status, Date.now(), runId).changes === 1
    );
  }

  function bumpRework(runId: string, loop: string): number {
    db.prepare(
      `INSERT INTO orch_reworks (run_id, loop, count) VALUES (?, ?, 1)
       ON CONFLICT (run_id, loop) DO UPDATE SET count = count + 1`,
    ).run(runId, loop);
    return (
      db.prepare("SELECT count FROM orch_reworks WHERE run_id = ? AND loop = ?").get(runId, loop) as {
        count: number;
      }
    ).count;
  }

  function latestStep(runId: string): StepRow | undefined {
    return db
      .prepare("SELECT * FROM orch_steps WHERE run_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 1")
      .get(runId) as StepRow | undefined;
  }

  function latestEvent(runId: string, kind: string): EventRow | undefined {
    return db
      .prepare("SELECT * FROM orch_events WHERE run_id = ? AND kind = ? ORDER BY id DESC LIMIT 1")
      .get(runId, kind) as EventRow | undefined;
  }

  function recordEvent(runId: string, kind: string, payload: unknown = {}): void {
    const inserted = db
      .prepare("INSERT INTO orch_events (run_id, ts, kind, payload_json) VALUES (?, ?, ?, ?)")
      .run(runId, Date.now(), kind, JSON.stringify(payload));
    options.onEvent?.(runId, Number(inserted.lastInsertRowid), kind);
  }

  function listReworks(runId: string): { loop: string; count: number }[] {
    return db
      .prepare("SELECT loop, count FROM orch_reworks WHERE run_id = ? ORDER BY loop")
      .all(runId) as { loop: string; count: number }[];
  }

  function listRuns(limit: number): RunRow[] {
    return db
      .prepare("SELECT * FROM orch_runs ORDER BY created_at DESC, rowid DESC LIMIT ?")
      .all(limit) as RunRow[];
  }

  function listSteps(runId: string): StepRow[] {
    return db
      .prepare("SELECT * FROM orch_steps WHERE run_id = ? ORDER BY started_at, rowid")
      .all(runId) as StepRow[];
  }

  function listEvents(runId: string): EventRow[] {
    return db
      .prepare("SELECT * FROM orch_events WHERE run_id = ? ORDER BY id")
      .all(runId) as EventRow[];
  }

  function requestStartFor(taskIds: string[]): { at: number; source: "requested" | "manager_created" } | null {
    if (taskIds.length === 0) return null;
    const marks = taskIds.map(() => "?").join(", ");
    const row = db
      .prepare(
        `SELECT MIN(requested_at) AS requested, MIN(created_at) AS created, COUNT(*) AS total
         FROM orch_managers WHERE task_id IN (${marks})`,
      )
      .get(...taskIds) as { requested: number | null; created: number | null; total: number };
    if (row.total === 0) return null;
    if (row.requested !== null) return { at: row.requested, source: "requested" };
    return { at: row.created!, source: "manager_created" };
  }

  function saveCiSnapshot(
    runId: string,
    snapshot: { fetchedAt: number; ok: boolean; error: string | null; runs: CiRunRow[] },
  ): void {
    db.transaction(() => {
      db.prepare("DELETE FROM orch_ci_runs WHERE run_id = ?").run(runId);
      const insert = db.prepare(
        `INSERT INTO orch_ci_runs (run_id, database_id, conclusion, status, head_sha, workflow_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const entry of snapshot.runs) {
        insert.run(runId, entry.databaseId, entry.conclusion, entry.status, entry.headSha, entry.workflowName, entry.createdAt, entry.updatedAt);
      }
      db.prepare(
        `INSERT INTO orch_ci_snapshots (run_id, fetched_at, ok, error) VALUES (?, ?, ?, ?)
         ON CONFLICT(run_id) DO UPDATE SET fetched_at = excluded.fetched_at, ok = excluded.ok, error = excluded.error`,
      ).run(runId, snapshot.fetchedAt, snapshot.ok ? 1 : 0, snapshot.error);
    })();
  }

  function ciSnapshot(runId: string): CiSnapshotRow | undefined {
    return db.prepare("SELECT * FROM orch_ci_snapshots WHERE run_id = ?").get(runId) as CiSnapshotRow | undefined;
  }

  function listCiRuns(runId: string): CiStoredRun[] {
    return db
      .prepare("SELECT * FROM orch_ci_runs WHERE run_id = ? ORDER BY created_at, database_id")
      .all(runId) as CiStoredRun[];
  }

  function listRunsInWindow(from: number, to: number): RunRow[] {
    return db
      .prepare("SELECT * FROM orch_runs WHERE created_at >= ? AND created_at < ? ORDER BY created_at, rowid")
      .all(from, to) as RunRow[];
  }

  function listPrRunsWithoutCiSnapshot(runIds: string[]): RunRow[] {
    if (runIds.length === 0) return [];
    const marks = runIds.map(() => "?").join(", ");
    return db
      .prepare(
        `SELECT * FROM orch_runs
         WHERE id IN (${marks}) AND pr_url IS NOT NULL AND status IN ('done', 'blocked', 'failed')
           AND NOT EXISTS (SELECT 1 FROM orch_ci_snapshots s WHERE s.run_id = orch_runs.id AND s.ok = 1)
         ORDER BY created_at, rowid`,
      )
      .all(...runIds) as RunRow[];
  }

  function managersOfTasks(taskIds: string[]): ManagerRow[] {
    if (taskIds.length === 0) return [];
    const marks = taskIds.map(() => "?").join(", ");
    return db
      .prepare(`SELECT * FROM orch_managers WHERE task_id IN (${marks}) ORDER BY created_at, rowid`)
      .all(...taskIds) as ManagerRow[];
  }

  function retroEpicId(): string | undefined {
    return (db.prepare("SELECT task_id FROM orch_retro_epic LIMIT 1").get() as { task_id: string } | undefined)?.task_id;
  }

  function setRetroEpic(taskId: string): void {
    db.transaction(() => {
      db.prepare("DELETE FROM orch_retro_epic").run();
      db.prepare("INSERT INTO orch_retro_epic (task_id) VALUES (?)").run(taskId);
    })();
  }

  function cardByKey(dedupKey: string): RetroCardRow | undefined {
    return db
      .prepare("SELECT * FROM orch_retro_cards WHERE dedup_key = ? AND state IN ('creating', 'filed')")
      .get(dedupKey) as RetroCardRow | undefined;
  }

  function getCard(id: string): RetroCardRow | undefined {
    return db.prepare("SELECT * FROM orch_retro_cards WHERE id = ?").get(id) as RetroCardRow | undefined;
  }

  function cardOfTask(taskId: string): RetroCardRow | undefined {
    return db
      .prepare("SELECT * FROM orch_retro_cards WHERE task_id = ? ORDER BY created_at DESC, rowid DESC")
      .get(taskId) as RetroCardRow | undefined;
  }

  function listCards(): RetroCardRow[] {
    return db.prepare("SELECT * FROM orch_retro_cards WHERE state != 'creating' ORDER BY created_at, rowid").all() as RetroCardRow[];
  }

  function claimCard(card: { id: string; dedupKey: string; fieldsJson: string; profileVersion: string; baselineJson: string }): boolean {
    try {
      db.prepare(
        `INSERT INTO orch_retro_cards (id, dedup_key, task_id, state, fields_json, profile_version, baseline_json, created_at)
         VALUES (?, ?, NULL, 'creating', ?, ?, ?, ?)`,
      ).run(card.id, card.dedupKey, card.fieldsJson, card.profileVersion, card.baselineJson, Date.now());
      return true;
    } catch (error) {
      if (error instanceof Error && /UNIQUE constraint failed/.test(error.message)) return false;
      throw error;
    }
  }

  function fileCard(id: string, taskId: string): void {
    db.prepare("UPDATE orch_retro_cards SET state = 'filed', task_id = ? WHERE id = ?").run(taskId, id);
  }

  function closeCard(id: string): void {
    db.prepare("UPDATE orch_retro_cards SET state = 'closed' WHERE id = ?").run(id);
  }

  function dropCard(id: string): void {
    db.prepare("DELETE FROM orch_retro_cards WHERE id = ? AND state = 'creating'").run(id);
  }

  function hasCase(cardId: string, runId: string): boolean {
    return db.prepare("SELECT 1 FROM orch_retro_cases WHERE card_id = ? AND run_id = ?").get(cardId, runId) !== undefined;
  }

  function addCase(input: { cardId: string; runId: string; stepId: string | null; observation: string }): void {
    db.prepare(
      "INSERT INTO orch_retro_cases (card_id, run_id, step_id, observation, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(input.cardId, input.runId, input.stepId, input.observation, Date.now());
  }

  function removeCase(cardId: string, runId: string): void {
    db.prepare("DELETE FROM orch_retro_cases WHERE card_id = ? AND run_id = ?").run(cardId, runId);
  }

  function listCases(cardId: string): RetroCaseRow[] {
    return db
      .prepare("SELECT * FROM orch_retro_cases WHERE card_id = ? ORDER BY created_at, rowid")
      .all(cardId) as RetroCaseRow[];
  }

  function recordNoFinding(runId: string): boolean {
    return db.prepare("INSERT OR IGNORE INTO orch_retro_runs (run_id, dedup_key, outcome) VALUES (?, '', 'no_finding')").run(runId).changes > 0;
  }

  function addCheck(input: { cardId: string; outcome: string; decision: string; runIds: string[]; evidence: string }): void {
    db.prepare(
      "INSERT INTO orch_retro_checks (card_id, outcome, decision, run_ids_json, evidence, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(input.cardId, input.outcome, input.decision, JSON.stringify([...input.runIds].sort()), input.evidence, Date.now());
  }

  function listChecks(cardId: string): RetroCheckRow[] {
    return db
      .prepare("SELECT * FROM orch_retro_checks WHERE card_id = ? ORDER BY created_at, rowid")
      .all(cardId) as RetroCheckRow[];
  }

  function addRetroThread(threadId: string): void {
    db.prepare("INSERT OR IGNORE INTO orch_retro_threads (thread_id) VALUES (?)").run(threadId);
  }

  function isRetroThread(threadId: string): boolean {
    return db.prepare("SELECT 1 FROM orch_retro_threads WHERE thread_id = ?").get(threadId) !== undefined;
  }

  return {
    requestStartFor,
    saveCiSnapshot,
    ciSnapshot,
    listCiRuns,
    listRunsInWindow,
    listPrRunsWithoutCiSnapshot,
    managersOfTasks,
    addRetroThread,
    isRetroThread,
    retroEpicId,
    setRetroEpic,
    cardByKey,
    getCard,
    cardOfTask,
    listCards,
    claimCard,
    fileCard,
    closeCard,
    dropCard,
    hasCase,
    addCase,
    removeCase,
    listCases,
    recordNoFinding,
    addCheck,
    listChecks,
    createManager,
    setDirtySig,
    getManager,
    getActingManager,
    createRun,
    seedStep,
    abPut,
    abGet,
    abByRef,
    abList,
    abUpdate,
    setPlanSha,
    setPrUrl,
    setMergedAt,
    listActiveRuns,
    listWatchingRuns,
    deliveredKeys,
    getReady,
    listReady,
    setReadyCandidate,
    setReadyNotified,
    deleteReady,
    markDelivered,
    releaseFeedback,
    getRun,
    activeRunForTask,
    activeRunForManager,
    startStep,
    finishStep,
    getStep,
    acceptReport,
    startGate,
    finishGate,
    getGate,
    latestGate,
    pinnedGate,
    gateFor,
    runningGate,
    markLostGates,
    setPrTextSha,
    listUndeliveredHandoffs,
    claimHandoffAttempt,
    markHandoffDelivered,
    markHandoffFailed,
    resetHandoff,
    createSpawn,
    getSpawn,
    pendingSpawns,
    pendingSpawnForRun,
    bindSpawn,
    markSpawn,
    failSpawnResolution,
    stepForSpawnThread,
    setAttention,
    clearAttention,
    bumpRecovery,
    resetRecovery,
    replaceManager,
    runningStepByThread,
    runningStep,
    failStep,
    stepByThread,
    setStepUsage,
    listStepsWithoutUsage,
    listRunningSteps,
    moveRun,
    blockRun,
    finishRun,
    bumpRework,
    latestStep,
    latestEvent,
    recordEvent,
    listReworks,
    listRuns,
    listSteps,
    listEvents,
  };
}

export type RunStore = ReturnType<typeof createRunStore>;
