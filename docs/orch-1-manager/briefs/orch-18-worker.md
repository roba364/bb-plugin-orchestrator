Ты — worker тикета ORCH-18 «Notify the owner when a pull request is ready for their merge» эпика ORCH-1. Репо — этот worktree (`bb-plugin-orchestrator`). Git только локально: push, PR, GitHub запрещены.

## Вход
- План-контракт: `docs/orch/ORCH-18/plan.md` (коммит edf29cc) — прочитай целиком, он принят пользователем со всеми решениями.
- Тикет и решения: `bb tasks get ORCH-18` (комментарий ORCH-MANAGER: решения пользователя — все рекомендации плана приняты; scope расширен на server.ts и engine/context.ts).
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

## Дополнительно для ORCH-18
- Живой GitHub не используется: только fake `gh` на PATH в тестах.
- `server.ts` и `engine/context.ts` входят в scope (решение пользователя) — только ради контракта needsYou (id, withdrawNeedsYou, silent). Существующее поведение карточек Needs you (dismiss → сообщение Manager'у для не-silent) не меняй.
- В конце также `npm run check:bundle`.
