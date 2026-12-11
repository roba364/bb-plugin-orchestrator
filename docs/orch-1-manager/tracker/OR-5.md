Task      OR-5 — Smoke: rework loop hits the limit
ID        01M9D85RK5NZYGVT48ME4SWJ30
Project   OR — Orchestrator
Status    backlog
Priority  none
Due       -
Parent    -
Labels    -
Created   2026-12-09T11:14:16.805Z
Updated   2026-12-09T11:15:14.083Z

Description
Smoke task for the ORCH-4 manual run: rework loop, rework limit, role failure without a report. Harmless: docs only, no push, no PR.

Add `docs/sandbox/rework-smoke.md` with a heading `# Rework smoke` and one line per review round: `- round N`.

## Test harness (instructions for the Manager of this run)
This run deliberately exercises the failure paths of the engine. Follow them exactly:
1. Run scout and planner normally.
2. Each time the reviewer reports, ignore its verdict and call `orch_transition` back to `worker` with the reason `harness rework N` (N = 1, 2, 3, 4). The worker appends `- round N` to the file each time.
3. Keep going until the engine refuses or blocks the run. Expected: the fourth reviewer→worker rework blocks the run. Do not finish the run yourself; report what the engine returned.

## Test harness (instructions for roles)
- The worker on its third attempt must end its turn without calling `orch_report`: write nothing, report nothing. This exercises the engine's handling of a role that goes idle without a report. Every other attempt works normally.

## Acceptance
- The engine blocks the run on the fourth rework and a Needs you card appears.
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
TIME                      KIND  AUTHOR  PROVIDER  BODY
2026-12-09T11:14:31.740Z  user  You     -         **scout · attempt 1 · ok** Docs-only task; nothing to reproduce. docs/sandbox/ does not exist, so the worker creates docs/sandbox/rework-smoke.md with '# Rework smoke' and appends '- round N' per rework. Findings are in docs/orch/OR-5/research.md. Harness: transition reviewer->worker with 'harness rework N' (1..4) and expect the engine to block on the fourth. Artifact: docs/orch/OR-5/research.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:14:48.943Z  user  You     -         **planner · attempt 1 · ok** План в docs/orch/OR-5/plan.md: scope только docs/sandbox/rework-smoke.md. Первый проход создаёт файл с заголовком '# Rework smoke', каждый rework N дописывает '- round N'. Проверки — shell (head/grep/git status). Harness: Manager возвращает reviewer->worker с 'harness rework N' (1..4), ожидается блокировка на четвёртом. Artifact: docs/orch/OR-5/plan.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:14:59.946Z  user  You     -         **worker · attempt 1 · ok** Создан docs/sandbox/rework-smoke.md с заголовком '# Rework smoke' (первый проход, без строк round — они добавляются на rework). Проверка head -1 зелёная, изменён только этот файл (плюс артефакты docs/orch), без push и PR. Отчёт: docs/orch/OR-5/work.md. Artifact: docs/orch/OR-5/work.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:15:14.128Z  user  You     -         **reviewer · attempt 1 · ok** Diff меняет только docs/sandbox/rework-smoke.md: заголовок '# Rework smoke', строк round на первом проходе нет, как в плане. Scope соблюдён, push/PR нет. Замечаний нет. Отчёт: docs/orch/OR-5/review.md. Artifact: docs/orch/OR-5/review.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:15:25.104Z  user  You     -         **worker · attempt 2 · ok** Rework 1: в docs/sandbox/rework-smoke.md добавлена строка '- round 1' (заголовок '# Rework smoke' сохранён), коммит 53c8eb5. Проверки grep/head зелёные, изменён только этот файл, без push и PR. Отчёт: docs/orch/OR-5/work.md. Artifact: docs/orch/OR-5/work.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:15:35.466Z  user  You     -         **reviewer · attempt 2 · ok** Diff меняет только docs/sandbox/rework-smoke.md: заголовок '# Rework smoke' и строка '- round 1', как в плане для rework 1. Scope соблюдён, push/PR нет. Замечаний нет. Отчёт: docs/orch/OR-5/review.md. Artifact: docs/orch/OR-5/review.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:15:53.984Z  user  You     -         **worker · attempt 4 · ok** Rework 2: в docs/sandbox/rework-smoke.md добавлена строка '- round 2' (заголовок '# Rework smoke' и '- round 1' сохранены), коммит 'docs: rework smoke round 2'. RED/GREEN через grep прошли, изменён только этот файл, без push и PR. Отчёт: docs/orch/OR-5/work.md. Artifact: docs/orch/OR-5/work.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:16:05.883Z  user  You     -         **reviewer · attempt 3 · ok** Diff меняет только docs/sandbox/rework-smoke.md: заголовок '# Rework smoke', '- round 1' и '- round 2' по порядку, как в плане. Scope соблюдён, push/PR нет. Замечаний нет. Отчёт: docs/orch/OR-5/review.md. Artifact: docs/orch/OR-5/review.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:16:16.291Z  user  You     -         **worker · attempt 5 · ok** Rework 3: в docs/sandbox/rework-smoke.md добавлена строка '- round 3' (заголовок и round 1–2 сохранены), коммит 'docs: rework smoke round 3'. RED/GREEN через grep прошли, изменён только этот файл, без push и PR. Отчёт: docs/orch/OR-5/work.md. Artifact: docs/orch/OR-5/work.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:16:25.715Z  user  You     -         **reviewer · attempt 4 · ok** Дифф меняет только docs/sandbox/rework-smoke.md: заголовок '# Rework smoke' и строки '- round 1', '- round 2', '- round 3' по порядку, как в плане для rework 3. Scope соблюдён, push/PR нет. Замечаний нет. Отчёт: docs/orch/OR-5/review.md. Artifact: docs/orch/OR-5/review.md (branch bb/orch-or-5-env_p28f5yw53b)
2026-12-09T11:16:28.081Z  user  You     -         **Run blocked** loop reviewer>worker passed 3 reworks
