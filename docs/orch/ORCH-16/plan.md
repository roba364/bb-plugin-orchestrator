---
ticket: ORCH-16
epic: ORCH-1
base: ticket/orch-16
scope:
  - engine/store/migrations.ts
  - engine/store/runs.ts
  - engine/store/identity.ts
  - engine/context.ts
  - engine/tools.ts
  - engine/epic.ts
  - engine/start.ts
  - engine/index.ts
  - engine/manager-recovery.ts
  - engine/checkout.ts
  - engine/block.ts
  - engine/finish.ts
  - engine/watch.ts
  - engine/rpc.ts
  - engine/run-view.ts
  - README.md
  - test/**
seams:
  - "seam 1 — весь плагин через SDK testing host (test/support/engine-harness.ts). Входы: `h.runCli(['task','project','create'|'update'|..., ...])`, `h.runCli(['task','move', 'OR-1', '--project', 'NEW'])`, `h.runCli(['start', <key>], LAUNCHER)`, `tool(h, 'orch_start_run' | 'orch_spawn_role' | 'orch_report' | 'orch_transition' | 'orch_finish' | 'orch_next_task' | 'orch_get_task', input, ctx)`, `h.callRpc('deleteTask' | 'updateProject' | 'getTaskByKey' | 'listComments' | 'orchListRuns' | 'orchGetRun' | 'attention')`, `h.sdk.stub('environments.experimental_create' | 'threads.spawn' | 'threads.get', ...)`, `settle`, `h.runSchedule('orch-sweep')`, `h.runService('orch-pr-watch')`. Выходы: `runCreates(h)` (сколько worktree создано), `h.inspection.sdk.callsTo('threads.spawn' | 'environments.delete')` (проект, environment, prompt роли), результаты tools (`isError`, текст с id run'а и действием), комментарии и статус задачи, `orchListRuns` (сколько active), `attention` (Needs you). Таблицы напрямую не читаются."
  - "seam 2 — миграция и backfill движка (test/store.test.ts, единственный тест на таблицы по этому тикету, как в ORCH-4/9/14): `migrateEngine(db)` + `backfillTaskIds(db)` на БД со строками старой формы и настоящей схемой трекера (`createTasksStore(db)` из tracker/db). Выход: `createRunStore(db).getRun/activeRunForTask/createRun`, события run'а. Проверяет, что backfill читает старые строки, что уникальный индекс не даёт второго active run и отпускает после done/blocked."
  - "seam 3 — панель Runs через `@get-bb/plugin-sdk/testing/app` (test/runs-panel*.test.tsx), только для пункта B: те же тесты и ассерты, другая сборка фикстуры."
  - "Не проверяется тестами: живой BB host (реальный перенос задачи между bb-проектами во время работы роли). Закрывается ручной проверкой после merge (ORCH-13 прогоны)."
acceptance:
  - criterion: "AC1-a. После переноса при активном run запуск по старому и новому ключу видит один run; ни второго worktree, ни второй пишущей роли."
    proof: "test/task-identity.test.ts › 'a task moved between tracker projects keeps one active run for both keys' (flip второго теста audit-identity.test.ts: run на OR-1, `task move OR-1 --project NEW`; Manager №2 запущен `start NEW-1`, его `orch_start_run NEW-1` → `isError true`, текст содержит `already has an active run`, id существующего run'а и NEW-1; Manager №1 с ключом NEW-1 тоже получает этот отказ, а не `not the Manager`; `runCreates(h)` = 1; `orchListRuns` содержит ровно один active run; `threads.spawn` ролей не прибавилось). Парный: 'the same holds after the tracker project prefix is renamed' (`updateProject` меняет prefix OR→ZZ без alias: старый ключ OR-1 уже не резолвится, `orch_start_run ZZ-1` → тот же отказ с id run'а, `orch_next_task` эпика показывает `activeRunId` этого run'а)."
  - criterion: "AC1-b. Параллельные запросы."
    proof: "test/task-identity.test.ts › 'two parallel starts for the old and the new key create one run': Manager №1 (OR-1) и Manager №2 (NEW-1) после переноса, run ещё нет; стаб `environments.experimental_create` ждёт `tick()`; `Promise.all([orch_start_run(M1, 'OR-1'), orch_start_run(M2, 'NEW-1')])` → ровно один `isError false`, второй содержит `already has a run starting` либо `already has an active run`; `runCreates(h)` = 1; `orchListRuns` — один run. Парный (подстраховка БД): test/store.test.ts › 'a second active run for one task id is rejected by the store' (`createRun` с тем же `taskId` бросает ошибку `ActiveRunExistsError`, а после `finishRun(done)` и после `blockRun` создаётся снова). Ветка cleanup worktree при `ActiveRunExistsError` из `createRun` через плагин не воспроизводится (в процессе гонку выигрывает `reserve`): она остаётся подстраховкой на несколько строк, покрыта store-тестом на ошибку и ревью, это зафиксировано как непроверенное"
  - criterion: "AC2-a. Активный run завершает исходную задачу по её устойчивому ID; смена проекта/ключа не перенаправляет уже выданное задание в другой checkout."
    proof: "test/task-identity.test.ts › 'a run keeps its checkout and artifact paths after the task moves to another bb project': run implement на OR-1 (bb-проект proj_linked), planner отчитался; проект NEW привязан к `proj_other`, `task move OR-1 --project NEW`; `orch_spawn_role worker` → `threads.spawn` с `projectId: 'proj_linked'`, `environment: {type:'reuse', environmentId:'env-orch/OR-1'}`, prompt содержит `docs/orch/OR-1/work.md` и текущий ключ NEW-1; `runCreates(h)` не вырос; `proj_other` в вызовах SDK нет. 'the report comment and the in_review status land on the moved task by id' (после `updateProject` prefix OR→ZZ, когда ключ OR-1 нигде не резолвится: `orch_report` комментирует задачу, `orch_finish done` ставит `in_review`, `allComments(h, 'ZZ-1')` содержит комментарии роли). 'a blocked run comments on the moved task' (`orch_finish blocked`: комментарий `Run blocked` на задаче и карточка Needs you с ключом run'а)."
  - criterion: "AC2-b. При исчезнувшей задаче возвращается объяснимый результат."
    proof: "test/task-identity.test.ts › 'a vanished task gives an explainable refusal, not a crash': run active, `callRpc('deleteTask')`; `orch_spawn_role` → `isError true`, текст содержит id run'а, ключ, `no longer exists` и `orch_finish` с `blocked`; `orch_finish done` → `isError true`, run остаётся `active`, текст объясняет то же; `orch_finish blocked` → успех, run `blocked`, событие `comment_failed` не роняет вызов, карточка Needs you создана, `orchGetRun` содержит событие `task_missing`; `orch_report` роли при исчезнувшей задаче принимается, в `problems` ответа — `task … no longer exists` (отчёт не теряется). 'a merged PR of a vanished task finishes the run' (вариант решения вопроса Q2: watcher видит merge, задача удалена → run `done`, событие `task_missing`, Manager уведомлён; без бесконечных повторов `merge_finish_failed`)."
  - criterion: "AC3-a. Существующие записи, созданные до изменения схемы."
    proof: "test/store.test.ts › 'runs and managers created before the task id column are backfilled': строки старой формы (до миграции task_id): run на OR-1 (ключ жив), run на старый ключ перенесённой задачи (alias), run на несуществующий ключ, Manager на OR-1 → после `migrateEngine` ×2 и `backfillTaskIds` ×2: id проставлены у первых двух и у Manager'а, у третьего `task_id` NULL, повторный запуск ничего не меняет; `activeRunForTask({id, key})` находит run по новому и по старому ключу. 'two legacy active runs of one moved task keep the oldest and flag the other' (оба active, ключи OR-1 и NEW-1 одной задачи: старший получает id, у младшего `task_id` NULL, событие `task_identity_conflict`, миграция не падает; поведение — ответ на вопрос Q1). 'backfill is a no-op without tracker tables'. test/task-identity.test.ts › 'a legacy run without task id still blocks a second start by its key' (run с NULL id и живым ключом: `activeRunForTask` ловит по `task_key`)."
  - criterion: "AC3-b. Возможность нового run после завершения первого."
    proof: "test/task-identity.test.ts › 'a new run starts after the first one is done, blocked or failed' (run1 research → scout отчитался → `orch_finish done`; после переноса задачи `orch_start_run NEW-1` создаёт run2: другой id, второй worktree `orch/NEW-1`, `orchListRuns` — один active и один done; аналог после `orch_finish blocked`)."
  - criterion: "Пункт A. `enforceManagerCheckout` для заменённого Manager'а."
    proof: "test/manager-checkout.test.ts › 'a replaced Manager with a dirty checkout is refused without a Needs you card': run, Manager thr-1 failed, grace, `orch-sweep` → Manager заменён (по образцу test/manager-recovery.test.ts); checkout грязный (`writeFileSync` в `managerDir`); любой Manager-tool от thr-1 (`orch_spawn_role`, `orch_start_run`, `orch_get_task`) → `isError true`, текст `not the Manager`; `attention().needsYou` и список карточек не выросли, события `manager_checkout_dirty` нет, `dirty_sig` не пишется (повтор вызова даёт тот же результат). Контроль: действующий Manager с тем же грязным checkout по-прежнему блокирует run (существующие тесты EDITS остаются зелёными)."
  - criterion: "Пункт B. Флак test/runs-panel.test.tsx под нагрузкой."
    proof: "Причина (измерено на idle: файл 24 с, тест ≈1.6–2.0 с, 94% времени тестов в `buildFeed`): каждый из 14 тестов заново строит три run'а через ~55 вызовов tools, каждый вызов Manager-tool запускает 4+ процесса git (`enforceManagerCheckout`), плюс `activate()` создаёт два git-репозитория. Под нагрузкой 40–70 стоимость растёт ×10–12 → тест выходит за `testTimeout` 20 с; падают разные тесты, потому что падает любой, кому не повезло. Исправление: read-only тесты делят одну фикстуру из `beforeAll` (test/runs-panel.test.tsx), тесты, меняющие run, и тест баннера вынесены в test/runs-panel-live.test.tsx с облегчённой фикстурой из одного run (`buildLimitedFeed`). Ассерты и тела тестов не меняются, `testTimeout` не трогается. Доказательство: (1) до правки под rig из 40 busy-loop процессов `heavy npx vitest run test/runs-panel.test.tsx` ×3 даёт ≥1 падения по таймауту; (2) после правки тот же rig ×5 — 0 падений; (3) idle-время файлов падает с 24 с до ≈5 с суммарно, тестов 15 + 15 = те же 15 по именам."
out_of_scope:
  - "Отказ `bb orchestrator start <key>` при уже активном run задачи (лишний Manager-тред и checkout остаются возможными; защита стоит на `orch_start_run`). Вынесено вопросом Q3."
  - "Показ актуального ключа в списке Runs: колонка и заголовок продолжают показывать ключ на момент старта (`orch_runs.task_key`); заголовок задачи берётся по id. Путь артефактов `docs/orch/<ключ при старте>/…` и имя ветки/worktree `orch/<ключ>` не меняются: это и есть гарантия, что выданное задание не уходит в другой checkout."
  - "Перенос уже идущего run между bb-проектами и переезд worktree: run всегда остаётся в bb-проекте и checkout, где стартовал."
  - "Изменения трекера (tracker/**): moveTaskToProjectTransaction, alias-таблица, `getTask`/`getTaskByKey` остаются как есть; движок только читает их через существующий RPC и (для backfill) таблицы той же БД."
  - "Запрет второго active run на уровне эпика или между разными задачами; параллельные Manager'ы на одну задачу (второй Manager может существовать, run у него не стартует)."
  - "Правки Profiles.md, ролей, лимитов, роли watcher; полный прогон набора локально — гейт CI PR."
  - "Тест из audit-identity.test.ts про окно spawn↔регистрация (ORCH-15, уже закрыт в test/spawn-window.test.ts)."
---

# ORCH-16 — один active run на задачу трекера при смене ключа (+ пункты A и B)

Ветка `ticket/orch-16` от `epic/orch-1`. Код здесь не пишется: это план для worker'а. Команды — из корня репозитория, тесты и typecheck через `~/.codex/shared/bin/heavy`. Комментариев в коде нет.

## Что есть сейчас (проверено по коду)

- `engine/store/runs.ts › activeRunForTask(taskKey)` — `WHERE task_key = ? AND status = 'active'`; `createRun` просто вставляет строку. Ограничения в БД нет.
- `engine/tools.ts › orch_start_run`: Manager допускается по строке (`manager.task_key !== taskKey`, у эпика — `children.some(child.key === taskKey)`); дальше `findTask(taskKey)` (alias-aware), `activeRunForTask(taskKey)`, `context.reserve('task:' + taskKey)`, worktree `orch/${taskKey}`, `createRun({ taskKey, ... })`. Все три проверки — по строке, поэтому OR-1 и NEW-1 для одной задачи — разные «задачи».
- Остальной код ходит к задаче по ключу, записанному в run: `findTask(context, run.task_key)` в `engine/tools.ts` (orch_spawn_role, orch_report), `engine/finish.ts` (`in_review`), `engine/block.ts`, `engine/watch.ts`. После смены префикса проекта (`updateProject`) alias не создаётся, и старый ключ не резолвится вовсе: живой run получает `task OR-1 not found`.
- Стабильный ID задачи есть: `tracker/db/store.ts` `tasks.id`; RPC `getTask({ taskId })` отдаёт задачу или `null`; ключи переносимых задач сохраняются в `task_key_aliases` (`moveTaskToProjectTransaction`, строки 1156–1230). Трекер и движок пишут в одну БД (`bb.storage.database()`), трекер создаёт свои таблицы раньше (`registerTracker` до `registerEngine`, server.ts).
- Что уже защищает от «переадресации checkout»: run хранит `project_id`, `worktree_env_id`, `worktree_path`, а `orch_spawn_role` берёт их из run (`threads.spawn({ projectId: run.project_id, environment: { type: 'reuse', environmentId: run.worktree_env_id } })`). План сохраняет это и добавляет тест.
- `engine/checkout.ts › enforceManagerCheckout` берёт `store.getManager` (включая заменённого); для заменённого Manager'а без active run (`activeRunForManager` пуст, run перешёл к новому) срабатывает ветка с карточкой Needs you.
- Флак: измерено `heavy npx vitest run test/runs-panel.test.tsx --reporter=verbose` на idle (load 2.7): 15/15 зелёные, 24 с, по 1.5–2.0 с на тест, 94% — `buildFeed`.

## Решения плана

1. **Идентичность — колонка `task_id`** в `orch_runs` и `orch_managers` (TEXT, nullable: старые строки и run'ы с исчезнувшей задачей). `task_key` остаётся «ключом на момент старта»: из него строятся путь артефактов (`docs/orch/<ключ>/…`), имя worktree и подписи.
2. **Уникальность — в БД и в памяти.** Частичный уникальный индекс `orch_runs (task_id) WHERE status = 'active' AND task_id IS NOT NULL`; в памяти `context.reserve('task:' + task.id)` вместо `'task:' + taskKey`. Индекс — подстраховка для гонки между процессами и для любых путей, минующих проверку.
3. **Поиск по обоим ключам** — через `findTask(key)` (alias-aware, уже есть) → `task.id` → `activeRunForTask({ id, key })`. NULL-run'ы (старые) ловятся дополнительно по `task_key`.
4. **Работа активного run'а с задачей — по id:** новый `findRunTask(context, run)` (в `engine/context.ts`): при `run.task_id` — RPC `getTask({ taskId })`, иначе fallback на `findTask(run.task_key)`. Результат — `{ ok: true, task }` или `{ ok: false, message }`, где message объясняет: `task <key> (id <task_id>) of run <run8> no longer exists in the tracker; finish the run with orch_finish blocked`. Все места `findTask(context, run.task_key)` заменяются на него.
5. **Manager сопоставляется с задачей по id**, не по строке (иначе Manager №1 после переноса получает «not the Manager of NEW-1»): `orch_start_run`, `manageableTaskError`, `orch_next_task`. Для эпика: id эпика (`manager.task_id`) и id детей из `epicChildren`.
6. **Backfill — код, не SQL-миграция:** `engine/store/identity.ts › backfillTaskIds(db)`, вызывается в `registerEngine` сразу после `migrateEngine`. Идемпотентен (трогает только строки с NULL), no-op без таблиц трекера. Индекс создаётся миграцией до backfill (все id ещё NULL, создание безопасно); `UPDATE OR IGNORE` + проверка `changes` превращают конфликт старых дублей в запись события, а не в падение активации.
7. **Старые дубли** (два active run одной задачи, созданные багом): старший получает id; младшему `task_id` остаётся NULL, пишется событие `task_identity_conflict`, run не трогается (см. Q1).
8. **Исчезнувшая задача:** `orch_spawn_role` и `orch_finish done` отказывают с объяснением и действием; `orch_finish blocked` работает (комментарий не обязателен, `comment_failed` уже терпимо), пишется событие `task_missing`; `orch_report` принимает отчёт, комментарий не критичен (`problems`). Merge PR задачи, которой нет: см. Q2.
9. **Ответ существующему run'у:** отказ несёт id run'а, state и Manager-тред, чтобы Manager мог продолжить тот же run (`orch_get_run` как RPC уже есть; tools его не отдают — не добавляем).

## Шаги (TDD)

### Шаг 0. Окружение
`~/.codex/shared/bin/heavy npm ci` (node_modules нет в worktree; каталог в `.gitignore`). Базовый прогон затронутых файлов: `~/.codex/shared/bin/heavy npx vitest run test/store.test.ts test/manager-checkout.test.ts test/runs-panel.test.tsx` — зелёные.

### Шаг 1. Пункт A — RED → GREEN
- RED: `test/manager-checkout.test.ts` — новый тест из acceptance A. Сборка: `startRun(h)`, затем заменить Manager'а как в `test/manager-recovery.test.ts` (`settle(h, 'thr-1', 'failed')`, стаб `threads.get` → error, `advance(MANAGER_GRACE_MS + MINUTE)`, `h.runSchedule('orch-sweep')`; хелперы `advance`/`clock` — `test/support/handoff.ts`). Затем `writeFileSync(join(managerDir, 'scratch.ts'), 'x\n')` и вызов tool от `MANAGER_CTX` (thr-1). Сейчас: `isError` с `the Manager checkout was changed`, карточка Needs you +1. Ожидание: `not the Manager`, карточек не прибавилось.
- GREEN: `engine/checkout.ts › enforceManagerCheckout` — `const manager = store.getActingManager(threadId)`; остальное без изменений. Заменённый Manager получает `null`, tool сам отказывает проверкой `getActingManager`/`run.manager_thread_id`.
- `~/.codex/shared/bin/heavy npx vitest run test/manager-checkout.test.ts test/manager-recovery.test.ts` — зелёные.
- Commit: `fix: skip the checkout check for a replaced Manager`.

### Шаг 2. Хранилище идентичности — RED → GREEN (seam 2)
- RED: `test/store.test.ts` — тесты из acceptance AC3-a и AC1-b (store): БД `new Database(':memory:')`, `migrateEngine(db)` на срезе старых миграций, `createTasksStore(db)` (tracker/db) для настоящих `projects`/`tasks`/`task_key_aliases`, перенос задачи через `store.tasks.moveTaskToProject`. Ожидания: backfill, идемпотентность, конфликт дублей, no-op без трекера, `createRun` с тем же `taskId` бросает `ActiveRunExistsError`, после `finishRun`/`blockRun` создаётся.
- GREEN:
  - `engine/store/migrations.ts` — **в конец** `ENGINE_MIGRATIONS` (версии по индексу, порядок не менять): `ALTER TABLE orch_runs ADD COLUMN task_id TEXT`, `ALTER TABLE orch_managers ADD COLUMN task_id TEXT`, `CREATE UNIQUE INDEX IF NOT EXISTS orch_runs_one_active_per_task ON orch_runs (task_id) WHERE status = 'active' AND task_id IS NOT NULL`.
  - `engine/store/identity.ts` (новый) — `backfillTaskIds(db)`: проверка `sqlite_master` на `tasks`, `projects`, `task_key_aliases`; для строк с NULL по `created_at, rowid` разбор ключа `^([A-Za-z][A-Za-z0-9]*)-(\d+)$`, поиск `p.prefix = ? COLLATE NOCASE AND t.number = ?`, затем alias (те же запросы, что `getTaskByKeyRow`/`getTaskByAliasRow` в `tracker/db/store.ts`); `UPDATE OR IGNORE orch_runs SET task_id = ? WHERE id = ? AND task_id IS NULL`; при `changes = 0` для run — `INSERT INTO orch_events (run_id, ts, kind, payload_json) VALUES (?, ?, 'task_identity_conflict', ...)` (один раз: только если такого события у run нет).
  - `engine/store/runs.ts` — `RunRow.task_id`, `ManagerRow.task_id` (`string | null`); `NewRun.taskId: string`; `createRun` пишет `task_id`, перехватывает ошибку `/UNIQUE constraint failed/` и бросает экспортируемый `ActiveRunExistsError` с найденным active run; `createManager(..., options.taskId)`; `activeRunForTask(task: { id: string; key: string })` — `WHERE status = 'active' AND (task_id = ? OR (task_id IS NULL AND task_key = ?))`.
  - `engine/index.ts` — `migrateEngine(db); backfillTaskIds(db);`.
- `~/.codex/shared/bin/heavy npx vitest run test/store.test.ts` — зелёные.
- Commit: `feat: store the stable task id on runs and Managers with a one-active-run index`.

### Шаг 3. Движок работает по id — RED → GREEN (seam 1)
- RED: новый `test/task-identity.test.ts` со всеми тестами из acceptance AC1-a/b, AC2-a/b, AC3-a (последний), AC3-b; в начале файла `useEngineHarness()`. Хелперы: `seedProject(h, 'NEW', 'proj_other')` / `launch`/`LAUNCHER` из engine-harness; второй Manager запускается `h.runCli(['start','NEW-1'], LAUNCHER)` (тред из JSON последней строки stdout, как в audit-identity.test.ts); заметка: `MANAGER_CTX` (`thr-1`) — Manager OR-1. Первым (RED-доказательством) вносится второй тест из `audit-identity.test.ts` как есть, он проходит на сломанном коде (`second.isError === false`) — затем переписывается в ожидание отказа. Первый тест вложения (окно spawn↔регистрация) — ORCH-15, в этот файл не переносится.
- GREEN:
  - `engine/context.ts` — `findRunTask(context, run)` (решение 4), `findManagerTask(context, manager)` (id → `getTask`, fallback ключ). `TrackerTask` без изменений.
  - `engine/tools.ts › orch_start_run`: `findTask(taskKey)` ставится **до** проверки Manager'а; допуск Manager'а — `managesTask(context, manager, task)` (новая функция в `engine/epic.ts`, заменяет `manageableTaskError`-сравнение строк: `manager.task_id === task.id` или, для NULL, `findManagerTask(...).id`; у эпика — `children.some(c => c.id === task.id)`); отказ при `activeRunForTask(task)` — `task ${task.key} already has an active run ${run.id} (state ${run.state}, Manager ${run.manager_thread_id})`; `context.reserve('task:' + task.id)`; имя worktree и `taskKey` run'а — `task.key` (канонический текущий ключ), `taskId: task.id`; `createRun` в `try`, `ActiveRunExistsError` → тот же cleanup worktree, что и при `awaitReadyEnvironment` (`environments.delete`), отказ с id чужого run'а. Фиксированный-chain и проверка `firstUnclosed` по эпику сравниваются по `task.id`/ключу ребёнка из `epicChildren` (не по строке запроса).
  - `engine/tools.ts` — `orch_spawn_role` (`findRunTask` вместо `findTask(run.task_key)`; отказ с `message`), `orch_report` (комментарий через `findRunTask`; при `ok: false` — `problems.push(message)`, событие `task_missing`, отчёт принят).
  - `engine/finish.ts › completeRun`, `engine/block.ts › blockRun`, `engine/watch.ts › finishMerged` — `findRunTask`; `completeRun` при исчезнувшей задаче возвращает `message` (вызов `orch_finish done` отказывает, run active), `blockRun` пишет `task_missing` и продолжает (карточка Needs you); `finishMerged` — по Q2.
  - `engine/epic.ts` — `orch_next_task`: `activeRunForTask(next)`; `orch_get_task`/`orch_record_decisions`: допуск через `managesTask`.
  - `engine/start.ts` — `store.createManager(thread.id, projectId, task.key, { ..., taskId: task.id })`. `engine/manager-recovery.ts` — новый Manager наследует `taskId: manager.task_id`; `findTask(context, manager.task_key)` (строка 163) → `findManagerTask`.
  - `engine/rpc.ts`, `engine/run-view.ts` — заголовок задачи по `findRunTask` (кэш по `task_id ?? task_key`); поле `taskKey` run'а остаётся прежним.
- `~/.codex/shared/bin/heavy npx vitest run test/task-identity.test.ts test/engine.test.ts test/epic.test.ts test/races.test.ts test/failures.test.ts test/watch-flow.test.ts test/manager-recovery.test.ts test/store.test.ts` — зелёные (существующие тесты проходят без правок ассертов, кроме ключа в сообщении об отказе, если он встречается в тестах: правится только текст ожидания, не смысл).
- Commit: `feat: keep one active run per tracker task across key changes`.

### Шаг 4. Пункт B — RED → GREEN (seam 3)
- Подготовка воспроизведения: rig нагрузки (вне `heavy`, чтобы не считаться слотом): `for i in $(seq 40); do node -e 'const e=Date.now()+300000;while(Date.now()<e);' & done; wait` в фоне; после замера процессы заканчиваются сами (таймаут 5 мин).
- RED: под rig `~/.codex/shared/bin/heavy npx vitest run test/runs-panel.test.tsx` ×3; зафиксировать, какие тесты упали по `Test timed out in 20000ms` (ожидается ≥1). Если rig не воспроизводит — зафиксировать замер времени по тестам как доказательство причины и идти дальше.
- GREEN:
  - `test/support/runs-feed.ts` — `buildFeed()` разбивается на сборку трёх run'ов (как сейчас) и `buildLimitedFeed()` (только run `limited`: `startRun(implement)` + `twoWorkerAttempts`, без research/shipped); возвращаемое включает `dispose()` — закрывает `host.harness.lifecycle.dispose()` и удаляет `envDir`/`managerDir` **этой** фикстуры (глобалы `activate()` перезаписываются следующим `activate()`, поэтому снимаются в момент сборки). Новый `useSharedFeed()` — `beforeAll(buildFeed)`/`afterAll(dispose)`, отдаёт ленивый `feed()`.
  - `test/runs-panel.test.tsx` — оставить read-only тесты (nav panel, list, unknown usage, timeline, two attempts, reworks, PR link, history note, failing artifact fetch, signal for another run) на общей фикстуре; `useEngineHarness()` из этого файла убирается; тела тестов и ассерты не меняются.
  - `test/runs-panel-live.test.tsx` (новый) — тесты, которые двигают run (`catches up after a lost connection`, `… after the card is opened again`, `a repeated signal does not double a step`, `a signal for an unseen event refreshes the card`) на `buildLimitedFeed()` внутри теста + тест баннера Manager'а (`attention-banner`), `useEngineHarness()` как раньше. Тела и ассерты — перенос как есть.
  - Если под rig останутся падения по `waitFor` (дефолт 1000 мс), а не по тесту: в обоих файлах `configure({ asyncUtilTimeout: 5000 })` из `@testing-library/react` — только если замером подтверждено; `testTimeout` в `vitest.config.ts` не менять.
- Проверка: под rig `heavy npx vitest run test/runs-panel.test.tsx test/runs-panel-live.test.tsx` ×5 — 0 падений; на idle суммарное время ≈5 с, тесты те же 15 по именам (сверить список `--reporter=verbose` до/после).
- Commit: `test: build the runs panel feed once per file so load cannot time tests out`.

### Шаг 5. Документация
- `README.md` рядом с разделом про Manager loss (строка ≈300): абзац «Run identity» — run привязан к `task_id` трекера, ключ при старте остаётся в путях артефактов и именах worktree, active run один на задачу при любом ключе, поведение при исчезнувшей задаче.
- Commit: `docs: describe run identity for moved and renamed tasks`.

### Шаг 6. Проверка целиком (testing host = SDK fake plugin host)
- `~/.codex/shared/bin/heavy npm run typecheck`
- `~/.codex/shared/bin/heavy npm test` — один раз на финальном HEAD (решение эпика: npm; полный прогон здесь — часть приёмки ticket-ветки, гейт PR — CI).
- `bb plugin build .` и `npm run check:bundle`.
- `~/.codex/shared/bin/harness-check` не нужен: компоненты harness не удалялись и не переименовывались.
- Проверить, что `git status` чист и `docs/orch/ORCH-16/plan.md` не менялся.

## Проверка на самопротиворечия

- «Ключ при старте не меняется» (путь артефактов, worktree) не противоречит «работает по id»: id используется для задачи в трекере, ключ — для имён на диске; смена ключа задачи не двигает ни checkout, ни артефакты. Brief роли показывает *текущий* ключ, но путь артефакта — старый; роль получает его готовой строкой, угадывать не нужно.
- Уникальный индекс только по `status = 'active'`; `blocked` не занимает задачу (как и сегодня в `activeRunForTask`). Это сохраняет «новый run после завершения/блокировки».
- Индекс создаётся до backfill: в этот момент все `task_id` NULL, нарушения нет; конфликт старых дублей разрешается в `UPDATE OR IGNORE`, активация не падает.
- Гонку выигрывает `reserve` в процессе; индекс страхует только межпроцессный случай и пути мимо проверки. Поэтому тест плагина на «проигрыш в БД» не пишется (его нельзя воспроизвести честно), а cleanup-ветка отражена в «не проверяется».
- Пункт A не меняет поведение действующего Manager'а: `getActingManager` ≡ `getManager` для строк с `replaced_by IS NULL`.
- Пункт B правит только тестовую сборку; бизнес-логика Runs-панели не затронута.

## Открытые вопросы пользователю (с рекомендацией)

- **Q1. Старые дубли.** Что делать с двумя active run одной задачи, уже созданными багом? (a) оставить, старшему дать id, младшему `task_id` NULL + событие `task_identity_conflict`, ничего не останавливать — рекомендация; (b) автоматически перевести младший в `blocked` и поднять Needs you; (c) падать при миграции.
- **Q2. Merge PR у исчезнувшей задачи.** (a) run завершается `done`, событие `task_missing`, статус `in_review` ставить не на что — рекомендация; (b) run остаётся active и Needs you просит решение.
- **Q3. `bb orchestrator start` при активном run.** Сейчас создаёт лишний Manager-тред и checkout; защита только на `orch_start_run`. (a) оставить как есть — рекомендация (минимальный scope, тикет про run и worktree); (b) отказывать в CLI с id run'а (меняет контракт CLI, добавляет RPC-проверку).
