Ты — reviewer тикета ORCH-2 «Tracker fork from BB Tasks» эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние (разрешены чтение, git log/diff/show, запуск тестов через heavy).

## Вход
- Diff: `git diff epic/orch-1...HEAD` в этом worktree (3554762 — план; 6f109e5..2d7bc66 — реализация).
- План-контракт: `docs/orch/ORCH-2/plan.md`.
- Тикет и решения пользователя: `bb tasks show ORCH-2` (комментарии: вариант A — вендорить shared-ui; SDK 0.6.240; патчи апстрима P1–P4; принятые отклонения — TS 7.0.2, vendor 36 файлов, radix ^1.3.2, правки setup теста ORCH-12). `bb plugin build` сейчас падает из-за старого хоста bb — это известно и решается обновлением bb, не находка.
- Апстрим для сверки: `$TMPDIR/orch-2-bb` (get-bb/bb@e2445b0, plugins/tasks); если нет — склонируй во временный каталог.

## Проверь
1. Корректность интеграции: доска читает трекер плагина (`tracker.call`, Proxy над `bb.rpc.register` в `tracker/register.ts`), CLI `bb orchestrator task …`, панель Tracker, брифы — нет ли поломок доски/Needs you/review lane, гонок, утечек обработчиков.
2. Конфликты с рабочими builtin `tasks` и `command-center`: дубли tools/skills/mention/thread-табов/RPC/CLI, хинты `bb tasks` в текстах для агентов.
3. Верность апстриму: тесты апстрима байт в байт, патчи только перечисленные в `tracker/UPSTREAM.md`, LICENSE/копирайт сохранены.
4. Acceptance тикета (кроме «плагин собирается/виден на доске после установки» — это проверит Manager) и что seam-тесты проверяют поведение, а не внутренности.
5. Нет комментариев в нашем (не вендорном) коде; нет выхода за scope плана.
Можно прогнать `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, предлагаемое исправление. Не придумывай находки ради количества.
