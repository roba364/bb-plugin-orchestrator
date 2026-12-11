Ты — worker тикета ORCH-10 «Orchestrator retro and ORCH-RETRO» (часть A) эпика ORCH-1. Репо — этот worktree (`bb-plugin-orchestrator`). Git только локально: push, PR, GitHub запрещены.

## Вход
- План-контракт: `docs/orch/ORCH-10/plan.md` (коммит 68cef08) — прочитай целиком, он принят пользователем со всеми решениями.
- Тикет и решения: `bb tasks get ORCH-10` (последний комментарий ORCH-MANAGER — решения пользователя: тикет разбит, все рекомендации плана приняты).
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

## Дополнительно для ORCH-10 (часть A)
- Делай ТОЛЬКО шаги 1–6 TDD-плана (захват начала запроса, времена, orch_metrics, push/CI-снимок, orch_run_case, `mark`). Шаги 7–12 (orch_retro_file, гонка, orch_retro_verify, retro-поток `bb orchestrator retro`, roles/retro.md, skill, story 47) — тикет ORCH-21, не трогай.
- Регистрация `orch_metrics`/`orch_run_case` с проверкой «только retro-поток» (`isRetroThread`) — в этой части; сам запуск retro-потока появится в ORCH-21, поэтому в тестах права проверяй через метаданные треда.
- Живой GitHub не используется: fake `gh`.
- Искусственную нагрузку на машину не запускай.
- В конце также `npm run check:bundle`. Финальный отчёт — одним сообщением, когда всё завершено, без промежуточных «жду прогон».
