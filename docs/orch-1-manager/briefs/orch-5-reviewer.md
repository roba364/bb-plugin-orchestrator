Ты — reviewer тикета ORCH-5 «Scope guard on plan.md» эпика ORCH-1. Режим строго READ-ONLY: не меняй файлы, не коммить, не устанавливай плагины, не меняй git-состояние (разрешены чтение, git log/diff/show, тесты через heavy).

## Вход
- Diff: `git diff epic/orch-1...HEAD` (ea75556..521eb37 — план; 1e5856e..8b586a5 — реализация).
- План-контракт: `docs/orch/ORCH-5/plan.md` (521eb37).
- Тикет и решения пользователя: `bb tasks show ORCH-5` (отказ в том же worker-треде со счётчиком worker:scope, 4-й → blockRun + Needs you; валидация scope на ok-report planner'а; расширения: правки roles/planner.md и worker.md, исключение служебных docs/orch/<KEY>/<артефакт роли>, plan_sha, picomatch, git init в каркасе тестов).
- Отклонения worker'а: исключение D4 сделано уже в шаге 3 (тесты сценариев 8, 9, 12 без RED); свои префиксы текста отказа; шаги 6 и 7 одним коммитом.

## Проверь
1. Diff против base_sha: закоммиченное, индекс, незакоммиченное, неотслеживаемое; rename/copy — оба пути; удаление вне scope — нарушение; база не тянет файлы из истории базовой ветки.
2. Fail closed: нет plan.md, нет frontmatter, битый YAML, нет/пустой scope, плохие glob'ы, нет base_sha — отказ, а не пропуск. plan_sha ловит правку плана worker'ом.
3. Исключение служебных файлов узкое: только `docs/orch/<KEY>/<артефакт роли>` своего run'а, не весь `docs/orch/`; нельзя протащить код под видом артефакта.
4. Отказ в том же треде: шаг остаётся running, счётчик worker:scope (и planner:scope) отдельный, 4-й отказ → failed/blocked + Needs you + сообщение Manager'у; plan_invalid guard обходит и ведёт в planner.
5. Безопасность вызова git (аргументы, пути с пробелами/спецсимволами, -z разбор), ошибки git → fail closed.
6. Тесты на настоящем temp git-репо проверяют поведение на seam, а не внутренности; нет комментариев в нашем коде; нет выхода за scope.
Можно прогнать `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`.

## Ответ
`OK` или список находок: серьёзность (blocker/major/minor), файл:строка, обоснование, предлагаемое исправление. Не придумывай находки ради количества.
