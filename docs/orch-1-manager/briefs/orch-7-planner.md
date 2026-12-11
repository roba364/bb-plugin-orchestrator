Ты — planner тикета ORCH-7 «Manager triage, grill and epic mode» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-7` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикет: `bb tasks show ORCH-7` — What to build, Acceptance.
2. Спека: `bb tasks show ORCH-1` — Manager, triage, grill, epic mode, free text, Testing Decisions; комментарии ORCH-1.
3. Итоги ORCH-3..ORCH-6: `docs/orch/ORCH-{3,4,5,6}/plan.md`, закрывающие комментарии в `bb tasks show ORCH-4/5/6`; код `engine/` (tools, transitions, settle, scope, watch, finish, brief), `roles/manager.md`, `skills/` (скилл `/orchestrator`), `profiles/Profiles.md`, CLI `bb orchestrator start <KEY> [--chain <id>]`, трекер плагина `tracker/` (подзадачи: у задачи не больше одного уровня sub-tasks), тесты `test/`.
4. Черновой план (справочно): `~/.bb/thread-storage/thr_npuv9nzqhr/reports/2026-12-08-orchestrator-mvp-plan.md` — части про Manager/триаж/эпик.
5. Правила пользователя для вопросов: `~/.agents/AGENTS.md` (раздел Communication: все вопросы — через интерактивный инструмент AskUserQuestion с 2–4 вариантами, рекомендация первой). Grill-скилл в BB называется `matt-grilling` (в тикете — `/matt-grill-me`); сверь доступное имя.
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`), без комментариев в нашем коде, задачи run'ов — в трекере плагина (OR), модели ролей временно claude-code / claude-sonnet-5-5 / medium до ORCH-13.

## Факты из прошлых тикетов (учти)
- В ORCH-6 пользователь НЕ принял правку `roles/manager.md` там; в ORCH-7 переписывать manager.md — по тикету. Учти guard'ы ORCH-6: orch_finish(done) до merge отказывает, watcher долгоживущий.
- Сейчас выбор цепочки — флаг `--chain` (по умолчанию research); триаж в ORCH-7 должен его заменить/дополнить — реши, оставить ли флаг как ручной override (вопрос, если меняет поведение).
- Задача трекера во время run'а остаётся в `backlog` (статус меняется только при завершении). Если режим эпика требует иного — вынеси вопросом.
- Manager-тред создаётся в bb-проекте, связанном с проектом трекера (`linkedBbProjectId`).

## План должен закрыть
- Триаж: как Manager выбирает цепочку и объявляет её; как это проверяется тестом (seam), что остаётся текстом роли.
- Критерий grill и единственная HITL-точка; как Manager задаёт вопросы пользователю (интерактивный инструмент).
- Режим эпика: `/orchestrator <ключ эпика>` → run первой незакрытой подзадачи, после её завершения (done/in_review? blocked?) — следующей; ветка/PR/свежие саб-треды на каждую; что делать при blocked подзадаче.
- Свободный текст → задача в трекере плагина до старта run (в каком проекте).
- Запрет писать код: Manager только через orch_* tools — чем это обеспечено (выдача tools, текст роли).
- Тесты из acceptance; что проверяется только ручным прогоном Manager'а эпика (эпик из двух безвредных задач в OR без реального PR — учти, что shipper реально пушит: как ручной прогон избежит push/PR, например цепочкой без shipper).

## Результат
`docs/orch/ORCH-7/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы. Отклонение без согласования не закладывай как решённое — вынеси вопросом.
