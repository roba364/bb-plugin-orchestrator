Ты — planner тикета ORCH-6 «Ship and watch PR to merge» эпика ORCH-1 (Orchestrator plugin MVP). Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-6` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены ДЛЯ ЭТОГО РЕПО. Реальный PR при ручном прогоне делает Manager после согласия пользователя — не ты и не worker.

## Прочитай
1. Тикет: `bb tasks show ORCH-6` — What to build, Acceptance.
2. Спека: `bb tasks show ORCH-1` — разделы про shipper, watcher, PR, фоновые сервисы, Testing Decisions; комментарии ORCH-1.
3. Итоги ORCH-4 и ORCH-5: `docs/orch/ORCH-4/plan.md`, `docs/orch/ORCH-5/plan.md`, комментарии о закрытии в `bb tasks show ORCH-4` / `ORCH-5`; код `engine/` (tools, transitions, settle, scope, reconcile, brief), `roles/*.md` (shipper/watcher — заглушки), `profiles/Profiles.md`, тесты `test/`.
4. Правила, которые watcher повторяет без Graph Studio: `~/.agents/AGENTS.md` (раздел Git and PRs), скилл `matt-pr-bot-loop` (найди SKILL.md через `ls ~/.claude/skills ~/.codex/shared/skills` и прочитай), `~/.agents/references/delegation.md` — только то, что касается pr-bot-loop. Ship-флоу проекта: wiki guard (`pr-wiki-guard`/`target-wiki-guard`), `pr-body-style`.
5. Черновой план (справочно): `~/.bb/thread-storage/thr_npuv9nzqhr/reports/2026-12-08-orchestrator-mvp-plan.md` — части про shipper/watcher/PR-сервис.
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`), без комментариев в нашем коде, задачи run'ов — в трекере плагина (OR), модели ролей временно claude-code / claude-sonnet-5-5 / medium до ORCH-13.

## Факты из живых прогонов (учти)
- Отчёты ролей `docs/orch/<KEY>/*.md` остаются неотслеживаемыми в worktree run'а; scope guard (ORCH-5) их исключает. Реши, попадают ли они в PR (скорее нет) — если это меняет поведение, вынеси вопросом.
- Задача трекера во время run'а остаётся в `backlog` (статус меняется только на orch_finish → in_review). Если ORCH-6 это затрагивает — вопрос.
- Роли shipper и watcher должны остаться без guard'а scope (`writes: false`) — тест «only the worker writes» из ORCH-5. Watcher пишет в ветку только через worker'а по команде Manager'а.

## План должен закрыть
- Shipper: ship-флоу (push ветки run'а, wiki guard, тело PR, ready PR), где берутся правила проекта, report с URL PR; как URL хранится в run.
- Watcher: разбор каждого замечания (fix → через Manager и worker, answer, decline с причиной), ответы в тредах PR, повтор цикла после push, запрет команд, принудительно запускающих ревью.
- Фоновый сервис опроса PR раз в минуту через `gh` (seam: подменённый `gh`), дедупликация тредов (новый — ровно один раз), упавшие чеки, merge → время merge, завершение run, задача in_review.
- Переходы shipper → watcher → worker/done в механике ORCH-4 (guard, доработки, лимиты).
- Тесты из acceptance; что проверяется только ручным прогоном Manager'а (реальный PR — отдельно, после вопроса пользователю).

## Результат
`docs/orch/ORCH-6/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы. Отклонение без согласования не закладывай как решённое — вынеси вопросом.
