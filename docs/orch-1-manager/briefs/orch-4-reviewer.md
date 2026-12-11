Ты — reviewer тикета ORCH-4 «Full chains and transition guard» эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние (разрешены чтение, git log/diff/show, тесты через heavy).

## Вход
- Diff: `git diff epic/orch-1...HEAD` (3714649/7cbbe19 — план; 50798c0..bebd69c — реализация).
- План-контракт: `docs/orch/ORCH-4/plan.md` (7cbbe19).
- Тикет и решения пользователя: `bb tasks show ORCH-4` (петля = каждое обратное ребро; `--chain`; reconcile; карточка при orch_finish(blocked); `when` только на worker→planner; перенесённые minor ORCH-3; модели ролей временные).
- Отклонения worker'а: тест C4 (idle во время spawn) не вошёл — фейк-хост не воспроизводит; 4-я доработка возвращает isError с «run blocked…».

## Проверь
1. Guard переходов: только переходы из Profiles.md, `when` на worker→planner, отказ без изменения state + `transition_rejected`; подсчёт доработок по петле, 4-я → blocked + Needs you; карточка и при orch_finish(blocked).
2. idle/failed без report и reconcile после reload: шаг failed ровно один раз (CAS против живого события), доработка, сообщение Manager'у; нет ложных срабатываний на активных тредах.
3. Дубль/чужой/поздний report, гонки (`context.reserve`), выдача orch_report только ролям из снимка run.
4. Снимок профилей: in-flight run на своём снимке, новый run при битых профилях отклоняется.
5. Бриф (Earlier steps, Rollback), `--chain`.
6. Тесты проверяют поведение на seam, а не внутренности; нет комментариев в нашем коде; нет выхода за scope.
Можно прогнать `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, предлагаемое исправление. Не придумывай находки ради количества.
