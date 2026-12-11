Ты — planner тикета ORCH-4 «Full chains and transition guard» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-4` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикет: `bb tasks show ORCH-4` — What to build, Acceptance (включая перенесённые истории 39–40) и комментарии (перенесённые minor из ревью ORCH-3: гонка check-then-act в orch_start_run/orch_spawn_role; сужение выдачи orch_report до ролей из профилей; тесты дубля/чужого report; модели новых ролей).
2. Спека: `bb tasks show ORCH-1` — Transition rule, Spawning, Default chains, Testing Decisions; комментарии ORCH-1 (матрица моделей не согласована, модели — ORCH-13).
3. Итог ORCH-3: `docs/orch/ORCH-3/plan.md`, `bb tasks show ORCH-3` (комментарии: что сделано, решения, ручной прогон), код `engine/`, `roles/`, `profiles/Profiles.md`, тесты `test/engine.test.ts`, `test/profiles.test.ts`, `test/store.test.ts`.
4. Черновой план (справочно): `~/.bb/thread-storage/thr_npuv9nzqhr/reports/2026-12-08-orchestrator-mvp-plan.md` — Task 4, 5, 9 (части ORCH-4).
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`), без комментариев в нашем коде, задачи run'ов — в трекере плагина (OR).

## Решения пользователя для ORCH-4
- Роли planner, worker, reviewer и заглушки shipper/watcher во frontmatter: claude-code / claude-sonnet-5-5 / medium с YAML-пометкой «temporary until ORCH-13» (как у scout).
- Shipper и watcher — заглушки (настоящие — ORCH-6).

## План должен закрыть
- Формат transitions/back-edges и подсчёт доработок «на петлю» (что такое петля), `max_rework: 3`, blocked + карточка Needs you (через существующий механизм доски).
- `orch_transition` (или как переход выражен в tools) — отказ с списком разрешённых, событие `transition_rejected`, состояние run не меняется.
- idle/failed без report: как плагин узнаёт (thread events в SDK), шаг failed, сообщение Manager'у, засчёт доработки.
- Дубль report и чужой report; гонка check-then-act (резерв run/step до await); сужение выдачи orch_report.
- Истории 39–40: отказ нового run при битых профилях; in-flight run продолжает на своей версии профиля — как хранить/кэшировать определения по версии.
- Бриф следующей роли: ссылки на прошлые артефакты и причину отката (спека история 18).
- Тест на поставляемые профили (planner во всех цепочках кроме research; implement запрещает worker → shipper).
- Что проверяется только ручным прогоном Manager'ом.

## Результат
`docs/orch/ORCH-4/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы. Отклонение без согласования не закладывай как решённое — вынеси вопросом.
