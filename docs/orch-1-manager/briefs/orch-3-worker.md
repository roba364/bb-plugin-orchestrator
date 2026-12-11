Ты — worker тикета ORCH-3 «Tracer bullet: research run end-to-end» эпика ORCH-1. Репо — этот worktree (`bb-plugin-orchestrator`). Git только локально: push, PR, GitHub запрещены.

## Вход
- План-контракт: `docs/orch/ORCH-3/plan.md` (коммит 7e8ef9c) — прочитай целиком, он принят пользователем.
- Тикет и решения: `bb tasks show ORCH-3` (комментарии: временные модели ролей; задачи run'ов в трекере плагина, проект OR; ветка worktree — та, что выдал провайдер, фактическое имя пишется в run; истории 39–40 НЕ делаешь — они в ORCH-4).
- В worktree нет `node_modules`: сначала `npm install` (npm, не pnpm).

## Правила
- TDD (`matt-tdd`): сначала падающий тест на seam из плана (seam 2 — загрузчик, seam 1 — testing host), запусти и увидь красный, потом код.
- Меняй только файлы из `scope` плана. Если план неверен или нужен файл вне scope — остановись и верни `PLAN_INVALID: <почему>`, scope не расширяй.
- Без комментариев в нашем коде (YAML-пометка «temporary until ORCH-13» в roles/*.md — по плану, это не код).
- Тесты и typecheck только через `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`; в конце также `bb plugin build .` (предупреждение о пине SDK 0.6.240 vs 0.6.216 известно и не блокер).
- Плагин в BB не устанавливай и ручной прогон `/orchestrator` не делай — это Manager после merge.
- Коммиты в текущую ветку worktree, на английском, без AI-атрибуции и Co-Authored-By. В конце рабочее дерево чистое.
- Не трогай `~/Desktop/dev/bb-plugin-command-center`, плагины `command-center`, `tasks`, Graph Studio.

## Финальный ответ
Что сделано по шагам плана, коммиты, команды проверки с результатами (exit code, число тестов, build), `Red:` (команда и как падали тесты до кода), отклонения от плана, и список проверок, оставшихся для ручного прогона Manager'а.
