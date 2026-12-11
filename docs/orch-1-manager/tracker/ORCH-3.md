Task      ORCH-3 — Tracer bullet: research run end-to-end
ID        01M9B8NEP6EN1AYEDQWRB2YEMR
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-08T16:44:22.086Z
Updated   2026-12-09T09:44:55.755Z

Description
## Parent

ORCH-1

## What to build

Сквозной tracer bullet на самой короткой цепочке `research`. Команда `/orchestrator <ключ задачи>` запускает Manager-тред. Manager вызывает `orch_start_run` (run плюс managed worktree на задачу) и `orch_spawn_role scout`. Плагин спавнит саб-тред под Manager с provider, model и reasoning из frontmatter роли. Scout пишет `research.md` и завершается `orch_report`.

Плагин валидирует вердикт по схеме роли, кладёт сводку комментарием в задачу, пишет шаг и события в журнал и шлёт вердикт Manager'у. Manager завершает run, задача уходит в in_review.

Загрузчик профилей (seam 2) читает каталог ролей и `Profiles.md` и возвращает либо определения ролей и цепочек с версией (git SHA), либо список ошибок.

## Acceptance criteria

- [ ] Загрузчик: тесты на разбор frontmatter роли, на разбор цепочек, на тело роли как промпт и на ошибки (неизвестное состояние, отсутствующая роль, нет `max_rework`).
- [ ] Через testing host: спавн scout получает настройки роли, родителя-Manager и окружение worktree задачи.
- [ ] Через testing host: report проходит валидацию схемы, на задаче появляется комментарий, Manager получает сообщение с вердиктом.
- [ ] Run хранит версию профиля, с которой стартовал.
- [ ] В репо плагина лежат роли `manager` и `scout` и `Profiles.md` с цепочкой `research`, загрузчик принимает их без ошибок.
- [ ] Ручной прогон: `/orchestrator` на research-задаче в ORCH доходит до in_review с артефактом.

## Blocked by

- ORCH-12
- ORCH-2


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
2026-12-08T16:44:22.271Z  system  agent (thr_npuv9nzqhr)  -            Status changed to Todo by agent (thr_npuv9nzqhr)
2026-12-09T09:15:45.204Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-09T09:15:45.358Z  agent   ORCH-MANAGER            Claude Code  Manager взял, ветка ticket/orch-3 (от epic/orch-1 d8b4949). Решения пользователя 2026-12-09: до ORCH-13 роли во frontmatter временно manager = claude-code/claude-opus-5-5/medium, все саб-роли (scout и далее) = claude-code/claude-sonnet-5-5/medium (заменяется в ORCH-13); задачи run'ов живут в трекере плагина (проект Orchestrator/OR), ручной прогон — на research-задаче OR-n, а не в BB Tasks ORCH.
2026-12-09T09:29:30.896Z  agent   ORCH-MANAGER            Claude Code  План 7e8ef9c принят пользователем (2026-12-09): лаунчер /orchestrator → bb orchestrator start → отдельный Manager-тред (модель из manager.md); tools по роли через bb.agents.configure; orch_managers + project_id; путь артефакта фиксирует плагин (docs/orch/<KEY>/research.md); версия профиля = git HEAD без dirty; минимальный guard (полный — ORCH-4); правка двух ассертов ORCH-12. Ветка worktree — та, что выдал провайдер, фактическое имя пишется в run; orch/<KEY> решаем в ORCH-6. Истории 39–40 (отказ новых run при битых профилях, in-flight run на своей версии) перенесены в ORCH-4.
2026-12-09T09:44:55.605Z  agent   ORCH-MANAGER            Claude Code  **ORCH-3 done** — влит в `epic/orch-1`: `a55c5d1` (реализация f5244e3..f7b765a) и `8fe5fbe` (фиксы ручного прогона 516bff7..453fa0c). Проверено Manager'ом: `heavy npm test` 37 файлов / 424 теста, `heavy npm run typecheck` 0, `bb plugin build .` 0; `bb plugin reload orchestrator` → orchestrator, command-center, tasks running. Ручной прогон: - #1 (OR-2): цепочка прошла (orch_start_run → scout → orch_report → комментарий → orch_finish → in_review, profileVersion = HEAD), но нашёл 2 бага: Manager/worktree в проекте лаунчера (target-app) вместо linkedBbProjectId; worktree возвращался неготовым (path/branch null, 409 на первом spawn). Исправлено (516bff7, 864620e), ревью нашло утечку worktree при провале ожидания — исправлено (42d7040, 453fa0c). - #2 (OR-3): Manager thr_f24yhy45pg в proj_qh4sdcgk8q, worktree готов сразу, реальная ветка `bb/orch-or-3-env_5deetp38fm`, scout со первой попытки, комментарий со сводкой в OR-3, статус in_review, артефакт docs/orch/OR-3/research.md (копия: thread-storage thr_gxp5x94nbz/reports/orch-3-run-OR-3-research.md). Worktree run'а от дефолтной ветки проекта (main = исходный форк) — ожидаемо. Ревью (Sonnet 5.5 medium): OK; minor в ORCH-4 (гонка check-then-act, сужение выдачи orch_report, тесты дубля/чужого report). Решения пользователя: временные модели (manager Opus medium, саб-роли Sonnet medium до ORCH-13), задачи run'ов в трекере OR, ветка от провайдера, истории 39–40 → ORCH-4. Доработки: manual-run 1, review 1. Саб-треды: planner thr_xgbazbm2ry, worker thr_ssepq6qewu, reviewer thr_78vg346tp2 (все Sonnet 5.5 medium).
2026-12-09T09:44:55.755Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
