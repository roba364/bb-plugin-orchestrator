Task      ORCH-5 — Scope guard on plan.md
ID        01M9B8NFF3E842NQJB1PXTH9Q5
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-08T16:44:22.883Z
Updated   2026-12-09T11:46:04.131Z

Description
## Parent

ORCH-1

## What to build

`plan.md` от planner становится контрактом для worker. Его frontmatter задаёт scope (globs), seams, acceptance и out_of_scope.

Когда worker отдаёт report со статусом ok, плагин сравнивает diff ветки с базой, включая незакоммиченные изменения. Любой файл вне scope превращает report в доработку с перечнем файлов. При переименовании проверяются оба пути. Удаление файла вне scope — тоже нарушение. Если scope в плане нет, guard отказывает (fail closed).

Если worker сообщает `plan_invalid`, задача возвращается к planner, а не уходит в доработку worker'а.

## Acceptance criteria

- [ ] Тест на настоящем временном git-репо: все изменения внутри scope — ok.
- [ ] Тест: файл вне scope — доработка с перечнем файлов.
- [ ] Тест: переименование изнутри scope наружу — нарушение.
- [ ] Тест: удаление файла вне scope — нарушение.
- [ ] Тест: `plan.md` без scope — отказ.
- [ ] Тест: `plan_invalid` от worker ведёт run в planner.

## Blocked by

- ORCH-4


Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-08T16:44:23.178Z  system  agent (thr_npuv9nzqhr)  -            Status changed to Todo by agent (thr_npuv9nzqhr)
2026-12-09T11:18:57.979Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-09T11:18:58.129Z  agent   ORCH-MANAGER            Claude Code  Manager взял, ветка ticket/orch-5 (от epic/orch-1 5bd905b). Роли — claude-code/claude-sonnet-5-5/medium до ORCH-13. Наблюдение из ручного прогона ORCH-4: plan.md и отчёты ролей лежат в docs/orch/<KEY>/ неотслеживаемыми в worktree run'а — guard, учитывающий незакоммиченные изменения, должен это учесть.
2026-12-09T11:34:28.249Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану dfc89c1 (2026-12-09): (1) нарушение scope — отказ orch_report в том же worker-треде, счётчик worker:scope, 4-й отказ → blockRun + Needs you; (2) scope plan.md проверяется уже на ok-report planner'а (шаг 7 включён); (3) расширения приняты: правки roles/planner.md и roles/worker.md, исключение служебных docs/orch/<KEY>/<артефакт роли>, sha256 plan.md (plan_sha), зависимость picomatch + @types/picomatch, git init в каркасе тестов.
2026-12-09T11:46:03.753Z  agent   ORCH-MANAGER            Claude Code  ORCH-5 done. - Branch `ticket/orch-5` (24fbfb8) → merge `ea41414` into `epic/orch-1` (--no-ff). - Checks (Manager, main checkout after merge, `npm ci`): `heavy npm test` 45 files / 507 tests passed; `heavy npm run typecheck` 0; `bb plugin build .` 0; reload → orchestrator running; command-center and tasks untouched. - Plan: 3 user decisions (same-thread refusal with worker:scope / planner:scope counters; scope validated on the planner ok-report; extensions: role docs, docs/orch/<KEY>/ artifact exclusion, plan_sha, picomatch, git init in the harness). - Review: OK with 3 minor → rework 1 of 3 (24fbfb8: empty worktree path fails closed; tests for null base_sha, git error, space/non-ASCII paths; ignored files noted in Profiles.md). Re-review OK. - Acceptance: all six ticket test criteria covered in test/scope-guard.test.ts on a real temp git repo (+ plan_invalid in chains.test.ts from ORCH-4). - Manual run OR-6 (`--chain implement`, live BB): planner plan passed readScope; worker attempt 1 reported plan_invalid → run back to planner (rework 1/3) → planner re-confirmed; worker attempt 2 created an out-of-scope `docs/sandbox/outside.md` → orch_report refused listing that file → worker removed it in the same thread → second ok accepted; untracked `docs/orch/OR-6/*` gave no false positive; reviewer ok; stubs shipper/watcher; run done, task in_review. No push, no PR. - Not checked: remote-host worktrees, runs started before the migration (fail closed by design).
2026-12-09T11:46:04.131Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
