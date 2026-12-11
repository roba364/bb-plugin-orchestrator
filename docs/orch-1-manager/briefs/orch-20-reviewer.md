Ты — reviewer тикета ORCH-20 «Cut CI spend: local gate before push, write the PR body once, fix-push budget» эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние (разрешены чтение, git log/diff/show, тесты через heavy). Живой GitHub не используй, искусственную нагрузку не запускай.

## Вход
- Diff: `git diff epic/orch-1...HEAD` (план 01480d6; реализация 0fe0f58..3bd0935, 52 файла).
- План-контракт: `docs/orch/ORCH-20/plan.md`.
- Тикет и решения пользователя: `bb tasks get ORCH-20` (fix_push_budget=3 ключ цепочки; команда гейта из AGENTS.md репо; красный гейт → gate_failed + ребро shipper→worker под max_rework; гейт запускает движок, ok только при зелёном гейте на HEAD, чистом дереве и запушенном HEAD; pr_text_edited; blocked + Needs you вместо stuck; две строки карточки Runs).
- Отклонения worker'а: экспортируемый изменяемый `limits` в `engine/gate.ts` подменяется тестами вместо `EngineContext.gate`; фраза «only push» в брифе первого shipper'а через тело роли; поля rpc/run-view на шаге 6; правки старых тестов (scope-guard, plugin-activation, engine, FakePr); новые test/support/rounds.ts и fix-budget-versions.test.ts.

## Проверь
1. orch_gate: исполнение команды (откуда берётся, как исполняется, cwd = worktree роли, нет инъекции команды из текста задачи/брифа, только shipper своего run'а), асинхронность и лимит 30 мин, опрос, reload → lost, переиспользование зелёного на том же head, параллельные вызовы.
2. Приёмка orch_report shipper'а: ok только при зелёном гейте на HEAD + чистое дерево + запушенный HEAD (@{push}); gate_failed только после красного; обходы (смена HEAD после гейта, push другой ветки, untracked файлы).
3. Бюджет fix-push: что считается, проверка до bumpRework, событие, blocked + Needs you, версия профиля, цепочки без ключа; взаимодействие с max_rework и ORCH-18 (pr-ready) / ORCH-14 (handoff).
4. Текст PR: плагин сам не пишет в PR; pr_text_edited по sha без ложных срабатываний.
5. `limits` как изменяемый экспорт в боевом коде — приемлемо ли (риск, альтернатива).
6. Регрессия «один раунд = один push»; тесты проверяют поведение на seam; нет комментариев в нашем коде; нет выхода за scope.
Прогони `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`, `npm run check:bundle`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, конкретный сценарий отказа, предлагаемое исправление. Не придумывай находки ради количества.
