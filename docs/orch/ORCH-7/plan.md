---
ticket: ORCH-7
epic: ORCH-1
base: ticket/orch-7
scope:
  - engine/start.ts
  - engine/epic.ts
  - engine/tools.ts
  - engine/brief.ts
  - engine/context.ts
  - engine/index.ts
  - engine/store/migrations.ts
  - engine/store/runs.ts
  - roles/manager.md
  - roles/shipper.md
  - skills/orchestrator/SKILL.md
  - profiles/Profiles.md
  - test/**
seams:
  - "seam 1 — весь плагин через SDK testing host (каркас test/support/engine-harness.ts, настоящий временный git-репо, подменённый gh). Входы: `harness.runCli(['start', ...])` (ключ задачи, ключ эпика, свободный текст, `--chain`), вызовы tools Manager'а (`orch_start_run`, `orch_next_task`, `orch_record_decisions`, `orch_finish`, `orch_transition`, `orch_spawn_role`), `orch_report` и `thread.idle/failed` ролей, `pass(harness)` сервиса PR. Выходы: `threads.spawn` (проект, parent, провайдер/модель/reasoning, prompt, pluginMetadata), `threads.send` Manager'у, `environments.experimental_create` (имя worktree), комментарии и статусы/описание задач трекера (`callRpc('getTaskByKey'|'listComments'|'listAllTasks')`), `callRpc('orchGetRun')` (chain, state, status, события), `resolveAgentConfiguration` (какие plugin tools получает Manager). «Manager» в тестах — это сам тест, вызывающий tools так, как их вызвал бы LLM: поведение LLM (триаж, grill, текст ответов) тестами не проверяется."
  - "seam 2 — загрузчик профилей и поставляемые роли/скилл: test/shipped-profiles.test.ts. Проверяется ТЕКСТ `roles/manager.md` и `skills/orchestrator/SKILL.md` (обязательные правила, имена цепочек из загруженных профилей, имена существующих tools) — это проверка документа, а не поведения LLM. Роль manager грузится без ошибок, `writes: false`."
  - "Не проверяются напрямую: engine/epic.ts, функции разбора argv, таблица orch_managers. Всё через выходы seam 1; исключение — миграция orch_managers в test/store.test.ts. Не проверяется тестами и закрывается только ручным прогоном: что LLM-Manager в самом деле выбрал разумную цепочку, провёл grill через AskUserQuestion и не правит файлы."
acceptance:
  - criterion: "Тест: `/orchestrator <эпик>` стартует run первой незакрытой подзадачи, а после её завершения — следующей."
    proof: "test/epic.test.ts › 'an epic runs its first unclosed sub-task, then the next': эпик OR-1 с подзадачами OR-2 (done), OR-3, OR-4 (порядок `manual`); CLI `start OR-1` → Manager заспавнен с `pluginMetadata.taskKey: OR-1` и prompt 'Mode: epic'; `orch_next_task` → OR-3 (OR-2 закрыта); `orch_start_run` OR-3 → run, environments.experimental_create с name 'orch/OR-3', run.taskKey OR-3; research-цепочка до `orch_finish done` → OR-3 in_review; `orch_next_task` → OR-4; `orch_start_run` OR-4 → второй run со СВОИМ worktree 'orch/OR-4' и новым scout-тредом (id ≠ тредам OR-3); после OR-4 `orch_next_task` → next: null, remaining 0. Парные: 'a sub-task in review or canceled counts as closed'; 'start_run refuses a sub-task that is not the first unclosed' (OR-4 вместо OR-3 → isError, transition-подобное событие не пишется, experimental_create не вызван); 'start_run refuses the epic key itself'; 'start_run refuses while the previous run of this Manager is active'; 'a blocked sub-task stops the epic' (orch_finish blocked по OR-3 → `orch_next_task` снова возвращает OR-3, `orch_start_run` OR-4 отказывает, после чего новый run OR-3 допускается); 'a Manager cannot take another epic's sub-task'; 'a sub-task with an active run of another Manager is reported as active, not started'. Через watcher-цепочку: 'a merged PR hands the epic to the next sub-task' (oneshot до watcher, merge в fake gh, pass → Manager получил сообщение 'PR merged', OR-3 in_review, `orch_next_task` → OR-4); `orch_finish done` до merge по-прежнему отказывает (ORCH-6)."
  - criterion: "Тест: свободный текст создаёт задачу в трекере плагина до старта run."
    proof: "test/start-input.test.ts › 'free text creates a task before the Manager starts': в OR-проекте, связанном с launcher-проектом, `start \"Fix the export hang on large boards\"` → exitCode 0; задача OR-1 существует (title = первая строка, ≤ 80 символов, description = полный текст, статус backlog) к моменту threads.spawn (проверка порядка: в моке threads.spawn читается `getTaskByKey` и ключ из prompt'а уже находится); prompt Manager'а содержит 'Key: OR-1', pluginMetadata.taskKey 'OR-1'; run ещё не создан (orchGetRun/список runs пуст, experimental_create не вызван). Парные: 'a multi-line text keeps its first line as the title and the whole text as the description'; 'a text longer than 80 characters gets a truncated title and the full description'; 'free text in a launcher project with no linked tracker project is refused and creates nothing'; 'free text with several linked tracker projects is refused and creates nothing'; 'a key that does not exist is refused and is not turned into a task' (OR-99); 'an empty argument shows usage'; 'a failed task creation spawns no Manager'."
  - criterion: "Роль `manager` и скилл `/orchestrator` описывают триаж, критерий grill, режим эпика и запрет писать код."
    proof: "test/shipped-profiles.test.ts › 'the manager role documents triage, grill, epic mode and the no-code rule': в roles/manager.md есть имена ВСЕХ цепочек из loadProfiles (research, oneshot, implement, bugfix) с критерием выбора; критерий grill и скилл `matt-grilling`; `AskUserQuestion`; режим эпика (`orch_next_task`, остановка на blocked); запрет «never write code» и «only through orch_* tools»; разрешение push/PR запуском; сообщение 'PR merged' как сигнал done для цепочек с watcher. Каждое `orch_*`, упомянутое в manager.md, существует в наборе tools Manager'а (из resolveAgentConfiguration), и каждый tool Manager'а упомянут в роли. 'the orchestrator skill documents the three input forms, --chain and the Manager duties': те же ключевые слова + `bb orchestrator start`, ключ задачи / ключ эпика / текст, `--chain`; навык не запускает ничего кроме `bb orchestrator start` (строка 'Do nothing else' сохранена). Проверка текста, не поведения LLM."
  - criterion: "Ручной прогон: эпик из двух задач проходит обе задачи по очереди."
    proof: "Manager (оркестрирующий) после согласия пользователя, в одноразовом bb-проекте с локальным bare-origin (см. «Ручной прогон»): эпик из двух read-only research-задач, `/orchestrator <эпик>` без `--chain`: триаж объявлен в треде и в комментарии задачи, два run'а по очереди, оба на chain research, обе задачи in_review, ни одного push/PR, основной checkout чист. Тестом не доказывается."
  - criterion: "Триаж: выбранная цепочка объявляется и записывается (тест seam'а)."
    proof: "test/triage.test.ts › 'start_run records the triage reason on the task and in the journal': `orch_start_run {taskKey, chain: 'implement', reason: 'new multi-module feature'}` → run.chain implement; в комментариях задачи '… triage · implement' и текст reason; событие run_started содержит reason; без `reason` (или пустой/пробельный) → isError, experimental_create не вызван, run не создан. 'start_run refuses an unknown chain and lists the known ones'. Что выбор цепочки разумен — не тест, а ручной прогон."
  - criterion: "`--chain` остаётся ручным override триажа."
    proof: "test/start-input.test.ts › 'without --chain the Manager triages' (prompt: 'Chain: choose by triage', нет 'Chain: research'); '--chain fixes the chain for the Manager' (prompt 'Chain: implement (fixed by the user)', в обоих порядках аргументов: `OR-1 --chain implement` и `--chain implement OR-1`); test/triage.test.ts › 'a fixed chain cannot be changed by the Manager' (`orch_start_run` с другой цепочкой → isError с названием фиксированной, run не создан; с той же — проходит); 'a fixed chain applies to every sub-task of an epic'; 'unknown --chain is refused before any Manager starts' (существующий тест сохранён)."
  - criterion: "Grill: единственная HITL-точка; решения доходят до ролей."
    proof: "test/decisions.test.ts › 'orch_record_decisions appends the grill decisions to the task and comments': описание задачи = исходное + раздел '## Decisions (grill)' с текстом, комментарий задачи; пустой текст → isError; чужой ключ → isError; не-Manager тред → isError. 'a sub-task brief carries its epic and the epic decisions' (brief scout'а подзадачи содержит секцию '## Epic' с ключом, заголовком и описанием эпика вместе с решениями; для задачи без родителя секции нет). Что Manager спрашивает через AskUserQuestion и только по критерию — текст роли (seam 2), поведение — ручной прогон (необязательный grill-шаг)."
  - criterion: "Manager не пишет код: действует только через `orch_*` tools."
    proof: "test/engine.test.ts › 'tool exposure follows the thread role' (обновлён): Manager получает ровно orch_finish, orch_next_task, orch_record_decisions, orch_spawn_role, orch_start_run, orch_transition; роли — только orch_report; тред без роли — []. test/shipped-profiles.test.ts › 'only the worker writes' (ORCH-5, зелёный) + 'the manager role has no artifact, no verdict and writes false'. 'the Manager thread is spawned without elevated settings' (threads.spawn Manager'а без permissionMode/providerOptions/sessionOptions). ВАЖНО: SDK `agents.configure` выбирает только plugin tools и не может убрать встроенные Edit/Bash провайдера, поэтому технически закрыт лишь plugin-слой; запрет на built-in инструменты держится на тексте роли и ручной проверке (основной checkout чист после ручного прогона). См. открытый вопрос Q6."
  - criterion: "Существующее поведение ORCH-3..ORCH-6 не сломано."
    proof: "Весь прежний набор (48 файлов, 556 тестов) зелёный после обновления вызовов `orch_start_run` (новый обязательный `reason`) и тестов, которые зашивали «по умолчанию research» и состав tools Manager'а. test/store.test.ts › 'old orch_managers rows stay readable after the epic migration' (колонки epic = 0, fixed_chain = null). `heavy npm run typecheck`, `bb plugin build .` — 0."
out_of_scope:
  - "Автоматический запуск следующей подзадачи кодом плагина: следующий run стартует Manager через tools; плагин только проверяет порядок (первая незакрытая) и один активный run на Manager."
  - "Параллельное выполнение подзадач эпика и sub-Manager на задачу (спека, Out of Scope)."
  - "Продолжение эпика после смерти Manager-треда с активным run: новый Manager видит подзадачу с `activeRun` и останавливается с сообщением пользователю; усыновление чужого run — не делается."
  - "Смена статуса самого эпика при завершении всех подзадач: эпик не трогаем, приёмка остаётся за пользователем."
  - "Технический запрет built-in инструментов (Edit/Bash) для Manager'а: SDK не даёт такой настройки; детективный контроль чистоты основного checkout не вводим."
  - "Выбор моделей ролей (ORCH-13), UI Profiles/Runs (ORCH-8/9), retro (ORCH-10), три реальных прогона и ready PR (ORCH-11)."
  - "Реальные push, PR и GitHub в этом репо: тесты ходят только в подменённый gh; ручной прогон не создаёт PR."
---

# ORCH-7 — Manager: триаж, grill, режим эпика, свободный текст

Тело: пошаговый TDD-план. Все команды — из корня worktree. Тесты, typecheck и сборка — через `~/.codex/shared/bin/heavy` (npm). Комментариев в коде нет. Задачи run'ов — в трекере плагина (OR); во всех тестах эпика и свободного текста используется префикс `OR`.

## Что есть сейчас (опорные факты)

- `engine/start.ts` (`runStart`): принимает `<KEY>` или `<KEY> --chain <id>`; всё остальное → usage («free text and epics arrive with ORCH-7»). Цепочка по умолчанию `research`. Manager спавнится в linked bb-проекте задачи, `parentThreadId` = launcher, `pluginMetadata {role:'manager', taskKey}`, `store.createManager(thread.id, projectId, task.key)` пишет `orch_managers (thread_id, project_id, task_key)`.
- `engine/tools.ts`: `MANAGER_TOOLS = [orch_start_run, orch_spawn_role, orch_transition, orch_finish]`. `orch_start_run({taskKey, chain})` требует `manager.task_key === taskKey`; создаёт worktree `orch/<KEY>` (`environments.experimental_create`), run хранит chain, snapshot профилей, base_sha.
- `engine/finish.ts` (`completeRun`): run done → задача `in_review`. Блокировка run'а (`engine/block.ts`) статус задачи не меняет — задача остаётся `backlog`. Это не меняем.
- ORCH-6: в цепочках с watcher `orch_finish done` до merge отказывает, run завершает плагин при merge и шлёт Manager'у `[orchestrator] <KEY> · PR merged: <url>; the run is done` (`engine/watch.ts`); закрытый без merge PR и `stuck` — blocked + карточка Needs you + сообщение Manager'у `run blocked: …`.
- Трекер (`tracker/`): у задачи не больше одного уровня подзадач (`validateTaskParent`); `listAllTasks({projectId, parentTaskId, sort:'manual'})` отдаёт подзадачи по порядку; статусы `backlog | todo | in_progress | in_review | done | canceled`; `TrackerTask` в `engine/context.ts` пока без `parentTaskId`.
- `roles/manager.md` описывает ровно один run для одной задачи; у `skills/orchestrator/SKILL.md` одна строка. `test/no-graph-studio.test.ts` сканирует `skills/**` и `*.ts` на слова graph studio/handoff — в скилле и коде их не писать (роли `roles/*.md` не сканируются, но слово тоже не использовать).
- Имя grill-скилла: в BB доступен `matt-grilling` (в тикете `/matt-grill-me` — сверено, такого скилла нет; в тексте роли писать `matt-grilling`, в скобках отметить алиас тикета).

## Решения плана (принимаются по умолчанию, спорное вынесено в «Открытые вопросы»)

1. **Вход.** `bb orchestrator start [--chain <id>] <KEY | эпик KEY | free text…>`. `--chain` извлекается в любой позиции; остальные аргументы склеиваются пробелом. Ровно один токен вида `^[A-Z][A-Z0-9]*-\d+$` — ключ; иначе непустая строка — свободный текст. Ключ, которого нет в трекере, — отказ (в задачу не превращается).
2. **Эпик = задача, у которой есть подзадачи** (`listAllTasks` с `parentTaskId`). Метка `epic` не используется. Режим фиксируется при запуске в `orch_managers.epic` (0/1). Задача с меткой epic и без подзадач запускается как обычная.
3. **Свободный текст → задача создаётся в CLI до спавна Manager'а**, в трекерном проекте, связанном с bb-проектом запускающего треда (`ctx.projectId`). Title — первая непустая строка (схлопнуть пробелы, ≤ 80 символов), description — весь текст, если он длиннее title, иначе пустая; статус `backlog`. Нет связанного проекта или их несколько — отказ с подсказкой (создать задачу вручную: `bb orchestrator task create`, запустить по ключу). Manager спавнится в linked bb-проекте созданной задачи (как для ключа).
4. **Триаж — решение LLM по тексту роли; плагин фиксирует.** `orch_start_run` получает обязательный `reason` (не пустой после trim) — одна фраза «почему эта цепочка». Плагин пишет событие `run_started {chain, reason}` и комментарий к задаче `**manager · triage · <chain>**\n\n<reason>`; Manager обязан также объявить цепочку в треде (текст роли). Неудача комментария не блокирует run (событие `comment_failed`, как в `orch_report`).
5. **`--chain` — ручной override.** Без флага — триаж (меняет прежний дефолт `research`). С флагом Manager получает `Chain: <id> (fixed by the user)`, колонка `orch_managers.fixed_chain` запоминает значение, `orch_start_run` отказывает на другую цепочку. В эпике флаг действует на все подзадачи.
6. **Grill.** Манагер сам, в своём треде, запускает скилл `matt-grilling`, вопросы пользователю — только через `AskUserQuestion` (2–4 варианта, рекомендация первой). Критерий (текст роли): grill нужен, когда задача идёт цепочкой implement/bugfix и описание оставляет открытым вопрос дизайна/объёма, ответ на который меняет план (несколько подходящих решений, затрагивает публичный интерфейс или несколько модулей, нет проверяемых критериев приёмки). Не нужен: research, oneshot, bugfix с воспроизведением, задача с чёткими критериями. Grill — единственная плановая точка остановки; после неё run идёт до merge-ready PR без вопросов; всё непредвиденное — `orch_finish blocked` с причиной (карточка Needs you). Решения grill Manager записывает tool'ом `orch_record_decisions`.
7. **Эпик.** Один Manager на весь эпик, строго последовательно. `orch_next_task({epicKey})` возвращает первую незакрытую подзадачу (закрыта = `done`, `in_review`, `canceled`; порядок `manual`) с флагом `activeRunId`, число оставшихся и `next: null`, когда все закрыты. `orch_start_run` в режиме эпика допускает ТОЛЬКО эту подзадачу и только если у этого Manager'а нет активного run: порядок гарантирует код, не текст. На каждую подзадачу — свой run, свой worktree `orch/<KEY>` (своя ветка и свой PR при цепочке с shipper) и свежие саб-треды (так работает `orch_spawn_role`). Завершением подзадачи считаются: research — `orch_finish done`; цепочки с watcher — сообщение плагина `PR merged … the run is done`. Подзадача blocked — эпик останавливается: Manager сообщает пользователю один раз и завершает работу; перезапуск `/orchestrator <эпик>` снова даст ту же (blocked) подзадачу первой — новым run'ом. Подзадача не пропускается (следующие могут от неё зависеть).
8. **Запрет писать код.** Что обеспечивает код: Manager получает только 6 plugin tools (`orch_*`), `writes: false`, спавн без повышенных прав, перемещения только через guard ORCH-4. Что — текст роли: не править файлы, не запускать работу роли самому, не вызывать `bb thread spawn`. Честный предел: SDK не позволяет убрать built-in Edit/Bash у провайдера — см. Q6.
9. **Push/PR разрешены запуском `/orchestrator`** — текст manager.md и SKILL.md; строка в `roles/shipper.md`: пользователь, запустив `/orchestrator`, разрешил push ветки worktree и открытие PR; не спрашивать (расширение E4).
10. **Контекст эпика для ролей.** Brief роли подзадачи содержит секцию `## Epic` (ключ, заголовок, описание эпика, где лежат решения grill) — расширение E2.

## Шаги

Перед стартом: `git status` чист, ветка `ticket/orch-7`. Все тесты пишутся ДО кода шага и видны красными.

### Шаг 1. Каркас тестов (без изменения поведения)

Файлы: `test/support/engine-harness.ts`.

- `stubSdk`: `environments.experimental_create` возвращает окружение с `id: env-<name>` по полю `name` вызова (оба worktree разных эпичных подзадач различимы), `environments.get` отдаёт окружение по `environmentId`; `branchName: bb/orch-<key lower>`; `path` общий `envDir` (один репо, этого достаточно).
- Хелперы: `seedEpic(harness, { children, closed? })` — создаёт проект OR (link на `LINKED_PROJECT`), эпик OR-1 и подзадачи OR-2… через CLI `task create --parent OR-1` (опция `--parent` есть, `tracker/cli/index.ts`), закрытые — `task update --status …` / `updateTask` RPC; `manager(harness, key)` — `MANAGER_CTX`; `finishResearch(harness, runId, key)` — spawn scout → report (`writeArtifact('scout', undefined, key)`) → `orch_finish done`.
- `startRun` и все прямые вызовы `orch_start_run` в тестах получают `reason: 'test'`: ничего не меняется, пока `reason` не обязателен. Отдельным RED-шагом он станет обязательным (шаг 2).
- Проверка: `~/.codex/shared/bin/heavy npm test -- test/engine.test.ts test/chains.test.ts` зелёные (каркас ничего не ломает).

### Шаг 2. Триаж: `reason`, комментарий, фиксированная цепочка

RED — новый `test/triage.test.ts`:

- `'start_run records the triage reason on the task and in the journal'`, `'start_run needs a reason'` (отсутствует/пусто/пробелы → isError, run не создан, `experimental_create` не вызван), `'start_run refuses an unknown chain and lists the known ones'`, `'a failed triage comment does not stop the run'` (createComment падает → run создан, `comment_failed`).
- `'a fixed chain cannot be changed by the Manager'`, `'a fixed chain applies to every sub-task of an epic'` (второй — в шаге 4, когда есть режим эпика; тест пишется там же).

GREEN:

- `engine/store/migrations.ts`: `ALTER TABLE orch_managers ADD COLUMN epic INTEGER NOT NULL DEFAULT 0`, `ALTER TABLE orch_managers ADD COLUMN fixed_chain TEXT` (новыми элементами в конец `ENGINE_MIGRATIONS`).
- `engine/store/runs.ts`: `ManagerRow` + `epic`, `fixed_chain`; `createManager(threadId, projectId, taskKey, { epic, fixedChain })`.
- `engine/tools.ts` `orch_start_run`: параметр `reason: z.string().trim().min(1)`; отказ при `manager.fixed_chain` и другой цепочке; событие `run_started {chain, profileVersion, reason}`; комментарий задачи через `tracker.call('createComment', { taskId, body, notify:false })` (как в `orch_report`).
- Проверка: `heavy npm test -- test/triage.test.ts test/engine.test.ts`; в `engine.test.ts` обновить `'tool exposure…'` позже (шаг 4), `'start_run…'` вызовы получили `reason` в шаге 1.

### Шаг 3. Вход CLI: ключ, `--chain`, свободный текст

RED — новый `test/start-input.test.ts` (список в acceptance): параметризованный разбор `OR-1`, `OR-1 --chain implement`, `--chain implement OR-1`, `--chain`, `--chain nope OR-1`, пусто, свободный текст в одну и в несколько строк, 80+ символов, нет связанного проекта, несколько связанных проектов, `OR-99`, падение `createTask`. Обновить в `test/engine.test.ts` `'start refuses an unknown task and a non-key argument'` (свободный текст больше не отказ: теперь отказывает «нет связанного проекта», пока он не настроен) и `'start defaults to the research chain…'` → `'start without --chain leaves the chain to triage'` (prompt `Chain: choose by triage`; unknown `--chain` по-прежнему refuse, список цепочек в stderr).

GREEN — `engine/start.ts`:

- `parseStartArgs(argv): { chainId: string | null, target: string }` (чистая функция внутри файла, не экспортируется); `START_COMMAND.usage = 'bb orchestrator start [--chain <id>] <TASK-KEY | EPIC-KEY | text>'`.
- Свободный текст: `resolveFreeTextProject(context, ctx.projectId)` через `listProjects` (`linkedBbProjectId === ctx.projectId`); `createTask` RPC (`description`, `status:'backlog'`); дальше общий путь с ключом.
- Эпик: `tracker.call('listAllTasks', { projectId, parentTaskId: task.id, activeOnly:false, sort:'manual' })` непусто → `epic = true`.
- Prompt Manager'а: `Mode: task|epic`; `Chain: choose by triage` или `Chain: <id> (fixed by the user)`; строка Tools со всеми шестью tools; `store.createManager(..., { epic, fixedChain })`.
- Проверка: `heavy npm test -- test/start-input.test.ts test/engine.test.ts`.

### Шаг 4. Режим эпика

RED — новый `test/epic.test.ts` (полный список в acceptance). Обновить `test/engine.test.ts › 'tool exposure follows the thread role'` на шесть tools.

GREEN:

- `engine/epic.ts` (новый): `registerEpicTools(context)` регистрирует `orch_next_task`; экспортирует `firstUnclosed(context, epicTask)` для `orch_start_run`.
  - `orch_next_task({epicKey})`: тред — Manager эпика (`manager.epic === 1 && manager.task_key === epicKey`), иначе isError; ответ `{ epicKey, next: { key, title, status, activeRunId } | null, remaining, closed: [keys] }`.
  - Закрытые: `done`, `in_review`, `canceled`. `activeRunId` — `store.activeRunForTask(key)?.id ?? null`.
- `engine/tools.ts` `orch_start_run`: если `manager.epic`: `taskKey` должен быть первой незакрытой подзадачей этого эпика (иначе isError с ключом ожидаемой подзадачи, событий и worktree нет); ключ самого эпика отказывает; активный run этого Manager'а (`store.activeRunForManager(threadId)` — новый запрос в `engine/store/runs.ts`) отказывает; подзадача с чужим активным run отказывает штатной проверкой `activeRunForTask`.
- `MANAGER_TOOLS` дополняется `orch_next_task`, `orch_record_decisions` (второй — шаг 5); `engine/index.ts` вызывает `registerEpicTools(context)`.
- `engine/context.ts`: `TrackerTask.parentTaskId: string | null`.
- Проверка: `heavy npm test -- test/epic.test.ts test/engine.test.ts test/chains.test.ts test/watch-flow.test.ts`.

### Шаг 5. Grill: запись решений и контекст эпика

RED — новый `test/decisions.test.ts` (см. acceptance), в том числе brief подзадачи с секцией `## Epic`.

GREEN:

- `engine/tools.ts` (или `engine/epic.ts`): `orch_record_decisions({ taskKey, decisions })` — только Manager, `taskKey` = его задача/эпик или подзадача его эпика; `updateTask { taskId, description: <old>\n\n## Decisions (grill)\n<decisions> }` + `createComment`; пустой `decisions` → isError.
- `engine/brief.ts`: `BriefInput.epic?: { key, title, description } | null`; секция `## Epic` перед `## Worktree`; `orch_spawn_role` грузит родителя (`getTask` по `parentTaskId`) и передаёт `epic`.
- Проверка: `heavy npm test -- test/decisions.test.ts test/engine.test.ts`.

### Шаг 6. Тексты: роль, скилл, shipper, Profiles.md

RED — `test/shipped-profiles.test.ts` (acceptance: тексты, согласованность имён tools с `resolveAgentConfiguration`, имена цепочек с `loadProfiles`) и `test/store.test.ts › 'old orch_managers rows stay readable after the epic migration'` (если не писался в шаге 2).

GREEN:

- `roles/manager.md` (переписывается по тикету; frontmatter не меняется — модель остаётся временной до ORCH-13): разделы Роль и запреты · Вход (Mode task/epic, Chain fixed/triage) · Триаж (таблица критериев: research — вопрос/исследование без правок кода; bugfix — дефект со шагами воспроизведения; oneshot — малое очевидное изменение, ≤3 файлов, нет дизайн-выбора, есть проверяемый критерий; implement — новая функциональность, несколько модулей/публичный интерфейс; при сомнении между oneshot и implement — implement) · объявить цепочку в треде одной строкой и в `orch_start_run.reason` · Grill (критерий, `matt-grilling`, `AskUserQuestion` 2–4 варианта, единственная плановая остановка, `orch_record_decisions`; после grill вопросов нет) · Режим задачи (текущие шаги 1–6) · Режим эпика (`orch_next_task` → `orch_start_run` → … → ждать завершения → снова `orch_next_task`; blocked — остановиться, один итоговый отчёт; не пропускать; `activeRunId` — сообщить и остановиться) · Завершение (research: `orch_finish done`; с watcher: ждать `PR merged`, `orch_finish done` до merge отказывает) · Разрешения (запуск `/orchestrator` разрешает push и PR; не просить повторно) · Запреты (никогда не писать код, не править файлы worktree и основного checkout, не выполнять работу роли, только `orch_*`).
- `skills/orchestrator/SKILL.md`: описание обновляется; тело — «Run `bb orchestrator start` with the user's argument as ONE quoted shell argument (escape double quotes); flag `--chain <id>` before the argument if the user gave it. Do nothing else.» плюс справка о трёх формах и о том, что дальше делает Manager (триаж, grill, эпик, запрет писать код — по 1–2 строки). Не использовать слова из `removedIntegrations`.
- `roles/shipper.md`: одна строка про разрешение push/PR запуском `/orchestrator` (E4).
- `profiles/Profiles.md`: раздел `## Manager` — вход, триаж, режим эпика, закрытость подзадачи, правила order guard, оговорка про `--chain`. Frontmatter цепочек не трогаем.
- Проверка: `heavy npm test -- test/shipped-profiles.test.ts test/profiles.test.ts test/no-graph-studio.test.ts test/store.test.ts`.

### Шаг 7. Полная проверка и самопроверка плана

- `~/.codex/shared/bin/heavy npm test` (ожидание: 48+ файлов, 556+ тестов зелёные), `heavy npm run typecheck`, `bb plugin build .` — все 0.
- Прогнать `test/shipped-profiles.test.ts` на опечатки в именах tools (тест сам ловит расхождение).
- Приёмочная сверка: каждый пункт acceptance → тест из frontmatter; обновить этот план, если имена тестов поменялись.

## Ручной прогон (после зелёного шага 7, выполняет оркестрирующий Manager, только после согласия пользователя)

Цель: эпик из двух безвредных задач проходит обе по очереди, без реального push/PR. Shipper пушит по-настоящему, поэтому:

1. Окружение. Одноразовый bb-проект на временном git-репо с локальным bare-origin (`git init --bare /tmp/orch7-origin.git`, репо с одним коммитом и `origin` → bare). Трекерный проект `ORT` связан с ним (`bb orchestrator task project create --name … --prefix ORT --link-bb-project <id>`). Реального GitHub-remote у проекта нет, `gh pr create` в нём невозможен — даже при неверном триаже наружу ничего не уходит.
2. Эпик. `bb orchestrator task create --project ORT --title "ORCH-7 manual: epic"`, затем две подзадачи `--parent ORT-1`: «Какие роли описаны в roles/ и что делает каждая (ответь по файлам, ничего не меняя)» и «Какие цепочки объявлены в profiles/Profiles.md (ответь по файлу, ничего не меняя)». Оба — чистый research.
3. Запуск A (триаж): `/orchestrator ORT-1` без `--chain` из треда в этом проекте. Ожидаемое: Manager в треде и в комментарии подзадачи объявляет `research` для обеих; run ORT-2 → scout → `research.md` → `orch_finish done`, задача in_review; `orch_next_task` → ORT-3, второй run с новым worktree `orch/ORT-3`, свежим scout-тредом; обе задачи in_review; `orch_next_task` → `next: null`, Manager отчитывается один раз. Проверки: `orchGetRun` обоих run'ов (chain research, status done, без шагов shipper/watcher), `git -C /tmp/orch7-origin.git branch` пуст, основной checkout проекта `git status` чист, ни одного PR.
4. Запуск B (override): `/orchestrator --chain research ORT-1` на новом эпике — Manager не меняет цепочку, `orch_start_run` другой цепочки отказывает.
5. Запуск C (свободный текст, опционально): `/orchestrator "Какие цепочки есть в Profiles.md?"` → задача создана до run'а, Manager заспавнен, триаж research.
6. Grill (опционально, только если пользователь на связи): `/orchestrator "Переделай модель ролей на плагины"` в том же проекте → Manager открывает `AskUserQuestion` с 2–4 вариантами; ответить «остановить», run не стартует или завершается blocked. Проверяется, что вопрос — карточка, а не текст, и что других остановок нет.
7. Уборка по правилу пользователя: удалить созданные одноразовые bb-проекты и каталоги, закрыть/удалить тестовые задачи ORT.

Что осталось только ручным: разумность выбора цепочки, фактический вызов `AskUserQuestion`, отсутствие правок файлов Manager'ом, свежесть worktree для следующей подзадачи (что ветка следующей подзадачи строится от актуальной `main`, плагин за это не отвечает: `experimental_create` создаёт worktree от default-ветки bb).

## Риски и проверки на самопротиворечия

- **Порядок против ORCH-6.** Подзадача цепочки с watcher закрывается плагином (merge) — это единственный путь в `done`; `orch_next_task` читает статус задачи (`in_review` после `completeRun`), поэтому следующая подзадача недоступна, пока merge не записан. Ничего в плане не просит `orch_finish done` до merge.
- **Blocked не меняет статус задачи.** Подзадача остаётся `backlog`, поэтому `orch_next_task` возвращает её же — это сознательное поведение (эпик останавливается), а не баг. Резюме: ручной повтор `/orchestrator <эпик>`.
- **`orch_managers.task_key` для эпика — ключ эпика.** Старые строки читаются (`epic = 0`, `fixed_chain = null`); проверка `manager.task_key === taskKey` для одиночных задач не меняется.
- **Обязательный `reason`.** Ломает вызовы `orch_start_run` во всех существующих тестах; шаг 1 вводит `reason` в хелперы и вызовы до того, как он станет обязательным, чтобы красными остались только новые тесты.
- **Дефолт цепочки.** Меняется с `research` на триаж (Q1). Если Q1 не принят — шаг 3 возвращает дефолт `research`, а триаж включается только флагом `--chain triage`; в плане это единственное место, которое зависит от ответа.
- **Свободный текст.** CLI создаёт задачу в проекте, связанном с bb-проектом запуска, а Manager спавнится в linked bb-проекте задачи; в бою это один проект, в тестах они различаются — тесты свободного текста связывают OR-проект с `LAUNCHER_PROJECT`.
- **Скилл и слово `handoff`.** `test/no-graph-studio.test.ts` запрещает его в `skills/**` и `*.ts`; в тексте скилла использовать «hand over» или не использовать.

## Открытые вопросы и отклонения (нужно согласие до реализации)

Отклонения от тикета/спеки и расширения, которые план закладывает ТОЛЬКО как рекомендованные значения по умолчанию:

- **Q1 — триаж заменяет дефолт `research`; `--chain` остаётся ручным override** (в эпике — для всех подзадач). Альтернативы: убрать флаг; оставить `research` по умолчанию и включать триаж только явно. Меняет поведение, принятое в ORCH-4 (`--chain` до ORCH-7).
- **Q2 — blocked подзадача останавливает эпик** (без пропуска; повторный запуск начинает с неё). Альтернатива: пропустить и идти дальше (но тогда `orch_start_run` не может гарантировать порядок).
- **Q3 — свободный текст создаётся в трекерном проекте, связанном с bb-проектом запуска; нет проекта или их несколько — отказ с подсказкой.** Альтернативы: обязательный флаг `--project <PREFIX>`; проект по умолчанию в настройках плагина.
- **Q4 — grill в эпике.** Рекомендация: один раз в начале эпика, если описание/подзадачи оставляют открытые вопросы дизайна; подзадачи сами не останавливаются (непредвиденное → blocked). Альтернатива: grill на каждую большую подзадачу (больше остановок, нарушает «единственная HITL-точка» буквально для эпика).
- **Q5 — «закрытая» подзадача = `done`, `in_review`, `canceled`** (run done переводит задачу в `in_review`; без этого следующая подзадача никогда бы не стартовала).
- **Q6 — запрет писать код обеспечен частично.** SDK `agents.configure` выбирает только plugin tools и не может отключить built-in Edit/Bash провайдера; запрет — текст роли + выдача plugin tools + `writes: false` + ручная проверка чистоты checkout. Принять как есть или потребовать детективный контроль (событие `manager_wrote_code`, ложные срабатывания на правки пользователя).

Расширения вне прямой формулировки тикета (каждое откатывается без влияния на остальные):

- **E1 — новый tool `orch_record_decisions`** (запись решений grill в описание и комментарий задачи/эпика, иначе решения не дойдут до ролей: brief строится из описания задачи).
- **E2 — секция `## Epic` в brief роли подзадачи** (ключ, заголовок, описание эпика с решениями).
- **E3 — новый tool `orch_next_task` и guard порядка эпика в `orch_start_run`** (иначе «первая незакрытая» — текст, а не гарантия), плюс обязательный `reason` у `orch_start_run` (иначе «цепочка объявляется» — не проверяемая вещь).
- **E4 — строка про разрешение push/PR в `roles/shipper.md`** (ORCH-6 не принял правку `manager.md`, но ORCH-7 переписывает его по тикету; shipper.md — отдельная правка и принимается отдельно). Без E4 разрешение живёт только в тексте Manager'а, который shipper не видит.
- **Ручной прогон в одноразовом проекте с локальным bare-origin** — отступление от «эпик из двух задач в OR» ради гарантии отсутствия push/PR; OR остаётся рабочим трекером, ORT удаляется после прогона.
