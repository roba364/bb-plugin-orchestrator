import Database from "better-sqlite3";
import { expect, test } from "vitest";

import { ENGINE_MIGRATIONS, migrateEngine } from "../engine/store/migrations";
import { createRunStore } from "../engine/store/runs";

test("runs created before the worktree columns stay readable after migration", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  ENGINE_MIGRATIONS.slice(0, 4).forEach((statement, index) => {
    db.exec(statement);
    db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(index + 1, "then");
  });
  db.prepare(
    `INSERT INTO orch_runs (id, task_key, chain, state, status, manager_thread_id,
       worktree_env_id, project_id, profile_version, created_at)
     VALUES ('run-old', 'OR-1', 'research', 'scout', 'active', 'thr-1', 'env-1', 'proj_x', 'sha', 1)`,
  ).run();
  migrateEngine(db);
  migrateEngine(db);
  const run = createRunStore(db).getRun("run-old");
  expect(run).toMatchObject({ id: "run-old", worktree_env_id: "env-1", worktree_path: null, worktree_branch: null, profile_snapshot: null });
  const versions = db.prepare("SELECT version FROM orch_schema_version ORDER BY version").all();
  expect(versions).toHaveLength(ENGINE_MIGRATIONS.length);
});

test("old orch_runs rows stay readable after the scope migration", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  ENGINE_MIGRATIONS.slice(0, ENGINE_MIGRATIONS.length - 2).forEach((statement, index) => {
    db.exec(statement);
    db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(index + 1, "then");
  });
  db.prepare(
    `INSERT INTO orch_runs (id, task_key, chain, state, status, manager_thread_id,
       worktree_env_id, project_id, profile_version, created_at)
     VALUES ('run-old', 'OR-1', 'research', 'scout', 'active', 'thr-1', 'env-1', 'proj_x', 'sha', 1)`,
  ).run();
  migrateEngine(db);
  const store = createRunStore(db);
  expect(store.getRun("run-old")).toMatchObject({ base_sha: null, plan_sha: null });
  const created = store.createRun({
    taskKey: "OR-2",
    chain: "research",
    state: "scout",
    managerThreadId: "thr-2",
    worktreeEnvId: "env-2",
    worktreePath: "/tmp/x",
    worktreeBranch: "b",
    projectId: "proj_x",
    profileVersion: "sha",
    profileSnapshot: "{}",
    baseSha: "abc123",
  });
  expect(created).toMatchObject({ base_sha: "abc123", plan_sha: null });
  store.setPlanSha(created.id, "hash");
  expect(store.getRun(created.id)).toMatchObject({ plan_sha: "hash" });
});
