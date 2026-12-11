Ты — reviewer тикета ORCH-10 «Orchestrator retro and ORCH-RETRO», ЧАСТЬ A (шаги 1–6 плана), эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние (разрешены чтение, git log/diff/show, тесты через heavy). Живой GitHub не используй, искусственную нагрузку не запускай.

## Вход
- Diff: `git diff epic/orch-1...HEAD` (план 68cef08 + 8 коммитов реализации части A).
- План-контракт: `docs/orch/ORCH-10/plan.md`, шаги 1–6 (шаги 7–12 — тикет ORCH-21, их отсутствие не находка).
- Решения пользователя: `bb tasks get ORCH-10` (последний комментарий ORCH-MANAGER): окно по created_at; research verified = orch_finish done; acceptance_unverified; CI — снимок gh run list после merge/блока + догрузка; tools в отдельном retro-потоке; orch_run_case и mark приняты; версия кода = base_sha + pushed_head.
- AC части A: AC3, AC5, AC6 (unknown usage ≠ 0, группировка по версиям профиля), AC7, AC8, AC13.
- Отклонения worker'а: права через `orch_retro_threads`/`isRetroThread` (контекст tool не даёт метаданных треда); тесты шага 3 в retro-start-capture.test.ts; requestStartFor через store (rpc вне scope); неудачный CI-снимок догружается; окно в тестах до MAX_SAFE_INTEGER; retro-таблицы шагов 7–12 созданы миграцией уже сейчас.

## Проверь
1. Расчёты: знаменатель доли доработок, отклонённый report vs новый тред по обратному ребру vs отклонённый переход; compute vs ожидания (человек, CI, merge, handoff) — ничего не приписано роли лишнего; time-to-merge с конечными точками и null без merge; три метрики запроса (начало до триажа, повторный run не обнуляет, эпик, research); unknown usage ≠ 0; версии профиля.
2. CI/push: снимок после merge/блока, ошибки, догрузка ≤20, доли от завершённых прогонов; push = PR + fix_pushes; нет лишних вызовов gh в горячем пути watcher'а.
3. orch_run_case: восстановление контекста и исходы (success/blocked/acceptance_unverified/stand), gaps старых данных; mark идемпотентен и только владельцем (CLI).
4. Права: retro tools недоступны Manager'у и ролям; isRetroThread нельзя получить без retro-потока (кто пишет orch_retro_threads сейчас — никто, кроме тестов?).
5. Миграции: append-only, retro-таблицы части B созданы заранее — не мешают ли, совместимы ли с планом ORCH-21.
6. Тесты проверяют поведение на seam; фикстура ORCH-9 не сломана; нет комментариев в нашем коде; нет выхода за scope и за часть A.
Прогони `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`, `npm run check:bundle`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, конкретный сценарий отказа, предлагаемое исправление. Не придумывай находки ради количества.
