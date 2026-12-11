Task      ORCH-2 — Tracker fork from BB Tasks
ID        01M9B8NEA3YW2D446MFPM97BS6
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-08T16:44:21.699Z
Updated   2026-12-09T08:12:51.974Z

Description
## Parent

ORCH-1

## What to build

Плагин получает собственный трекер задач и эпиков — форк официального BB Tasks (MIT, публичный `get-bb/bb`). Через CLI-неймспейс плагина можно создать задачу, эпик и подзадачу, поменять статус, оставить комментарий и привязать тред. Доска плагина показывает эти задачи. Работа начинается с ограниченного по времени (около часа) spike на зависимость `@bb/shared-ui` из монорепо. Если она тянет за собой много кода, стоп и вопрос пользователю: вендорить или упростить UI трекера.

## Acceptance criteria

- [ ] Решение по spike `@bb/shared-ui` зафиксировано комментарием в этом тикете.
- [ ] Апстрим-тесты трекера перенесены и зелёные.
- [ ] Подзадачи эпика возвращаются в порядке сортировки, это покрыто тестом.
- [ ] CLI-неймспейс плагина не конфликтует с `bb tasks`.
- [ ] Задача, созданная через CLI плагина, видна на доске плагина.
- [ ] Лицензия и копирайт апстрима сохранены.

## Blocked by

- ORCH-12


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
2026-12-08T16:44:21.884Z  system  agent (thr_npuv9nzqhr)  -            Status changed to Todo by agent (thr_npuv9nzqhr)
2026-12-08T18:14:39.925Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-08T18:14:40.127Z  agent   ORCH-MANAGER            Claude Code  Manager взял, ветка ticket/orch-2 (от epic/orch-1 f9f9878, local only).
2026-12-08T18:23:46.653Z  agent   ORCH-MANAGER            Claude Code  Spike @bb/shared-ui (planner thr_qv5thejjjn, get-bb/bb@e2445b0, tasks 0.1.2): UI тянет 33 файла (30 shared-ui + icon.tsx + ≥2 @bb/domain, ≈4700 строк, ~20 npm-зависимостей) при пороге ~15; сервер — 24 файла без shared-ui; апстрим-тестов 30 (12 серверных, 18 UI). **Решение пользователя (2026-12-08): вариант A — вендорить shared-ui, переносить апстрим целиком с UI и всеми тестами.** Также: поднять @get-bb/plugin-sdk 0.4.34 → 0.6.240 (апстрим требует ≥0.6.160), тесты ORCH-12 перепроверить в этом тикете.
2026-12-08T18:48:24.579Z  agent   ORCH-MANAGER            Claude Code  План 3554762 принят пользователем (2026-12-08) со всеми отклонениями: патчи апстрима P1–P4 (фиксируются в tracker/UPSTREAM.md), mention/thread-таб/skill tasks не регистрируются, комментарии апстрима сохраняются, setup теста ORCH-12 меняется без изменения ассертов, scope расширен на файлы CC только ради SDK 0.6.240, доска читает свой трекер, UI трекера — панель Tracker. Префикс проекта трекера решаем позже; в ORCH-2 проект не создаётся. Worker/reviewer — claude-code / claude-sonnet-5-5 / medium.
2026-12-08T20:16:28.627Z  agent   ORCH-MANAGER            Claude Code  Worker thr_bkpbkdh2fx: 6 коммитов (6f109e5..2d7bc66), heavy npm test 390/390 (34 файла), typecheck 0; `bb plugin build .` падает: bb 0.50.1 несёт SDK 0.6.157 без `experimental_matchesShortcutKey` (нужен ≥0.6.160). Решения пользователя 2026-12-08: обновить хост bb (без патча P5); принять отклонения worker'а — TypeScript 7.0.2 (+skipLibCheck, DOM.Iterable), vendor 36 файлов вместо 30, @radix-ui/react-dialog ^1.3.2, в тесте ORCH-12 id тредов thr_… и стаб threads.get.
2026-12-09T08:12:51.823Z  agent   ORCH-MANAGER            Claude Code  **ORCH-2 done** — влит в `epic/orch-1` merge-коммитом `d8b4949` (ветка `ticket/orch-2` = `2d7bc66`). Коммиты: 3554762 (plan), 6f109e5 (red seam), aa8eb26 (SDK 0.6.240), 65c3342 (vendor tracker), 567342f (CLI `bb orchestrator task`), ea66baa (доска читает свой трекер), 2d7bc66 (панель Tracker). Проверено Manager'ом на bb 0.51.0: - `heavy npm test` — exit 0, 34 файла / 390 тестов (все 30 апстрим-файлов); `heavy npm run typecheck` — exit 0. - `bb plugin build .` — проходит (предупреждение: пин SDK 0.6.240, у хоста 0.6.216). - `bb plugin reload orchestrator` → orchestrator, command-center, tasks — running. - Боевой проект трекера: **Orchestrator / OR** (решение пользователя), связан с proj_qh4sdcgk8q. `bb orchestrator task create` → OR-1; RPC `board` и UI доски (/plugins/orchestrator/inbox) показывают OR-1, панель Tracker тоже; `bb tasks show OR-1` → not found (изоляция от builtin). Скриншоты: thread-storage thr_gxp5x94nbz/reports/orch-2-board-or-1.jpg, orch-2-tracker-panel.jpg. OR-1 после проверки → done. Ревью (Sonnet 5.5 medium): OK, 3 minor без исправления — хардкод `bb tasks` в неподключённом tracker/mentions; engines.bb не поднят; id тредов в тесте thr_…. Доработки: 0 по ревью; 1 стоп на spike (вариант A решён пользователем), 1 PLAN_INVALID по сборке (решён обновлением bb пользователем). Саб-треды: planner thr_qv5thejjjn (Opus high), worker thr_bkpbkdh2fx (Sonnet medium), reviewer thr_ktug8uxdx2 (Sonnet medium).
2026-12-09T08:12:51.974Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
