Ты — planner тикета ORCH-17 эпика ORCH-1 (Orchestrator plugin MVP): Manager должен видеть описание задачи (и записанные решения grill) до выбора цепочки и до первого вопроса. Код НЕ пишешь — только план.

Репо: этот worktree (`bb-plugin-orchestrator`, основа `ticket/orch-17` от `epic/orch-1`). Git только локально: push, PR, GitHub запрещены.

## Прочитай
1. Тикет: `bb tasks get ORCH-17` — What to build и ВСЕ пункты Acceptance. Вложение-наблюдение аудита `autonomy-observations.test.ts` (`bb tasks attachment --help`): бери в RED только относящееся к ORCH-17.
2. Спека: `bb tasks get ORCH-1` и комментарии (триаж Manager'а, grill перед каждой большой подзадачей эпика, orch_record_decisions пишет решения в описание задачи, свободный текст → связанный проект трекера).
3. Код: `engine/start.ts`, `engine/epic.ts` (orch_next_task), `engine/tools.ts`, бриф Manager'а `roles/manager.md` и как он собирается (brief/spawn Manager'а, `engine/manager-spawn.ts`), трекер (`getTaskByKey` и т.п.), `test/support/engine-harness*`; планы `docs/orch/ORCH-7/plan.md`, `docs/orch/ORCH-14-15/plan.md`.
4. Навык `bb-plugin-authoring` и типы SDK `node_modules/@get-bb/plugin-sdk/bundled-types/` при необходимости (в этом worktree `node_modules` может не быть — `npm ci`).
Решения эпика: npm (`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`), без комментариев в нашем коде, модели ролей claude-code / claude-sonnet-5-5 / medium до ORCH-13.

## План должен закрыть
- Что именно получает Manager при старте одиночной задачи, при свободном тексте (многострочном) и в эпике на каждой подзадаче (описание, критерии, сохранённые решения); актуальность при повторном запуске (читать из трекера в момент выдачи, не из кэша/снимка).
- Длинные тексты: лимит встраивания и tool чтения по ключу (если нужен) — его контракт и права (только задачи своего run'а/эпика?).
- Правило grill в `roles/manager.md`: не спрашивать уже решённое в описании/прежнем grill; оставшиеся решения, меняющие результат, — спрашивать как раньше. Как это проверить тестом (контрольный пример на testing host — что проверяется детерминированно, а что только живым прогоном Manager'ом).
- Тесты из acceptance (две задачи с одинаковым заголовком и разными описаниями; многострочный текст; эпик с решениями; повторный запуск после правки описания).

## Результат
`docs/orch/ORCH-17/plan.md` с YAML frontmatter `scope` / `seams` / `acceptance` (из тикета + как доказать) / `out_of_scope`. Тело — пошаговый TDD-план с файлами, символами, командами. Проверь на самопротиворечия. Закоммить только plan.md (англ., без AI-атрибуции).

Финальный ответ: путь, хэш, резюме 5–10 строк, явный список отклонений от тикета/спеки и открытые вопросы (с вариантами и рекомендацией). Отклонение без согласования не закладывай как решённое — вынеси вопросом.
