Ты — reviewer тикета ORCH-12 эпика ORCH-1 (Orchestrator plugin MVP). Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не трогай git-состояние (разрешены чтение, git log/diff/show, запуск тестов через heavy).

## Вход
- Diff: `git diff epic/orch-1...HEAD` в этом worktree (коммиты 05cccfb, 0412ffd — план; bb07998 — реализация).
- План-контракт: `docs/orch/ORCH-12/plan.md` (scope, seams, acceptance, out_of_scope).
- Тикет: `bb tasks show ORCH-12` (acceptance и решения пользователя в комментариях: npm вместо pnpm, удалить skill user-inbox, notify по умолчанию off, миграции под чистую базу; установку плагина делает Manager после merge — этот пункт acceptance не проверяй).

## Проверь
1. Корректность: удаление Chief/project chief/architect/Graph Studio не сломало доску, Needs you, review lane, dispatch/wake; нет мёртвых ссылок, висящих RPC/CLI, сломанных миграций/SQL, остатков `workflow_name`.
2. Конфликты с рабочим `command-center`, установленным рядом: id, CLI, tools, skills, nav-badge, slash-команды, уведомления.
3. Acceptance тикета (кроме установки) и что тесты действительно проверяют seam (SDK testing host), а не внутренности.
4. Отсутствие комментариев в новых/изменённых строках кода.
5. Выход за scope плана.
Можешь прогнать `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`.

## Ответ
Либо `OK`, либо список находок: серьёзность (blocker/major/minor), файл:строка, обоснование и предлагаемое исправление. Не придумывай находки ради количества.
