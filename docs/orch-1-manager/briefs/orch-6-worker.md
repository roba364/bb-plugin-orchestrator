Ты — worker тикета ORCH-6 «Ship and watch PR to merge» эпика ORCH-1. Репо — этот worktree (`bb-plugin-orchestrator`). Git только локально: push, PR, GitHub запрещены.

## Вход
- План-контракт: `docs/orch/ORCH-6/plan.md` (коммит 5e1aede) — прочитай целиком, он принят пользователем со всеми решениями.
- Тикет и решения: `bb tasks show ORCH-6` (комментарии: решения пользователя — один долгоживущий watcher-тред, закрытый PR → blocked, только review threads + чеки, when на рёбрах, guard'ы движка, stuck, регулярка pr_url; НЕ приняты gh-проверка PR и правка roles/manager.md).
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

## Дополнительно для ORCH-6
- Реальный `gh` и сеть в тестах запрещены: только подменённый `gh` первым в PATH, как в плане. Никаких push, PR, `gh` к настоящему GitHub.
