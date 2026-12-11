Ты — worker тикета ORCH-21 «Retro part B: ORCH-RETRO cards, retro flow and skill, story 47» эпика ORCH-1. Репо — этот worktree (`bb-plugin-orchestrator`). Git только локально: push, PR, GitHub запрещены.

## Вход
- План-контракт: `docs/orch/ORCH-10/plan.md` (коммит 68cef08), шаги 7–12 (часть B; часть A — шаги 1–6 — уже влита в epic/orch-1) — прочитай целиком, он принят пользователем со всеми решениями.
- Тикет и решения: `bb tasks get ORCH-21` (AC) и `bb tasks get ORCH-10` (комментарии ORCH-MANAGER: решения пользователя по плану и итог части A).
- Если нет `node_modules` — `npm ci`.

## Правила
- TDD (`matt-tdd`): шаги плана RED→GREEN, сначала падающий тест на seam, увидь красный, потом код.
- Меняй только файлы из `scope` плана. Если план неверен или нужен файл вне scope — остановись и верни `PLAN_INVALID: <почему>`, scope не расширяй.
- Без комментариев в нашем коде.
- Тесты и typecheck только через `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`; в конце `bb plugin build .`.
- Плагин в BB не устанавливай, ручные прогоны `/orchestrator` не делай — это Manager после merge.
- Коммиты в текущую ветку worktree, на английском, без AI-атрибуции и Co-Authored-By. В конце рабочее дерево чистое.
- Не трогай `~/Desktop/dev/bb-plugin-command-center`, плагины `command-center`, `tasks`, Graph Studio.

## Финальный ответ
Что сделано по шагам плана, коммиты, проверки с результатами (exit code, число тестов, build), `Red:` (команда и как падали тесты), отклонения от плана, список проверок для ручного прогона Manager'а.

## Дополнительно для ORCH-21
- Делай шаги 7–12 плана. Scope — `scope` плана ORCH-10; файлы части A (retro/timing, metrics, ci, case, mark) меняй только если шагам 7–12 это нужно.
- Retro-таблицы уже созданы миграцией части A; `store.addRetroThread`/`isRetroThread`/`managersOfTasks` уже есть — `bb orchestrator retro` должен писать `orch_retro_threads` реально.
- Включи `agentSkillIds: ['orchestrator-retro']` и `pendingChecks`/`cards` в orch_metrics, если план это относит к шагам 7–12.
- Эпик ORCH-RETRO: найти существующий (в живом трекере это OR-7), иначе создать в проекте, связанном с bb-проектом retro-потока (решение пользователя).
- Живой GitHub не используется; искусственную нагрузку не запускай.
- В конце также `npm run check:bundle`. Финальный отчёт — одним сообщением, когда всё завершено, без промежуточных «жду прогон».
