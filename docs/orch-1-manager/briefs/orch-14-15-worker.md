Ты — worker тикета ORCH-14+15 «Recover Manager handoffs» + «Reconcile role startup» эпика ORCH-1. Репо — этот worktree (`bb-plugin-orchestrator`). Git только локально: push, PR, GitHub запрещены.

## Вход
- План-контракт: `docs/orch/ORCH-14-15/plan.md` (коммит 6216c38) — прочитай целиком, он принят пользователем со всеми решениями.
- Тикет и решения: `bb tasks get ORCH-14`, `bb tasks get ORCH-15` (комментарий ORCH-MANAGER с решениями пользователя по открытым вопросам плана — все рекомендации приняты, при провале spike шага 0 — PLAN_INVALID).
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

## Дополнительно для ORCH-14+15
- Шаг 0 (spike на testing host) обязателен первым: если `getPluginMetadata`/`experimental_listPluginMetadata` или нужный порядок событий не подтверждаются — остановись с `PLAN_INVALID`, запасной путь не бери.
- Воспроизведения аудита — вложения тикетов (`bb tasks attachment --help`): audit-observations.test.ts, autonomy-observations.test.ts, audit-identity.test.ts; бери в RED только относящиеся к ORCH-14/15.
- В конце также `npm run check:bundle`.
