---
ticket: ORCH-5
epic: ORCH-1
base: ticket/orch-5
scope:
  - engine/scope.ts
  - engine/tools.ts
  - engine/profiles/load.ts
  - engine/store/migrations.ts
  - engine/store/runs.ts
  - roles/planner.md
  - roles/worker.md
  - profiles/Profiles.md
  - package.json
  - package-lock.json
  - test/**
seams:
  - "seam 1 — весь плагин через SDK testing host, на НАСТОЯЩЕМ временном git-репо. Каркас test/support/engine-harness.ts: activate() делает в envDir `git init` + начальный коммит (src/index.ts, src/util.ts, lib/other.ts, docs/notes.md); writeArtifact('planner') по умолчанию пишет валидный plan.md со scope ['src/**']; новые хелперы git(...args), planWith(scope), driveToWorker(harness, runId, plan?). Входы: orch_start_run, orch_spawn_role, orch_report (planner и worker; отказ planner'а при невалидном scope — D11), orch_transition, файловые правки и git-команды прямо в envDir. Выходы: результат orch_report (isError и текст с перечнем файлов), состояние шага и события через callRpc('orchGetRun'), threads.send Manager'у, комментарии задачи, callRpc('attention') для карточки Needs you, дальнейшие orch_transition. Файл: test/scope-guard.test.ts."
  - "Не проверяются напрямую: engine/scope.ts (readScope, changedPaths, checkScope), таблицы и колонки base_sha / plan_sha. Всё покрыто через orch_report на реальном git. Исключение — миграция в test/store.test.ts (старые строки orch_runs остаются читаемыми, base_sha и plan_sha у них NULL)."
  - "Поставляемые профили (seam 2): test/shipped-profiles.test.ts получает проверку «writes: true только у worker» — guard срабатывает по флагу writes, и ORCH-6 не должен незаметно получить guard у shipper."
acceptance:
  - criterion: "Тест на настоящем временном git-репо: все изменения внутри scope — ok."
    proof: "test/scope-guard.test.ts › 'changes inside the scope pass': в envDir закоммитан src/a.ts, не закоммичена правка src/util.ts, не отслеживаемый src/new.ts; orch_report worker со статусом ok → isError false, шаг reported, в журнале нет scope_rejected, у Manager сообщение 'reported ok'."
  - criterion: "Тест: файл вне scope — доработка с перечнем файлов."
    proof: "test/scope-guard.test.ts › 'a file outside the scope sends the worker back with the file list': не отслеживаемый lib/new.ts, закоммиченный lib/other.ts (правка), не закоммиченная правка docs/notes.md → orch_report ok вернул isError, текст содержит все три пути и 'rework 1 of 3'; шаг остаётся running (orchGetRun), нет step_reported, нет комментария задачи, нет threads.send Manager'у; журнал: scope_rejected { kind: 'violation', files: [три пути], count: 1, max: 3 }. После `git checkout`/`rm` лишнего повторный orch_report проходит (шаг reported)."
  - criterion: "Тест: переименование изнутри scope наружу — нарушение."
    proof: "test/scope-guard.test.ts › 'a rename from inside the scope to outside is a violation': `git mv src/util.ts lib/util.ts` (закоммичено), то же без коммита и то же через `mv` без git add → во всех трёх вариантах isError, перечень содержит lib/util.ts. Парный тест 'a rename from outside to inside lists the old path': `git mv docs/notes.md src/notes.md` → перечень содержит docs/notes.md (оба пути проверяются)."
  - criterion: "Тест: удаление файла вне scope — нарушение."
    proof: "test/scope-guard.test.ts › 'deleting a file outside the scope is a violation': `git rm lib/other.ts` (закоммичено) и `rm docs/notes.md` (без коммита) → isError, перечень содержит удалённые пути. Удаление src/util.ts (внутри scope) проходит."
  - criterion: "Тест: plan.md без scope — отказ."
    proof: "test/scope-guard.test.ts › 'a plan without a valid scope refuses the report (fail closed)' (параметризован; план принят от planner'а, затем plan.md переписан или удалён до report'а worker'а): нет frontmatter; битый YAML; frontmatter без scope; scope — строка, а не список; scope: []; запись '!src/**'; запись '../x'; запись '/abs'; пустая запись; plan.md удалён → orch_report ok isError с причиной в тексте и подсказкой про plan_invalid, шаг running, журнал scope_rejected { kind: 'plan' }, ни один файл не оценивался как «внутри scope»."
  - criterion: "Тест: plan_invalid от worker ведёт run в planner."
    proof: "test/chains.test.ts › 'worker to planner needs a plan_invalid verdict' и 'loops count independently' (уже в ветке, ORCH-4) покрывают переход и счётчик worker>planner. Новый test/scope-guard.test.ts › 'plan_invalid skips the scope guard and sends the run to the planner': при файле вне scope worker отдаёт plan_invalid → report принят (guard не вызывался, нет scope_rejected), orch_transition к planner с reason проходит (rework, loop 'worker>planner', count 1), бриф planner'а содержит reason; после нового plan.md и report planner'а worker снова спавнится."
  - criterion: "Решение пользователя: scope валидируется на ok-report planner'а."
    proof: "test/scope-guard.test.ts › 'a planner report without a valid scope is refused in the planner thread': plan.md без scope (и с одной из невалидных записей) → orch_report planner'а isError с причиной и 'rework 1 of 3', шаг running, нет комментария задачи и сообщения Manager'у, `scope_rejected { kind: 'plan' }`; после исправления report проходит; четвёртый отказ → run blocked, Needs you +1, `rework_limit { loop: 'planner:scope' }`."
  - criterion: "Расширение (решение planner'а): служебные файлы run'а не считаются нарушением."
    proof: "test/scope-guard.test.ts › 'role artifacts of the run are not violations, other files under docs/orch are': не отслеживаемые docs/orch/OR-1/{research,plan,work,review}.md (как в живом прогоне) не попадают в перечень; docs/orch/OR-1/extra.txt и docs/orch/OR-2/work.md — попадают."
  - criterion: "Расширение (решение planner'а): worker не может расширить собственный контракт."
    proof: "test/scope-guard.test.ts › 'editing plan.md after the planner reported refuses the report': worker дописал lib/** в scope plan.md и положил lib/new.ts → isError, причина 'plan.md changed after the planner reported', журнал scope_rejected { kind: 'plan' }. После нового plan.md от planner (plan_invalid → planner) guard берёт новый хэш."
  - criterion: "Доработка в рамках механики ORCH-4: счётчик и блокировка."
    proof: "test/scope-guard.test.ts › 'the fourth refused report blocks the run': три отказа подряд — 'rework 1 of 3', '2 of 3', '3 of 3'; четвёртый → шаг failed, run blocked, events rework_limit { loop: 'worker:scope', count: 4, max: 3 } и run_finished { status: 'blocked' }, callRpc('attention').needsYou вырос на 1, Manager получил 'run blocked'. Отдельный тест 'scope refusals and missing reports count separately': после двух отказов guard'а idle без report даёт 'rework 1 of 3' по счётчику worker>worker."
  - criterion: "База diff — коммит старта run'а."
    proof: "test/scope-guard.test.ts › 'only changes after the run started count': файл вне scope, закоммиченный ДО orch_start_run (в начальном коммите, например lib/other.ts), не попадает в перечень; коммиты worker'а после старта — попадают."
  - criterion: "Guard срабатывает только на ok-report роли с writes: true."
    proof: "test/scope-guard.test.ts › 'reviewer and planner reports are not guarded': грязное дерево (lib/new.ts) не мешает report reviewer ok. test/shipped-profiles.test.ts › 'only the worker writes': writes: true только у worker."
  - criterion: "Миграция не ломает существующие данные."
    proof: "test/store.test.ts › 'old orch_runs rows stay readable after the scope migration'; весь существующий набор (473 теста) зелёный после правки каркаса."
out_of_scope:
  - "Push, PR, shipper и watcher (ORCH-6); что делать с неотслеживаемыми docs/orch/<KEY>/*.md при ship — решает ORCH-6."
  - "Guard для ролей кроме worker; контроль файлов planner'а, reviewer'а, scout (read-only роли не проверяются)."
  - "Проверка seams, acceptance и out_of_scope в plan.md: guard и валидация planner'а смотрят только на scope."
  - "Worktree на удалённом хосте: git запускается локально через execFile; удалённые окружения не поддерживаются."
  - "Игнорируемые git'ом (.gitignore) файлы: git их не показывает, guard их не видит; в PR они не попадают."
  - "Подмодули и вложенные репозитории."
  - "Run'ы, начатые до этой миграции: base_sha / plan_sha у них NULL, guard отказывает по fail closed (Manager заводит run заново)."
  - "Правка Manager'а (roles/manager.md), UI, метрики retro."
---

# ORCH-5 — Scope guard на plan.md

## Проверено planner'ом

- Ветка `bb/orch-5-planner-…` от `ticket/orch-5` (`5bd905b`); тестов и `node_modules` в worktree нет: шаг 0 — `npm ci`.
- `engine/tools.ts` › `orch_report`: порядок сейчас — разбор verdict → чтение артефакта через `files.read` → `store.finishStep` → комментарий → сообщение Manager'у. Guard встаёт между проверкой артефакта и `finishStep`.
- Доработка в ORCH-4 = счётчик петли `store.bumpRework(runId, loop)` + блокировка при `count > chain.maxRework` через `blockRun` (событие `rework_limit`, комментарий, карточка Needs you). Петля без отката — `loopKey(role, role)` = `worker>worker` для шага без report (`engine/settle.ts`). Рёбра `worker>worker` в Profiles.md нет, перехода тут не бывает.
- `worker → planner` уже разрешён только при `plan_invalid`: условие `when` в `profiles/Profiles.md` (oneshot, implement, bugfix), тесты `test/chains.test.ts` › 'worker to planner needs a plan_invalid verdict' и 'loops count independently', `test/shipped-profiles.test.ts` › 'worker to planner is conditional on plan_invalid…'. Критерий «plan_invalid ведёт run в planner» уже покрыт; добавляется только проверка, что guard на `plan_invalid` не срабатывает.
- Роль с `writes: true` — только worker (`roles/*.md`). Артефакты ролей: `research.md`, `plan.md`, `work.md`, `review.md`, `ship.md`, `watch.md`; путь `docs/orch/<KEY>/<artifact>` (`artifactFor` в `tools.ts`).
- Worktree run'а создаётся `environments.experimental_create` и сразу готов; `orch_runs` хранит `worktree_path`, `worktree_branch`. Колонки базы нет. Миграции — массив `ENGINE_MIGRATIONS` в `engine/store/migrations.ts` (версия = индекс).
- `yaml` уже в зависимостях; `splitFrontmatter` в `engine/profiles/load.ts` не экспортируется. `picomatch@4.0.7` лежит в lock транзитивно, в `package.json` не объявлен, типов нет.
- `engine/profiles/load.ts` уже запускает `git` через `execFileSync` — запуск git из плагина допустим.
- Хэш артефакта: `files.read` в testing host стабит `sha256: 'x'`; хэш считается самим плагином (`node:crypto` по `content`).

## Решения

- **D1 Где срабатывает.** В `orch_report`, когда `role.writes === true` и `verdict.status === 'ok'` (сегодня только worker). После проверки, что артефакт `work.md` есть и непуст, до `store.finishStep`. `plan_invalid` и любые другие статусы guard не вызывают. Срабатывает на каждом ok-report worker'а, включая доработки после reviewer и watcher.
- **D2 База diff.** `base_sha` — `git rev-parse HEAD` в worktree сразу после готовности окружения в `orch_start_run`; хранится в новой колонке `orch_runs.base_sha`. Это точка ветвления ветки run'а от базы (worktree создан без единого коммита). База не двигается, если базовая ветка уйдёт вперёд. Если `rev-parse` упал, run стартует, `base_sha = NULL`, событие `base_unavailable`; guard тогда отказывает (fail closed, kind `git`).
- **D3 Какие изменения считаются.** Объединение двух команд (`git -C <worktree path>`, `-z`, `GIT_OPTIONAL_LOCKS=0`, `timeout` 30 с):
  1. `diff --name-status -z -M --no-color --no-ext-diff <base_sha> --` — дерево против базы: закоммиченное, добавленное в индекс и не добавленное, правки и удаления отслеживаемых файлов. Разбор: статусы `R*` и `C*` дают ДВА пути (оба идут в проверку), остальные — один.
  2. `ls-files --others --exclude-standard -z` — не отслеживаемые файлы. Не отслеживаемый переименованный файл виден как «удалён старый + не отслеживаемый новый», поэтому оба пути проверяются и без индекса. Индекс guard не меняет.
  Пути — POSIX относительно корня репозитория. Результат — множество путей.
- **D4 Служебные файлы run'а.** Из множества исключаются ровно `docs/orch/<KEY>/<artifact>` для каждого артефакта роли из снимка профилей run'а (`research.md`, `plan.md`, `work.md`, `review.md`, `ship.md`, `watch.md`), закоммиченные или нет. Любой другой путь под `docs/orch/…` (чужой ключ, лишний файл) оценивается как обычный. Роли и их тексты не меняются (кроме Q2).
- **D5 Откуда plan.md и защита контракта.** Guard читает `docs/orch/<KEY>/plan.md` из worktree через `files.read` (как артефакты). Чтобы worker не расширил scope правкой plan.md, при каждом принятом ok-report planner'а (после валидации по D11) `sha256` содержимого сохраняется в `orch_runs.plan_sha` (новая колонка, перезапись при каждом новом report planner'а). Guard сверяет хэш текущего файла с `plan_sha`; расхождение или `NULL` — отказ (kind `plan`). Сам plan.md из D4 в перечень нарушений не попадает. Порядок в `checkScope`: прочитать plan.md → `readScope` (D6) → сверка с `plan_sha` → diff.
- **D6 Формат scope.** Во frontmatter plan.md ключ `scope`: непустой список строк-глобов picomatch (`{ dot: true }`), относительно корня репозитория, без `./`. Каталог пишется как `dir/**` (запись `dir` не покрывает файлы внутри). Недопустимо: пустой список, не строка, пустая строка, начало с `!`, `/`, `./`, сегмент `..`, обратный слэш, символ NUL. Остальные ключи (`ticket`, `seams`, `acceptance`, `out_of_scope`) guard не проверяет. Разбор: `splitFrontmatter` (экспортируется из `load.ts`) + zod `looseObject({ scope })`. Нет frontmatter, битый YAML, дубль ключа, нет `scope`, любая недопустимая запись — fail closed.
- **D7 Что значит «доработка».** Нарушение не создаёт переход в Profiles (ребра `worker>worker` нет) и не кладёт report в журнал как принятый. Tool возвращает `isError` с перечнем файлов, шаг остаётся `running`, тот же worker-тред исправляет и вызывает `orch_report` снова (контекст и токены сохраняются). Каждый отказ guard'а — `store.bumpRework(runId, 'worker:scope')` (ключ `<role>:scope`, отдельный от `worker>worker`) и событие `scope_rejected { stepId, kind: 'violation' | 'plan' | 'git', files?, message?, count, max }`. Пока `count <= chain.maxRework`, Manager не получает сообщений (в журнале и комментариях нет «reported»). Текст отказа: `scope violation (rework N of M): outside the plan scope: <файлы по одному в строке>. Scope: <глобы>. Revert or move these changes inside the scope and call orch_report again; if the plan really needs them, report plan_invalid and list them in plan_issues.` Для kind `plan` — причина разбора + `report plan_invalid so the planner fixes the plan`. Для kind `git` — причина без совета.
- **D8 Лимит.** `count > chain.maxRework` (четвёртый отказ при 3): `store.failStep`, событие `rework_limit { loop: 'worker:scope', count, max }`, `blockRun(…, 'rework_limit')` (комментарий задачи + карточка Needs you), `notifyManager('… run blocked: <причина>')`, tool возвращает `run blocked: …; the user was notified`. Если `failStep` вернул false (шаг уже failed) — `step failed`, как в остальном коде.
- **D9 Подключение.** Новый `engine/scope.ts`: `readScope(text)`, `changedPaths(dir, base)`, `headOf(dir)`, `checkScope(input)`. В `tools.ts`: запись `base_sha` при старте, запись `plan_sha` при принятом ok-report planner'а, валидация scope на report planner'а (D11), вызов guard'а worker'а и хелпер `refuse(run, step, role, result)` (счётчик, событие, лимит), общий для worker'а и planner'а.
- **D10 Зависимость.** `picomatch` (`^4`) в dependencies, `@types/picomatch` в devDependencies. Свой glob-матчер не пишем.
- **D11 Валидация scope на report planner'а (решение пользователя).** В `orch_report` для роли `planner` (статус `ok`) после проверки артефакта и до `store.finishStep` plan.md проходит `readScope` (D6). Ошибка — отказ тем же способом, что D7: `isError`, шаг `running`, planner чинит plan.md в своём треде и вызывает `orch_report` снова; счётчик `planner:scope`, событие `scope_rejected { kind: 'plan' }`, лимит и блокировка как в D8. Текст: `plan.md has no valid scope (rework N of M): <причина>. Fix the frontmatter and call orch_report again.` `plan_sha` пишется только принятому плану. Остальные ключи frontmatter (`seams`, `acceptance`, `out_of_scope`) не проверяются. Проверка guard'а worker'а (D5–D6) остаётся: fail closed не зависит от валидации planner'а.

## Матрица сценариев (всё seam 1 на реальном git, кроме S*)

| # | Сценарий | Ожидание |
|---|---|---|
| 1 | В scope: закоммитан src/a.ts, не закоммичена правка src/util.ts, не отслеживаемый src/new.ts | ok, шаг reported |
| 2 | Вне scope: не отслеживаемый lib/new.ts + закоммиченная правка lib/other.ts + не закоммиченная правка docs/notes.md | отказ, три пути, шаг running, нет комментария и сообщения Manager'у; починка → ok |
| 3 | `git mv src/util.ts lib/util.ts`: закоммичено / в индексе / голый `mv` | отказ, lib/util.ts в перечне во всех трёх |
| 4 | `git mv docs/notes.md src/notes.md` | отказ, docs/notes.md в перечне |
| 5 | `git rm lib/other.ts` закоммичено; `rm docs/notes.md` без коммита; удаление src/util.ts | первые два — отказ, третье — ok |
| 6 | Планы без scope: нет frontmatter / битый YAML / нет ключа / строка / [] / `!x` / `../x` / `/abs` / пустая запись / файла нет | отказ kind `plan`, подсказка про plan_invalid |
| 7 | worker дописал lib/** в plan.md | отказ 'plan.md changed after the planner reported' |
| 8 | Служебные docs/orch/OR-1/*.md не отслеживаемые; docs/orch/OR-1/extra.txt; docs/orch/OR-2/work.md | первые не нарушение, два остальных — нарушение |
| 9 | `plan_invalid` при файле вне scope | принят без guard, transition к planner проходит, reason в брифе planner'а, после нового плана worker снова спавнится |
| 10 | Четыре отказа подряд; отдельно два отказа и idle без report | 'rework 1 of 3' … '3 of 3', четвёртый: шаг failed, run blocked, Needs you +1, Manager уведомлён; после двух отказов idle даёт 'rework 1 of 3' по `worker>worker` |
| 11 | lib/other.ts изменён в начальном коммите (до старта) | не в перечне; коммиты worker'а после старта — в перечне |
| 12 | reviewer ok при грязном дереве; planner ok с лишним файлом | не проверяются |
| 13 | Миграция: старая строка orch_runs | читается, base_sha / plan_sha NULL |
| 14 | planner ok-report с plan.md без валидного scope; четыре отказа подряд | отказ в треде planner'а, шаг running; после правки report проходит; четвёртый отказ — blocked, Needs you +1 |
| S1 | Реальный BB-worktree, реальные planner и worker | см. «Что проверяет Manager вручную» |

## Что проверяет Manager вручную (в testing host нельзя)

1. Живой прогон `--chain implement` на тривиальной задаче в реальном worktree: guard не даёт ложных срабатываний на не отслеживаемые `docs/orch/<KEY>/*.md`; `git merge-base HEAD <базовая ветка>` в worktree равен коммиту, от которого создан worktree, и перечень нарушений не содержит файлов из истории базы (колонку `base_sha` RPC не отдаёт).
2. Реальный planner пишет plan.md, который проходит `readScope` (формат scope в живом выводе модели): в журнале нет `scope_rejected` kind `plan` на правильной работе.
3. Реальный worker получает отказ с перечнем файлов, чинит их в том же треде и повторно вызывает `orch_report`; не зацикливается и не правит plan.md.
4. Живой `plan_invalid` от worker'а возвращает run к planner'у, planner обновляет plan.md, worker стартует снова.
5. Четвёртый отказ guard'а: карточка Needs you на реальной доске — только тестом, вживую по желанию.
6. Не проверяется нигде: worktree на удалённом хосте, игнорируемые файлы, run'ы до миграции.

## Шаги для worker'а (TDD)

Команды: `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`, `bb plugin build .`. Один файл: `~/.codex/shared/bin/heavy npm test -- test/scope-guard.test.ts`. Без комментариев в коде. Коммиты маленькие, только в ветку worktree; ни push, ни PR.

### Шаг 0 — окружение
`npm ci`; `npm install picomatch@^4`; `npm install -D @types/picomatch`. В `git diff` только `package.json` и `package-lock.json`, только эти две записи. База: `heavy npm test` (44 файла, 473 теста) и `heavy npm run typecheck` зелёные до правок.

### Шаг 1 — каркас тестов (рефакторинг, зелёный до и после)
`test/support/engine-harness.ts`: `activate()` после создания `envDir` делает `git init -b main`, локальные `user.name`/`user.email`, `commit.gpgsign=false`, кладёт `src/index.ts`, `src/util.ts`, `lib/other.ts`, `docs/notes.md`, коммит. Хелпер `git(...args)` (execFileSync в `envDir`). `planWith(scope: string[])` собирает plan.md с `ticket`, `scope`, `seams`, `acceptance`, `out_of_scope`. `writeArtifact('planner')` по умолчанию пишет `planWith(['src/**'])`. `driveToWorker(harness, runId, plan?)`: ведёт до worker, planner-артефакт — переданный plan. Все 473 теста зелёные (guard ещё нет).

### Шаг 2 — RED, база и миграция
`test/store.test.ts`: тест на миграцию (старая строка orch_runs читается, `base_sha`/`plan_sha` NULL, новая получает `base_sha`). `test/scope-guard.test.ts`: сценарий 11 и сценарий 1. RED: колонок нет, `base_sha` не пишется. GREEN: две `ALTER TABLE orch_runs ADD COLUMN base_sha TEXT` и `… plan_sha TEXT` в конец `ENGINE_MIGRATIONS`; `NewRun.baseSha` и `RunRow` в `engine/store/runs.ts`, `setPlanSha(runId, sha)`; `headOf(dir)` в `engine/scope.ts`; запись `base_sha` в `orch_start_run` (при ошибке — NULL и событие `base_unavailable`).

### Шаг 3 — RED/GREEN, ядро guard'а
Тесты сценариев 2, 3, 4, 5 (RED: report с файлом вне scope принимается; позитивные сценарии проходят уже сейчас — ожидаемо). GREEN: `engine/scope.ts` — `changedPaths` (D3: разбор `-z`, оба пути у `R*`/`C*`, объединение с `ls-files --others`), `checkScope` (picomatch по `readScope`), хук в `orch_report` между проверкой артефакта и `finishStep` для `role.writes && status === 'ok'`, хелпер `refuse` (счётчик `<role>:scope`, событие `scope_rejected`, текст D7). Лимит пока без блокировки.

### Шаг 4 — RED/GREEN, plan.md и контракт
Тесты сценариев 6 и 7. GREEN: экспорт `splitFrontmatter` из `engine/profiles/load.ts`; `readScope` (D6, zod `looseObject`); запись `plan_sha` при ok-report planner'а (`node:crypto` sha256 по прочитанному `content`; до шага 7 — безусловно); сверка хэша в `checkScope`; тексты kind `plan`.

### Шаг 5 — RED/GREEN, служебные файлы и охват ролей
Тесты сценариев 8, 9, 12. GREEN: исключение `docs/orch/<KEY>/<artifact>` из D4 (по артефактам снимка профилей run'а); проверка, что ветка `plan_invalid`/не-writes ролей минует guard (если не работает — поправить условие хука).

### Шаг 6 — RED/GREEN, лимит
Тест сценария 10. GREEN: в `refuse` при `count > chain.maxRework` — `failStep`, `rework_limit`, `blockRun`, `notifyManager` (D8). Независимость счётчиков проверяет отдельный тест: два отказа guard'а, затем idle без report → `rework 1 of 3` по `worker>worker`.

### Шаг 7 — RED/GREEN, валидация scope на report planner'а (D11)
Тест сценария 14: planner ok-report с plan.md без scope → отказ, шаг running, `scope_rejected { kind: 'plan' }`, 'rework 1 of 3', после правки проходит и `plan_sha` записан; четвёртый отказ блокирует run (Needs you +1). RED: report принимается. GREEN: вызов `readScope` в `orch_report` для роли `planner` до `finishStep`, `refuse` с ключом `planner:scope`; `plan_sha` пишется только для валидного плана (шаг 4 писал безусловно — условие сужается).

### Шаг 8 — документы и профили
`test/shipped-profiles.test.ts` › 'only the worker writes'. `profiles/Profiles.md`: раздел «Scope guard» (когда срабатывает, база, формат scope, служебные файлы, лимит). `roles/planner.md` — формат scope (`dir/**`, пути от корня репозитория, без `./`); `roles/worker.md` — что делать при отказе guard'а, и что plan.md не править. Версия профилей = git-коммит репо, существующие run'ы остаются на снимке.

### Шаг 9 — проверка целиком
`heavy npm test`, `heavy npm run typecheck`, `bb plugin build .` — 0. `git status` чист, `git log` только локальные коммиты, push не делался. В отчёте `work.md`: проверенное и не проверенное (список «Что проверяет Manager вручную»).

## Сверка плана на самопротиворечия

- Guard только по `writes: true` + `ok`; `plan_invalid` его обходит (D1) — согласовано со сценарием 9 и текстом kind `plan`, который советует `plan_invalid`.
- plan.md исключён из перечня нарушений (D4), но защищён хэшем (D5): правка plan.md ловится как kind `plan`, не как нарушение файла — сценарии 7 и 8 не пересекаются.
- Отказ guard'а не создаёт переход и не вызывает `orch_transition`, поэтому правила Profiles.md и счётчики петель по рёбрам не затронуты; отдельный ключ `worker:scope` не делит счётчик с `worker>worker`.
- Лимит и блокировка используют те же `blockRun`/`notifyManager`, что ORCH-4: карточка Needs you появляется и здесь.
- База — коммит старта (D2): сценарий 11 проверяет это; run до миграции не имеет базы и отказывается по fail closed (out_of_scope).
- Критерий «план без scope — отказ» выполняется в guard'е worker'а независимо от D11. Порядок в `checkScope`: прочитать plan.md → `readScope` → сверка с `plan_sha` → diff. Из-за D11 невалидный план от planner'а не принимается, поэтому сценарий 6 готовит случай так: planner сдаёт валидный план, затем plan.md переписывается (или удаляется) до report'а worker'а; разбор scope идёт раньше хэша, и причиной отказа в тесте будет именно невалидный scope. Сценарий 7 (валидный, но изменённый plan.md) упирается в хэш.
- Scope самого ORCH-5 включает `package.json` и `package-lock.json` (зависимость `picomatch`), чего не было в планах ORCH-3/4; других путей вне перечня шаги не трогают. `roles/planner.md`, `roles/worker.md` и `Profiles.md` правятся в шаге 8.

## Отклонения от тикета и спеки

Не заложено ни одно отклонение как решённое. Расширения сверх буквы тикета, принятые пользователем: D4/D5 (служебные файлы и хэш плана), D10 (picomatch), правка каркаса тестов (шаг 1), D11 (валидация scope на report planner'а), правки `roles/planner.md` и `roles/worker.md` (шаг 8).

## Решения пользователя по вопросам плана

1. Форма доработки (D7): отказ в `orch_report` того же worker-треда, шаг `running`, счётчик `worker:scope`, Manager не вмешивается до блокировки.
2. Валидация scope на ok-report planner'а: да, безусловно (D11, шаг 7).
3. Правки `roles/planner.md` и `roles/worker.md`: да (шаг 8).

Открытых вопросов нет.
