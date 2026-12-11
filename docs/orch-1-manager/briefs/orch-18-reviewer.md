Ты — reviewer тикета ORCH-18 «Notify the owner when a pull request is ready for their merge» эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние (разрешены чтение, git log/diff/show, тесты через heavy). Живой GitHub не используй.

## Вход
- Diff: `git diff epic/orch-1...HEAD` (план edf29cc; реализация 657a98f..127bc2e, 13 файлов).
- План-контракт: `docs/orch/ORCH-18/plan.md`.
- Тикет и решения пользователя: `bb tasks get ORCH-18` (пустой rollup при CLEAN = ready после 2 проходов; карточка Needs you + пуш, needsYou возвращает id, withdrawNeedsYou, silent; scope расширен на server.ts и engine/context.ts; 2 прохода на одном head; UNSTABLE = не готов).
- Отклонения worker'а: при смене head в том же проходе карточка снимается и сразу заводится новый candidate; причина retract `run_left`; таблица AC1 как test.each; HAS_HOOKS отдельной строкой не покрыт; событие `pr_ready_withdraw_failed` сверх плана без теста.

## Проверь
1. Модель готовности: все условия (OPEN, не draft, MERGEABLE, CLEAN/HAS_HOOKS, reviewDecision APPROVED/пусто, все check'и завершены успешно — включая StatusContext и CheckRun формы rollup, нет неразрешённых threads, нет ожидающего fix watcher'а); любое отсутствие поля/UNKNOWN → unknown, не ready; UNSTABLE/BLOCKED/BEHIND/DIRTY → not ready. Соответствует ли разбор реальным JSON-формам `gh pr view --json ...` (по документации gh/GraphQL), а не только fake gh.
2. Однократность: двухпроходное подтверждение на одном head, дедуп при повторном опросе и reload, гонки с watcher-проходами.
3. Снятие: новый head, blocking feedback, draft, failing check → карточка снимается; мигающий UNKNOWN не снимает уже отправленное; повторная готовность снова видна. Оцени отклонение про смену head (действительно ли сохраняется подтверждение двумя чтениями нового head).
4. Контракт needsYou: silent-dismiss не будит Manager'а; существующие вызовы (block, attention, checkout) и поведение не-silent карточек не изменились; withdrawNeedsYou безопасен для чужих/уже снятых карточек.
5. Run и эпик не затронуты: уведомление не завершает run и не стартует подзадачу; merge продолжает эпик как раньше и снимает карточку.
6. Нагрузка: расширенный `gh pr view` на каждый проход — лишних вызовов gh нет? Тесты проверяют поведение на seam; нет комментариев в нашем коде; нет выхода за scope.
Прогони `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`, `npm run check:bundle`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, конкретный сценарий отказа, предлагаемое исправление. Не придумывай находки ради количества.
