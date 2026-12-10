import Database from "better-sqlite3";
import { expect, test } from "vitest";

import { backfillTaskIds } from "../engine/store/identity";
import { ENGINE_MIGRATIONS, migrateEngine } from "../engine/store/migrations";
import { ActiveRunExistsError, createRunStore } from "../engine/store/runs";
import { createTasksStore } from "../tracker/db";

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
  ENGINE_MIGRATIONS.slice(0, 9).forEach((statement, index) => {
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
    taskId: "t-OR-2",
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

test("old orch_runs rows stay readable after the PR migration", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  ENGINE_MIGRATIONS.slice(0, 10).forEach((statement, index) => {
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
  expect(store.getRun("run-old")).toMatchObject({ pr_url: null, merged_at: null });
  store.setPrUrl("run-old", "https://github.com/a/b/pull/1");
  store.setMergedAt("run-old", 42);
  expect(store.getRun("run-old")).toMatchObject({ pr_url: "https://github.com/a/b/pull/1", merged_at: 42 });
});

test("orch_pr_feedback is created and keys are delivered once and released with their step", () => {
  const db = new Database(":memory:");
  migrateEngine(db);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
  expect(tables.map((table) => table.name)).toContain("orch_pr_feedback");
  const store = createRunStore(db);
  const run = store.createRun({
    taskKey: "OR-1",
    taskId: "t-OR-1",
    chain: "oneshot",
    state: "watcher",
    managerThreadId: "thr-1",
    worktreeEnvId: "env-1",
    worktreePath: "/tmp/x",
    worktreeBranch: "b",
    projectId: "proj_x",
    profileVersion: "sha",
    profileSnapshot: "{}",
  });
  expect(store.listWatchingRuns()).toEqual([]);
  store.setPrUrl(run.id, "https://github.com/a/b/pull/1");
  expect(store.listWatchingRuns().map((entry) => entry.id)).toEqual([run.id]);
  store.markDelivered(run.id, [{ key: "thread:A", kind: "thread" }, { key: "check:x@h", kind: "check" }], "step-1");
  store.markDelivered(run.id, [{ key: "thread:A", kind: "thread" }], "step-1");
  expect([...store.deliveredKeys(run.id)].sort()).toEqual(["check:x@h", "thread:A"]);
  store.releaseFeedback("step-2");
  expect(store.deliveredKeys(run.id).size).toBe(2);
  store.releaseFeedback("step-1");
  expect(store.deliveredKeys(run.id).size).toBe(0);
});

test("old orch_managers rows stay readable after the epic migration", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  ENGINE_MIGRATIONS.slice(0, 11).forEach((statement, index) => {
    db.exec(statement);
    db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(index + 1, "then");
  });
  db.prepare("INSERT INTO orch_managers (thread_id, project_id, task_key, created_at) VALUES ('thr-old', 'proj_x', 'OR-1', 1)").run();
  migrateEngine(db);
  migrateEngine(db);
  expect(createRunStore(db).getManager("thr-old")).toMatchObject({
    task_key: "OR-1",
    epic: 0,
    fixed_chain: null,
    checkout_env_id: null,
    checkout_base_sha: null,
    dirty_sig: null,
    checkout_base_ref: null,
  });
});

test("steps created before the snapshot columns stay readable after migration", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  ENGINE_MIGRATIONS.slice(0, ENGINE_MIGRATIONS.findIndex((statement) => statement.includes("artifact_text"))).forEach((statement, index) => {
    db.exec(statement);
    db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(index + 1, "then");
  });
  db.prepare(
    `INSERT INTO orch_runs (id, task_key, chain, state, status, manager_thread_id,
       worktree_env_id, project_id, profile_version, created_at)
     VALUES ('run-old', 'OR-1', 'research', 'scout', 'active', 'thr-1', 'env-1', 'proj_x', 'sha', 1)`,
  ).run();
  db.prepare(
    `INSERT INTO orch_steps (id, run_id, role, thread_id, attempt, status, verdict_json, artifact_path, started_at, ended_at)
     VALUES ('step-old', 'run-old', 'scout', 'thr-2', 1, 'reported', '{"status":"ok"}', 'docs/orch/OR-1/research.md', 1, 2)`,
  ).run();
  migrateEngine(db);
  migrateEngine(db);
  expect(createRunStore(db).getStep("step-old")).toMatchObject({
    id: "step-old",
    artifact_path: "docs/orch/OR-1/research.md",
    artifact_text: null,
    artifact_sha256: null,
    cached_input_tokens: null,
    usage_at: null,
    input_tokens: null,
  });
});

function oldDb(cutoff: string) {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  ENGINE_MIGRATIONS.slice(0, ENGINE_MIGRATIONS.findIndex((statement) => statement.includes(cutoff))).forEach((statement, index) => {
    db.exec(statement);
    db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(index + 1, "then");
  });
  return db;
}

test("old steps and runs stay readable after the handoff migration", () => {
  const db = oldDb("handoff_attempts");
  db.prepare(
    `INSERT INTO orch_runs (id, task_key, chain, state, status, manager_thread_id,
       worktree_env_id, project_id, profile_version, created_at)
     VALUES ('run-ok', 'OR-1', 'research', 'scout', 'active', 'thr-1', 'env-1', 'proj_x', 'sha', 1),
            ('run-lost', 'OR-2', 'research', 'scout', 'active', 'thr-2', 'env-2', 'proj_x', 'sha', 1)`,
  ).run();
  const insert = db.prepare(
    `INSERT INTO orch_steps (id, run_id, role, thread_id, attempt, status, verdict_json, started_at, ended_at)
     VALUES (?, ?, 'scout', ?, 1, ?, '{"status":"ok"}', 1, 2)`,
  );
  insert.run("step-reported", "run-ok", "thr-3", "reported");
  insert.run("step-failed", "run-ok", "thr-4", "failed");
  insert.run("step-undelivered", "run-lost", "thr-5", "reported");
  db.prepare(
    `INSERT INTO orch_steps (id, run_id, role, thread_id, attempt, status, started_at) VALUES ('step-running', 'run-ok', 'scout', 'thr-6', 2, 'running', 3)`,
  ).run();
  db.prepare("INSERT INTO orch_events (run_id, ts, kind, payload_json) VALUES ('run-lost', 2, 'manager_notify_failed', '{}')").run();
  migrateEngine(db);
  migrateEngine(db);
  const store = createRunStore(db);
  expect(store.getStep("step-reported")).toMatchObject({ handoff_attempts: 0, handoff_next_at: null, handoff_delivered_at: 2, handoff_error: null });
  expect(store.getStep("step-failed")).toMatchObject({ handoff_delivered_at: 2 });
  expect(store.getStep("step-undelivered")).toMatchObject({ handoff_attempts: 0, handoff_delivered_at: null });
  expect(store.getStep("step-running")).toMatchObject({ handoff_delivered_at: null });
  expect(store.getRun("run-ok")).toMatchObject({ recovery_count: 0, attention_json: null });
  expect(store.listUndeliveredHandoffs().map((step) => step.id)).toEqual(["step-undelivered"]);
});

test("only one pending spawn per run", () => {
  const db = new Database(":memory:");
  migrateEngine(db);
  const store = createRunStore(db);
  const run = store.createRun({
    taskKey: "OR-1",
    taskId: "t-OR-1",
    chain: "research",
    state: "scout",
    managerThreadId: "thr-1",
    worktreeEnvId: "env-1",
    worktreePath: "/tmp/x",
    worktreeBranch: "b",
    projectId: "proj_x",
    profileVersion: "sha",
    profileSnapshot: "{}",
  });
  expect(store.createSpawn({ id: "s1", runId: run.id, role: "scout", managerThreadId: "thr-1" })).toBe(true);
  expect(store.createSpawn({ id: "s2", runId: run.id, role: "scout", managerThreadId: "thr-1" })).toBe(false);
  expect(store.pendingSpawns().map((spawn) => spawn.id)).toEqual(["s1"]);
  const step = store.bindSpawn("s1", "thr-9");
  expect(step).toMatchObject({ run_id: run.id, role: "scout", thread_id: "thr-9", status: "running" });
  expect(store.bindSpawn("s1", "thr-9")).toBeNull();
  expect(store.createSpawn({ id: "s3", runId: run.id, role: "scout", managerThreadId: "thr-1" })).toBe(true);
});

test("orch_pr_ready is created empty after the migration and takes only candidate or notified", () => {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  ENGINE_MIGRATIONS.slice(0, ENGINE_MIGRATIONS.findIndex((statement) => statement.includes("orch_pr_ready"))).forEach((statement, index) => {
    db.exec(statement);
    db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(index + 1, "then");
  });
  db.prepare(
    `INSERT INTO orch_runs (id, task_key, chain, state, status, manager_thread_id,
       worktree_env_id, project_id, profile_version, created_at)
     VALUES ('run-old', 'OR-1', 'oneshot', 'watcher', 'active', 'thr-1', 'env-1', 'proj_x', 'sha', 1)`,
  ).run();
  migrateEngine(db);
  migrateEngine(db);
  const store = createRunStore(db);
  expect(store.getRun("run-old")).toMatchObject({ id: "run-old", state: "watcher" });
  expect(store.listReady()).toEqual([]);
  store.setReadyCandidate("run-old", "head-1");
  expect(store.getReady("run-old")).toMatchObject({ state: "candidate", head: "head-1", item_id: null });
  store.setReadyNotified("run-old", "head-1", "inbx-1");
  expect(store.getReady("run-old")).toMatchObject({ state: "notified", item_id: "inbx-1" });
  expect(() => db.prepare("UPDATE orch_pr_ready SET state = 'other' WHERE run_id = 'run-old'").run()).toThrow();
  store.deleteReady("run-old");
  expect(store.getReady("run-old")).toBeUndefined();
});

function legacyDb() {
  const db = new Database(":memory:");
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  const cutoff = ENGINE_MIGRATIONS.findIndex((statement) => statement.includes("task_id"));
  ENGINE_MIGRATIONS.slice(0, cutoff).forEach((statement, index) => {
    db.exec(statement);
    db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(index + 1, "then");
  });
  return db;
}

function legacyRun(db: Database.Database, id: string, taskKey: string, createdAt: number, status = "active") {
  db.prepare(
    `INSERT INTO orch_runs (id, task_key, chain, state, status, manager_thread_id,
       worktree_env_id, project_id, profile_version, created_at)
     VALUES (?, ?, 'research', 'scout', ?, 'thr-1', 'env-1', 'proj_x', 'sha', ?)`,
  ).run(id, taskKey, status, createdAt);
}

function trackerOf(db: Database.Database) {
  const tasks = createTasksStore(db as never);
  const original = tasks.createProject({ name: "Orchestrator", prefix: "OR", color: "blue" });
  const other = tasks.createProject({ name: "Other", prefix: "NEW", color: "red" });
  return { tasks, original, other };
}

const NEW_RUN = {
  chain: "research",
  state: "scout",
  managerThreadId: "thr-1",
  worktreeEnvId: "env-1",
  worktreePath: "/tmp/x",
  worktreeBranch: "b",
  projectId: "proj_x",
  profileVersion: "sha",
  profileSnapshot: "{}",
};

test("runs and managers created before the task id column are backfilled", () => {
  const db = legacyDb();
  const { tasks, original, other } = trackerOf(db);
  const alive = tasks.createTask({ projectId: original.id, title: "Alive" });
  const moved = tasks.createTask({ projectId: original.id, title: "Moved" });
  tasks.moveTaskToProject(moved.id, other.id);
  legacyRun(db, "run-alive", alive.key, 1);
  legacyRun(db, "run-moved", moved.key, 2);
  legacyRun(db, "run-gone", "ZZ-9", 3);
  db.prepare(
    "INSERT INTO orch_managers (thread_id, project_id, task_key, created_at) VALUES ('thr-m', 'proj_x', ?, 1)",
  ).run(alive.key);
  migrateEngine(db);
  migrateEngine(db);
  backfillTaskIds(db);
  backfillTaskIds(db);
  const store = createRunStore(db);
  expect(store.getRun("run-alive")).toMatchObject({ task_id: alive.id });
  expect(store.getRun("run-moved")).toMatchObject({ task_id: moved.id });
  expect(store.getRun("run-gone")).toMatchObject({ task_id: null });
  expect(store.getManager("thr-m")).toMatchObject({ task_id: alive.id });
  const movedNow = tasks.getTask(moved.id)!;
  expect(movedNow.key).not.toBe(moved.key);
  expect(store.activeRunForTask({ id: moved.id, key: movedNow.key })?.id).toBe("run-moved");
  expect(store.activeRunForTask({ id: moved.id, key: moved.key })?.id).toBe("run-moved");
  expect(store.listEvents("run-gone")).toEqual([]);
  expect(store.activeRunForTask({ id: "unrelated", key: "ZZ-9" })?.id).toBe("run-gone");
  expect(store.activeRunForTask({ id: "unrelated", key: "ZZ-8" })).toBeUndefined();
});

test("two legacy active runs of one moved task keep the oldest and flag the other", () => {
  const db = legacyDb();
  const { tasks, original, other } = trackerOf(db);
  const task = tasks.createTask({ projectId: original.id, title: "Twice" });
  const oldKey = task.key;
  const moved = tasks.moveTaskToProject(task.id, other.id).task;
  legacyRun(db, "run-old", oldKey, 1);
  legacyRun(db, "run-new", moved.key, 2);
  migrateEngine(db);
  expect(() => backfillTaskIds(db)).not.toThrow();
  backfillTaskIds(db);
  const store = createRunStore(db);
  expect(store.getRun("run-old")).toMatchObject({ task_id: task.id, status: "active" });
  expect(store.getRun("run-new")).toMatchObject({ task_id: null, status: "active" });
  expect(store.listEvents("run-new").map((event) => event.kind)).toEqual(["task_identity_conflict"]);
  expect(store.listEvents("run-old")).toEqual([]);
});

test("backfill is a no-op without tracker tables", () => {
  const db = legacyDb();
  legacyRun(db, "run-old", "OR-1", 1);
  migrateEngine(db);
  expect(() => backfillTaskIds(db)).not.toThrow();
  expect(createRunStore(db).getRun("run-old")).toMatchObject({ task_id: null });
});

test("a second active run for one task id is rejected by the store", () => {
  const db = new Database(":memory:");
  migrateEngine(db);
  const store = createRunStore(db);
  const first = store.createRun({ ...NEW_RUN, taskKey: "OR-1", taskId: "t-1" });
  expect(() => store.createRun({ ...NEW_RUN, taskKey: "NEW-1", taskId: "t-1" })).toThrow(ActiveRunExistsError);
  expect(store.createRun({ ...NEW_RUN, taskKey: "OR-2", taskId: "t-2" }).task_id).toBe("t-2");
  expect(store.finishRun(first.id, "done")).toBe(true);
  const second = store.createRun({ ...NEW_RUN, taskKey: "NEW-1", taskId: "t-1" });
  expect(second.id).not.toBe(first.id);
  expect(store.blockRun(second.id)).toBe(true);
  expect(store.createRun({ ...NEW_RUN, taskKey: "NEW-1", taskId: "t-1" }).status).toBe("active");
});

test("old runs stay readable after the gate migration and orch_gates takes only its four states", () => {
  const db = oldDb("CREATE TABLE IF NOT EXISTS orch_gates");
  db.prepare(
    `INSERT INTO orch_runs (id, task_key, chain, state, status, manager_thread_id,
       worktree_env_id, project_id, profile_version, created_at)
     VALUES ('run-old', 'OR-1', 'research', 'scout', 'active', 'thr-1', 'env-1', 'proj_x', 'sha', 1)`,
  ).run();
  migrateEngine(db);
  migrateEngine(db);
  const store = createRunStore(db);
  expect(store.getRun("run-old")).toMatchObject({ fix_pushes: 0, pushed_head: null, pr_text_sha: null });
  expect(db.prepare("SELECT COUNT(*) AS n FROM orch_gates").get()).toEqual({ n: 0 });
  const insert = db.prepare(
    "INSERT INTO orch_gates (id, run_id, head, command, state, started_at) VALUES (?, 'run-old', 'abc', 'true', ?, 1)",
  );
  for (const state of ["running", "green", "red", "lost"]) insert.run(`g-${state}`, state);
  expect(() => insert.run("g-bad", "done")).toThrow();
});

test("databases of the previous shape gain the retro tables and the request start column", () => {
  const db = new Database(":memory:");
  const before = ENGINE_MIGRATIONS.findIndex((statement) => statement.includes("pr_text_sha"));
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  ENGINE_MIGRATIONS.slice(0, before + 1).forEach((statement, index) => {
    db.exec(statement);
    db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(index + 1, "then");
  });
  db.prepare("INSERT INTO orch_managers (thread_id, project_id, task_key, created_at) VALUES ('thr-old', 'p', 'OR-1', 5)").run();
  migrateEngine(db);
  migrateEngine(db);
  const store = createRunStore(db);
  expect(store.getManager("thr-old")).toMatchObject({ requested_at: null, created_at: 5 });
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
    (row) => row.name,
  );
  for (const name of [
    "orch_ci_runs",
    "orch_ci_snapshots",
    "orch_retro_epic",
    "orch_retro_cards",
    "orch_retro_cases",
    "orch_retro_runs",
    "orch_retro_checks",
    "orch_retro_threads",
  ]) {
    expect(tables).toContain(name);
  }
  const card = db.prepare(
    "INSERT INTO orch_retro_cards (id, dedup_key, task_id, state, fields_json, profile_version, baseline_json, created_at) VALUES (?, 'k', 't', ?, '{}', 'v', '{}', 1)",
  );
  card.run("c1", "filed");
  expect(() => card.run("c2", "filed")).toThrow();
  expect(() => card.run("c3", "creating")).toThrow();
  db.prepare("UPDATE orch_retro_cards SET state = 'closed' WHERE id = 'c1'").run();
  expect(() => card.run("c4", "filed")).not.toThrow();
  store.addRetroThread("thr-retro");
  expect(store.isRetroThread("thr-retro")).toBe(true);
  expect(store.isRetroThread("thr-other")).toBe(false);
});

test("the request start is the earliest capture across the Managers of the task and its epic", () => {
  const db = new Database(":memory:");
  migrateEngine(db);
  const store = createRunStore(db);
  const manager = (thread: string, key: string, taskId: string, requestedAt: number | null) => {
    store.createManager(thread, "p", key, { epic: false, fixedChain: null, taskId, ...(requestedAt === null ? {} : { requestedAt }) });
  };
  manager("thr-a", "OR-2", "t2", 300);
  manager("thr-b", "OR-2", "t2", 900);
  manager("thr-epic", "OR-1", "t1", 100);
  expect(store.requestStartFor(["t2"])).toEqual({ at: 300, source: "requested" });
  expect(store.requestStartFor(["t2", "t1"])).toEqual({ at: 100, source: "requested" });
  expect(store.requestStartFor(["none"])).toBeNull();
  db.prepare("UPDATE orch_managers SET requested_at = NULL").run();
  const fallback = store.requestStartFor(["t2"]);
  expect(fallback?.source).toBe("manager_created");
});

test("CI snapshots are stored per run and replaced as a whole", () => {
  const db = new Database(":memory:");
  migrateEngine(db);
  const store = createRunStore(db);
  const row = (id: string, conclusion: string | null, status = "completed") => ({
    databaseId: id,
    conclusion,
    status,
    headSha: "h",
    workflowName: "ci",
    createdAt: "2026-12-10T10:00:00Z",
    updatedAt: "2026-12-10T10:05:00Z",
  });
  expect(store.ciSnapshot("r1")).toBeUndefined();
  store.saveCiSnapshot("r1", { fetchedAt: 10, ok: true, error: null, runs: [row("1", "success"), row("2", "failure")] });
  store.saveCiSnapshot("r1", { fetchedAt: 20, ok: true, error: null, runs: [row("1", "success")] });
  expect(store.ciSnapshot("r1")).toMatchObject({ fetched_at: 20, ok: 1 });
  expect(store.listCiRuns("r1")).toHaveLength(1);
  store.saveCiSnapshot("r2", { fetchedAt: 30, ok: false, error: "boom", runs: [] });
  expect(store.ciSnapshot("r2")).toMatchObject({ ok: 0, error: "boom" });
});

test("the A/B stand table and seeded steps work after the migration", () => {
  const db = new Database(":memory:");
  const cutoff = ENGINE_MIGRATIONS.findIndex((statement) => statement.includes("orch_ab "));
  expect(cutoff).toBeGreaterThan(0);
  db.exec("CREATE TABLE orch_schema_version (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)");
  ENGINE_MIGRATIONS.slice(0, cutoff).forEach((statement, index) => {
    db.exec(statement);
    db.prepare("INSERT INTO orch_schema_version (version, applied_at) VALUES (?, ?)").run(index + 1, "then");
  });
  migrateEngine(db);
  migrateEngine(db);
  const store = createRunStore(db);
  store.abPut({ id: "a1", kind: "grader", ref: "thr-g", payload: { role: "planner" } });
  expect(store.abByRef("grader", "thr-g")).toMatchObject({ id: "a1", payload: { role: "planner" } });
  expect(store.abByRef("grader", "other")).toBeUndefined();
  store.abUpdate("a1", { role: "planner", done: true });
  expect(store.abGet("a1")?.payload).toEqual({ role: "planner", done: true });
  expect(store.abList("grader")).toHaveLength(1);
  const run = store.createRun({
    taskKey: "OR-9", taskId: "t-9", chain: "research", state: "scout", managerThreadId: "thr-1", worktreeEnvId: "env-9",
    worktreePath: "/tmp/x", worktreeBranch: "b", projectId: "p", profileVersion: "v", profileSnapshot: "{}",
  });
  const step = store.seedStep({ runId: run.id, role: "scout", artifactPath: "docs/orch/OR-9/research.md", artifactText: "# R", verdict: { status: "ok", summary: "frozen" } });
  expect(store.getStep(step.id)).toMatchObject({ role: "scout", status: "reported", artifact_path: "docs/orch/OR-9/research.md", artifact_text: "# R" });
  expect(store.runningStep(run.id)).toBeUndefined();
});
