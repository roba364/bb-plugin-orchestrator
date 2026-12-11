Ты — worker тикета ORCH-12 эпика ORCH-1 (Orchestrator plugin MVP). Репо — этот worktree (форк Command Center). Git только локально: push, PR, GitHub запрещены.

## Вход
- План (контракт): `docs/orch/ORCH-12/plan.md` (коммит 05cccfb) — прочитай целиком.
- Тикет: `bb tasks show ORCH-12`.

## Решения пользователя по открытым пунктам плана
- npm, не pnpm: `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`.
- Skill `user-inbox` удаляется. Notify по умолчанию выключен. Миграции БД переписываются под чистую базу.
- Последний критерий (`bb plugin install` / `bb plugin list`) НЕ выполняй: плагин ставит Manager из основного checkout после merge. Ничего не устанавливай в BB.

## Правила
- TDD (`matt-tdd`): сначала падающий тест на seam из плана, запусти и увидь красный, потом код.
- Меняй только файлы из `scope` плана. Если план неверен или нужен файл вне scope — остановись и верни `PLAN_INVALID: <почему>`, scope не расширяй.
- Никаких комментариев в коде (в новых и изменённых строках).
- Тесты и typecheck только через `~/.codex/shared/bin/heavy <cmd>`.
- Коммиты в текущую ветку worktree, сообщения на английском, без AI-атрибуции и Co-Authored-By. В конце рабочее дерево чистое (node_modules не коммитить).
- Не трогай `~/Desktop/dev/bb-plugin-command-center`, плагины `command-center`, `tasks`, Graph Studio.

## Финальный ответ
Что сделано (по шагам плана), список коммитов, команды проверки с результатами (exit code, число тестов), `Red:` — команда и как падал тест до фикса, и отклонения от плана (если были).
