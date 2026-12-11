Ты — worker тикета ORCH-16 «Keep one active run per tracker task when its key changes» эпика ORCH-1. Репо — этот worktree (`bb-plugin-orchestrator`). Git только локально: push, PR, GitHub запрещены.

## Вход
- План-контракт: `docs/orch/ORCH-16/plan.md` (коммит 2023ff4) — прочитай целиком, он принят пользователем со всеми решениями.
- Тикет и решения: `bb tasks get ORCH-16` (последний комментарий ORCH-MANAGER — решения пользователя; Q3 ИЗМЕНЁН против плана: отказ уже в CLI start).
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

## Дополнительно для ORCH-16
- Q3 изменён: в `engine/start.ts` `bb orchestrator start <ключ>` при активном run той же задачи (по task_id, ключ через alias) отказывает сразу с id run'а, не создавая Manager-тред и worktree. Тест RED→GREEN. Это решение пользователя, не PLAN_INVALID.
- Пункт B: воспроизведи флак под нагрузкой до фикса (шаг 4 плана) и покажи, что после фикса файл стабилен под той же нагрузкой; ассерты не ослабляй, testTimeout не трогай.
- Вложение `audit-identity.test.ts` (`bb tasks attachment --help`): только тест про перенос ключа.
- В конце также `npm run check:bundle`.
