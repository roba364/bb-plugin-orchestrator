Ты — reviewer тикета ORCH-7 «Manager triage, grill and epic mode» эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние, не вызывай настоящий `gh` и сеть (разрешены чтение, git log/diff/show, тесты через heavy).

## Вход
- Diff: `git diff epic/orch-1...HEAD` (план — до fb48436; реализация — dd3351d..9402b8a).
- План-контракт: `docs/orch/ORCH-7/plan.md` (fb48436).
- Тикет и решения пользователя: `bb tasks show ORCH-7` (Q1 --chain override; Q2 blocked останавливает эпик; Q4 grill перед каждой большой подзадачей; Q5 закрыта = done/in_review/canceled; Q3 свободный текст → связанный проект трекера; Q6 детективный контроль checkout'а Manager'а; Q7 свой worktree orch-manager/<KEY>; Q8 сбой проверки = отказ вызова; E1–E4 приняты).
- Отклонения worker'а: порядок подзадач по номеру, а не sort manual; смена ветки по ref (колонка checkout_base_ref); причина блокировки "manager" + событие manager_checkout_dirty; свой git-запуск в checkout.ts; не написаны тесты «failed triage comment does not stop the run» и «failed task creation spawns no Manager» (харнес не роняет tracker.call); правки старых тестов под окружение Manager'а.

## Проверь
1. Эпик: orch_next_task отдаёт первую незакрытую подзадачу; guard порядка в orch_start_run; после done/in_review — следующая; blocked останавливает; повтор начинает с blocked; --chain на все подзадачи; гонки двух вызовов.
2. Свободный текст: задача создаётся до спавна Manager'а в связанном проекте; нет/несколько проектов → отказ; сбой создания → без спавна.
3. Триаж: обязательный reason, событие run_started, комментарий; неизвестная цепочка — отказ.
4. Контроль checkout'а: worktree Manager'а создаётся до спавна и убирается при сбое; правка (modified/staged/untracked/deleted/renamed, коммит, смена ветки) → блок/отказ + карточка, дедуп; сбой git → manager_check_failed без блокировки; проверка в начале каждого из 6 tools ДО любого действия; нет ложных срабатываний на чистом checkout.
5. orch_record_decisions, секция ## Epic, тексты manager.md/SKILL.md/shipper.md: триаж, критерий grill (большая подзадача), режим эпика, запрет писать код, вопросы через AskUserQuestion.
6. Нет регрессий ORCH-4/5/6; тесты проверяют поведение на seam; нет комментариев в нашем коде; нет выхода за scope. Оцени, критичны ли два ненаписанных теста.
Можно прогнать `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, конкретный сценарий отказа, предлагаемое исправление. Не придумывай находки ради количества.
