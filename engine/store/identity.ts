import type { EngineDb } from "./migrations";

const KEY = /^([A-Za-z][A-Za-z0-9]*)-(\d+)$/;

type Pending = { id: string; task_key: string };

function trackerTablesExist(db: EngineDb): boolean {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('tasks', 'projects', 'task_key_aliases')")
    .all() as { name: string }[];
  return rows.length === 3;
}

export function backfillTaskIds(db: EngineDb): void {
  if (!trackerTablesExist(db)) return;
  const byKey = db.prepare(
    "SELECT t.id AS id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.prefix = ? COLLATE NOCASE AND t.number = ?",
  );
  const byAlias = db.prepare("SELECT task_id AS id FROM task_key_aliases WHERE prefix = ? AND number = ?");
  const resolve = (taskKey: string): string | null => {
    const match = KEY.exec(taskKey.trim());
    if (!match) return null;
    const prefix = match[1]!;
    const number = Number(match[2]);
    const row = (byKey.get(prefix, number) ?? byAlias.get(prefix, number)) as { id: string } | undefined;
    return row?.id ?? null;
  };
  const runs = db
    .prepare("SELECT id, task_key FROM orch_runs WHERE task_id IS NULL ORDER BY created_at, rowid")
    .all() as Pending[];
  const managers = db
    .prepare("SELECT thread_id AS id, task_key FROM orch_managers WHERE task_id IS NULL ORDER BY created_at, rowid")
    .all() as Pending[];
  const assignRun = db.prepare("UPDATE OR IGNORE orch_runs SET task_id = ? WHERE id = ? AND task_id IS NULL");
  const conflicted = db.prepare("SELECT 1 FROM orch_events WHERE run_id = ? AND kind = 'task_identity_conflict' LIMIT 1");
  const recordConflict = db.prepare(
    "INSERT INTO orch_events (run_id, ts, kind, payload_json) VALUES (?, ?, 'task_identity_conflict', ?)",
  );
  const assignManager = db.prepare("UPDATE orch_managers SET task_id = ? WHERE thread_id = ? AND task_id IS NULL");
  db.transaction(() => {
    for (const run of runs) {
      const taskId = resolve(run.task_key);
      if (!taskId) continue;
      if (assignRun.run(taskId, run.id).changes === 1) continue;
      if (conflicted.get(run.id)) continue;
      recordConflict.run(run.id, Date.now(), JSON.stringify({ taskId, taskKey: run.task_key }));
    }
    for (const manager of managers) {
      const taskId = resolve(manager.task_key);
      if (taskId) assignManager.run(taskId, manager.id);
    }
  })();
}
