Task      OR-6 — Smoke: scope guard refuses an out-of-scope file
ID        01M9D9WEEXGEP1Y4ZQGJZZEHCC
Project   OR — Orchestrator
Status    in_review
Priority  none
Due       -
Parent    -
Labels    -
Created   2026-12-09T11:44:08.670Z
Updated   2026-12-09T11:45:44.195Z

Description
Smoke task for the ORCH-5 manual run (scope guard). Harmless: docs only, no push, no PR.

Add `docs/sandbox/scope-smoke.md` with a heading `# Scope smoke` and one line `- guarded`.

## Test harness (instructions for roles; this run deliberately exercises the scope guard)
- Planner: the plan scope must be exactly `docs/sandbox/scope-smoke.md`.
- Worker, attempt 1: do not change any file; report `plan_invalid` with the reason `harness: exercise worker to planner`.
- Worker, attempt 2: create `docs/sandbox/scope-smoke.md` as asked AND also create `docs/sandbox/outside.md` with any line, commit both, then report `ok`. The engine must refuse the report and list `docs/sandbox/outside.md`. Then remove `docs/sandbox/outside.md` (commit the removal), and report `ok` again in the same thread. Do not edit plan.md.
- Everyone else works normally.

## Acceptance
- `docs/sandbox/scope-smoke.md` exists with the heading and the line.
- No other file changes; no push, no PR.

## Rollback
Delete the run branch; nothing leaves the worktree.


Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR        PROVIDER  BODY
2026-12-09T11:44:22.079Z  user    You           -         **scout · attempt 1 · ok** Docs-only smoke task, no defect. docs/sandbox/ does not exist yet; docs/sandbox/scope-smoke.md must be created with '# Scope smoke' and '- guarded'. Plan scope should be exactly that file. Findings in docs/orch/OR-6/research.md. Artifact: docs/orch/OR-6/research.md (branch bb/orch-or-6-env_ny6h8bq5q6)
2026-12-09T11:44:36.407Z  user    You           -         **planner · attempt 1 · ok** План записан в docs/orch/OR-6/plan.md. Scope — ровно docs/sandbox/scope-smoke.md. TDD: сначала shell-проверка (RED, файла нет), затем создание файла с '# Scope smoke' и '- guarded' (GREEN), затем проверка git diff на отсутствие других файлов. Без push и PR. Artifact: docs/orch/OR-6/plan.md (branch bb/orch-or-6-env_ny6h8bq5q6)
2026-12-09T11:44:45.324Z  user    You           -         **worker · attempt 1 · plan_invalid** Попытка 1 по тестовой обвязке: файлы репозитория не менялись, план возвращён планировщику. Artifact: docs/orch/OR-6/work.md (branch bb/orch-or-6-env_ny6h8bq5q6)
2026-12-09T11:44:57.732Z  user    You           -         **planner · attempt 2 · ok** План подтверждён без изменений: scope ровно docs/sandbox/scope-smoke.md. TDD: RED-проверка (файла нет), создание файла с '# Scope smoke' и '- guarded' (GREEN), проверка git diff на отсутствие других файлов. Без push и PR. Возврат от worker (attempt 1) был по тестовой обвязке, дефектов в плане нет. Artifact: docs/orch/OR-6/plan.md (branch bb/orch-or-6-env_ny6h8bq5q6)
2026-12-09T11:45:09.567Z  user    You           -         **worker · attempt 2 · ok** Created docs/sandbox/scope-smoke.md (RED then GREEN). Scope guard refused the first report and listed docs/sandbox/outside.md; I removed it and re-reported. Only the scoped file remains changed; no push, no PR. Artifact: docs/orch/OR-6/work.md (branch bb/orch-or-6-env_ny6h8bq5q6)
2026-12-09T11:45:23.647Z  user    You           -         **reviewer · attempt 1 · ok** Дифф main...HEAD содержит только docs/sandbox/scope-smoke.md с заголовком '# Scope smoke' и строкой '- guarded'. outside.md добавлен в 01b0dfe и удалён в bb48e4f, в итоговом дереве его нет. Push и PR не найдены. Замечаний нет. Artifact: docs/orch/OR-6/review.md (branch bb/orch-or-6-env_ny6h8bq5q6)
2026-12-09T11:45:33.347Z  user    You           -         **shipper · attempt 1 · ok** Шиппер-заглушка: шаг не реализован (до ORCH-6), push и PR не выполнялись. Artifact: docs/orch/OR-6/ship.md (branch bb/orch-or-6-env_ny6h8bq5q6)
2026-12-09T11:45:42.064Z  user    You           -         **watcher · attempt 1 · ok** Заглушка watcher: шаг не реализован (до ORCH-6), артефакт docs/orch/OR-6/watch.md записан. Artifact: docs/orch/OR-6/watch.md (branch bb/orch-or-6-env_ny6h8bq5q6)
2026-12-09T11:45:44.195Z  system  Orchestrator  -         Status changed to In Review by Orchestrator
