**ORCH-2 done** — влит в `epic/orch-1` merge-коммитом `d8b4949` (ветка `ticket/orch-2` = `2d7bc66`).

Коммиты: 3554762 (plan), 6f109e5 (red seam), aa8eb26 (SDK 0.6.240), 65c3342 (vendor tracker), 567342f (CLI `bb orchestrator task`), ea66baa (доска читает свой трекер), 2d7bc66 (панель Tracker).

Проверено Manager'ом на bb 0.51.0:
- `heavy npm test` — exit 0, 34 файла / 390 тестов (все 30 апстрим-файлов); `heavy npm run typecheck` — exit 0.
- `bb plugin build .` — проходит (предупреждение: пин SDK 0.6.240, у хоста 0.6.216).
- `bb plugin reload orchestrator` → orchestrator, command-center, tasks — running.
- Боевой проект трекера: **Orchestrator / OR** (решение пользователя), связан с proj_qh4sdcgk8q. `bb orchestrator task create` → OR-1; RPC `board` и UI доски (/plugins/orchestrator/inbox) показывают OR-1, панель Tracker тоже; `bb tasks show OR-1` → not found (изоляция от builtin). Скриншоты: thread-storage thr_gxp5x94nbz/reports/orch-2-board-or-1.jpg, orch-2-tracker-panel.jpg. OR-1 после проверки → done.

Ревью (Sonnet 5.5 medium): OK, 3 minor без исправления — хардкод `bb tasks` в неподключённом tracker/mentions; engines.bb не поднят; id тредов в тесте thr_….
Доработки: 0 по ревью; 1 стоп на spike (вариант A решён пользователем), 1 PLAN_INVALID по сборке (решён обновлением bb пользователем).
Саб-треды: planner thr_qv5thejjjn (Opus high), worker thr_bkpbkdh2fx (Sonnet medium), reviewer thr_ktug8uxdx2 (Sonnet medium).
