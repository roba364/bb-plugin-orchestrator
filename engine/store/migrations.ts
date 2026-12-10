import type { BbPluginApi } from "@get-bb/plugin-sdk";

export type EngineDb = ReturnType<BbPluginApi["storage"]["database"]>;

export const ENGINE_MIGRATIONS: string[] = [
  `CREATE TABLE IF NOT EXISTS orch_managers (
     thread_id TEXT PRIMARY KEY,
     project_id TEXT NOT NULL,
     task_key TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS orch_runs (
     id TEXT PRIMARY KEY,
     task_key TEXT NOT NULL,
     chain TEXT NOT NULL,
     state TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('active', 'blocked', 'done', 'failed')),
     manager_thread_id TEXT NOT NULL,
     worktree_env_id TEXT NOT NULL,
     project_id TEXT NOT NULL,
     profile_version TEXT NOT NULL,
     pr_url TEXT,
     merged_at INTEGER,
     created_at INTEGER NOT NULL,
     finished_at INTEGER
   )`,
  `CREATE TABLE IF NOT EXISTS orch_steps (
     id TEXT PRIMARY KEY,
     run_id TEXT NOT NULL REFERENCES orch_runs(id),
     role TEXT NOT NULL,
     thread_id TEXT NOT NULL,
     attempt INTEGER NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('running', 'reported', 'failed')),
     verdict_json TEXT,
     artifact_path TEXT,
     started_at INTEGER NOT NULL,
     ended_at INTEGER,
     input_tokens INTEGER,
     output_tokens INTEGER
   )`,
  `CREATE TABLE IF NOT EXISTS orch_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     run_id TEXT NOT NULL REFERENCES orch_runs(id),
     ts INTEGER NOT NULL,
     kind TEXT NOT NULL,
     payload_json TEXT NOT NULL
   )`,
  "ALTER TABLE orch_runs ADD COLUMN worktree_path TEXT",
  "ALTER TABLE orch_runs ADD COLUMN worktree_branch TEXT",
  "ALTER TABLE orch_runs ADD COLUMN profile_snapshot TEXT",
  `CREATE TABLE IF NOT EXISTS orch_reworks (
     run_id TEXT NOT NULL REFERENCES orch_runs(id),
     loop TEXT NOT NULL,
     count INTEGER NOT NULL,
     PRIMARY KEY (run_id, loop)
   )`,
  "ALTER TABLE orch_runs ADD COLUMN base_sha TEXT",
  "ALTER TABLE orch_runs ADD COLUMN plan_sha TEXT",
  `CREATE TABLE IF NOT EXISTS orch_pr_feedback (
     run_id TEXT NOT NULL REFERENCES orch_runs(id),
     key TEXT NOT NULL,
     kind TEXT NOT NULL,
     step_id TEXT NOT NULL,
     delivered_at INTEGER NOT NULL,
     PRIMARY KEY (run_id, key)
   )`,
  "ALTER TABLE orch_managers ADD COLUMN epic INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE orch_managers ADD COLUMN fixed_chain TEXT",
  "ALTER TABLE orch_managers ADD COLUMN checkout_env_id TEXT",
  "ALTER TABLE orch_managers ADD COLUMN checkout_base_sha TEXT",
  "ALTER TABLE orch_managers ADD COLUMN dirty_sig TEXT",
  "ALTER TABLE orch_managers ADD COLUMN checkout_base_ref TEXT",
  "ALTER TABLE orch_steps ADD COLUMN artifact_text TEXT",
  "ALTER TABLE orch_steps ADD COLUMN artifact_sha256 TEXT",
  "ALTER TABLE orch_steps ADD COLUMN cached_input_tokens INTEGER",
  "ALTER TABLE orch_steps ADD COLUMN usage_at INTEGER",
  "ALTER TABLE orch_steps ADD COLUMN handoff_attempts INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE orch_steps ADD COLUMN handoff_next_at INTEGER",
  "ALTER TABLE orch_steps ADD COLUMN handoff_delivered_at INTEGER",
  "ALTER TABLE orch_steps ADD COLUMN handoff_error TEXT",
  `UPDATE orch_steps SET handoff_delivered_at = ended_at
   WHERE status IN ('reported', 'failed') AND ended_at IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM orch_events e WHERE e.run_id = orch_steps.run_id AND e.kind = 'manager_notify_failed'
     )`,
  `CREATE TABLE IF NOT EXISTS orch_spawns (
     id TEXT PRIMARY KEY,
     run_id TEXT NOT NULL REFERENCES orch_runs(id),
     role TEXT NOT NULL,
     manager_thread_id TEXT NOT NULL,
     thread_id TEXT,
     state TEXT NOT NULL CHECK (state IN ('pending', 'bound', 'lost', 'conflict')),
     resolve_attempts INTEGER NOT NULL DEFAULT 0,
     note TEXT,
     created_at INTEGER NOT NULL,
     resolved_at INTEGER
   )`,
  "CREATE UNIQUE INDEX IF NOT EXISTS orch_spawns_one_pending ON orch_spawns (run_id) WHERE state = 'pending'",
  "ALTER TABLE orch_runs ADD COLUMN recovery_count INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE orch_runs ADD COLUMN attention_json TEXT",
  "ALTER TABLE orch_managers ADD COLUMN replaced_by TEXT",
  `CREATE TABLE IF NOT EXISTS orch_pr_ready (
     run_id TEXT PRIMARY KEY REFERENCES orch_runs(id),
     head TEXT NOT NULL,
     state TEXT NOT NULL CHECK (state IN ('candidate', 'notified')),
     item_id TEXT,
     updated_at INTEGER NOT NULL
   )`,
  "ALTER TABLE orch_runs ADD COLUMN task_id TEXT",
  "ALTER TABLE orch_managers ADD COLUMN task_id TEXT",
  "CREATE UNIQUE INDEX IF NOT EXISTS orch_runs_one_active_per_task ON orch_runs (task_id) WHERE status = 'active' AND task_id IS NOT NULL",
  `CREATE TABLE IF NOT EXISTS orch_gates (
     id TEXT PRIMARY KEY,
     run_id TEXT NOT NULL REFERENCES orch_runs(id),
     head TEXT NOT NULL,
     command TEXT NOT NULL,
     state TEXT NOT NULL CHECK (state IN ('running', 'green', 'red', 'lost')),
     exit_code INTEGER,
     tail TEXT,
     started_at INTEGER NOT NULL,
     ended_at INTEGER
   )`,
  "CREATE UNIQUE INDEX IF NOT EXISTS orch_gates_one_running ON orch_gates (run_id) WHERE state = 'running'",
  "ALTER TABLE orch_runs ADD COLUMN fix_pushes INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE orch_runs ADD COLUMN pushed_head TEXT",
  "ALTER TABLE orch_runs ADD COLUMN pr_text_sha TEXT",
  "ALTER TABLE orch_managers ADD COLUMN requested_at INTEGER",
  `CREATE TABLE IF NOT EXISTS orch_ci_runs (
     run_id TEXT NOT NULL,
     database_id TEXT NOT NULL,
     conclusion TEXT,
     status TEXT NOT NULL,
     head_sha TEXT,
     workflow_name TEXT,
     created_at TEXT,
     updated_at TEXT,
     PRIMARY KEY (run_id, database_id)
   )`,
  `CREATE TABLE IF NOT EXISTS orch_ci_snapshots (
     run_id TEXT PRIMARY KEY,
     fetched_at INTEGER NOT NULL,
     ok INTEGER NOT NULL,
     error TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS orch_retro_epic (
     task_id TEXT PRIMARY KEY
   )`,
  `CREATE TABLE IF NOT EXISTS orch_retro_cards (
     id TEXT PRIMARY KEY,
     dedup_key TEXT NOT NULL,
     task_id TEXT,
     state TEXT NOT NULL CHECK (state IN ('creating', 'filed', 'closed')),
     fields_json TEXT NOT NULL,
     profile_version TEXT NOT NULL,
     baseline_json TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  "CREATE UNIQUE INDEX IF NOT EXISTS orch_retro_cards_one_open ON orch_retro_cards (dedup_key) WHERE state IN ('creating', 'filed')",
  `CREATE TABLE IF NOT EXISTS orch_retro_cases (
     card_id TEXT NOT NULL REFERENCES orch_retro_cards(id),
     run_id TEXT NOT NULL,
     step_id TEXT,
     observation TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     PRIMARY KEY (card_id, run_id)
   )`,
  `CREATE TABLE IF NOT EXISTS orch_retro_runs (
     run_id TEXT NOT NULL,
     dedup_key TEXT NOT NULL,
     outcome TEXT NOT NULL,
     PRIMARY KEY (run_id, dedup_key)
   )`,
  `CREATE TABLE IF NOT EXISTS orch_retro_checks (
     card_id TEXT NOT NULL REFERENCES orch_retro_cards(id),
     outcome TEXT NOT NULL,
     decision TEXT NOT NULL,
     run_ids_json TEXT NOT NULL,
     evidence TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS orch_retro_threads (
     thread_id TEXT PRIMARY KEY
   )`,
  `CREATE TABLE IF NOT EXISTS orch_ab (
     id TEXT PRIMARY KEY,
     kind TEXT NOT NULL,
     ref TEXT NOT NULL,
     payload_json TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  "CREATE INDEX IF NOT EXISTS orch_ab_by_ref ON orch_ab (kind, ref)",
];

export function migrateEngine(db: EngineDb): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  const row = db.prepare("SELECT MAX(version) AS version FROM orch_schema_version").get() as {
    version: number | null;
  };
  const applied = row.version ?? 0;
  const apply = db.transaction(() => {
    ENGINE_MIGRATIONS.forEach((statement, index) => {
      const version = index + 1;
      if (version <= applied) return;
      db.exec(statement);
      db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(
        version,
        new Date().toISOString(),
      );
    });
  });
  apply();
}
