---
ticket: ORCH-17
epic: ORCH-1
base: ticket/orch-17
scope:
  - engine/task-text.ts
  - engine/manager-spawn.ts
  - engine/start.ts
  - engine/epic.ts
  - engine/tools.ts
  - roles/manager.md
  - profiles/Profiles.md
  - test/requirements.test.ts
  - test/fixtures/grill-control/**
  - test/support/engine-harness.ts
  - test/engine.test.ts
  - test/epic.test.ts
  - test/plugin-activation.test.ts
  - test/shipped-profiles.test.ts
  - test/manager-checkout.test.ts
  - test/manager-recovery.test.ts
seams:
  - "seam 1 — весь плагин через SDK testing host (test/support/engine-harness.ts). Входы: `h.runCli(['start', ...], LAUNCHER)` (ключ задачи, ключ эпика, многострочный свободный текст), `tool(h, 'orch_next_task' | 'orch_get_task' | 'orch_record_decisions' | 'orch_start_run', ...)`, RPC `updateTask` / `createTask` (правка описания между вызовами), `toolNames(h, {role: 'manager'})`. Выходы: `prompt` вызова `h.inspection.sdk.callsTo('threads.spawn')` с `pluginMetadata.role === 'manager'` (то, что Manager видит до первого вопроса и до `orch_start_run`), текст результата tool'ов, описание задачи через `taskByKey`. Таблицы напрямую не читаются."
  - "seam 2 — shipped-профили (test/shipped-profiles.test.ts): `roles/manager.md` и `profiles/Profiles.md` называют `## Requirements`, `orch_get_task` и правило «не спрашивать решённое»; список tool'ов Manager'а совпадает с зарегистрированными. Это проверка того, что правило и данные доехали до Manager'а, а не того, как LLM им следует."
  - "Не проверяется тестами: решение LLM-Manager'а не задавать вопрос (AC3, поведенческая половина). Testing host не запускает модель. Закрывается живым прогоном контрольного примера (раздел «Живая проверка»)."
acceptance:
  - criterion: "AC1. На testing host у двух задач с одинаковым заголовком и разными описаниями Manager до orch_start_run видит описание своей задачи."
    proof: "test/requirements.test.ts › 'two tasks with the same title give each Manager its own description': OR-1 и OR-2 с одним `title`, описания `description A` / `description B`; `start OR-1` и `start OR-2` → первый prompt Manager'а содержит `## Requirements`, `Key: OR-1` и A, не содержит B; второй наоборот. Раздел `## Requirements` стоит после `## Tools`. Парный: 'a task without a description says so' (`(no description)`)."
  - criterion: "AC1 (продолжение). Запуск из многострочного текста."
    proof: "test/requirements.test.ts › 'multi-line free text reaches the Manager whole': `start` с текстом из нескольких строк и пустых строк (список шагов, `Expected:`), у launcher-проекта есть связанный tracker-проект → создана OR-1, её описание равно тексту дословно (`taskByKey`), prompt Manager'а содержит каждую строку по порядку и `Key: OR-1`, title — первая непустая строка. Парный: однострочный текст ≤ 80 символов даёт `(no description)` и title = текст."
  - criterion: "AC2. В эпике Manager до триажа видит исходные требования текущей подзадачи и сохранённые ранее решения."
    proof: "test/requirements.test.ts › 'the next sub-task comes with its requirements and recorded decisions': у подзадачи описание с критериями; `orch_record_decisions` пишет решение; `orch_next_task` → `next.description` содержит исходный текст и `## Decisions (grill)` с решением (flip observation-теста 'next subtask omits a decision …', который фиксировал баг). 'the epic Manager prompt carries the epic requirements'. Данные берутся из `listAllTasks` в момент вызова, не из кэша."
  - criterion: "AC2 (продолжение). При повторном запуске доступны актуальные данные трекера."
    proof: "test/requirements.test.ts › 'a relaunch after an edit shows the edited description': launch → `updateTask` новый текст → второй `start` → второй prompt содержит новый текст и не содержит старого (первый prompt сохраняет старый: снимок на момент запуска). 'orch_next_task and orch_get_task read the tracker at call time': правка описания между двумя вызовами → второй вызов возвращает новый текст, старого нет."
  - criterion: "AC2 (продолжение). Для длинных текстов допускается доступное Manager чтение по ключу."
    proof: "test/requirements.test.ts › 'a long description is clipped in the prompt and read whole by key': описание 20 000 символов с уникальными метками в начале, середине и конце; prompt содержит начало и конец (`## Decisions (grill)` дописывается в конец), не содержит середины, содержит `characters omitted` и `orch_get_task`, длина раздела ≤ лимит + маркер; `orch_get_task` возвращает всю середину. Граница: ровно `TASK_TEXT_LIMIT` символов не обрезается, `+1` обрезается. 'orch_next_task clips a long sub-task description and sets truncated'."
  - criterion: "AC2 (права). Чтение по ключу доступно только Manager'у и только своим задачам."
    proof: "test/requirements.test.ts › 'orch_get_task is limited to the Manager's own tasks': Manager одиночной задачи читает свою и получает отказ на чужую (`is neither the task of this Manager nor a sub-task of its epic`); Manager эпика читает эпик и его подзадачи, отказ на задачу вне эпика; role-тред и посторонний тред → `this thread is not the Manager`; неизвестный ключ → ошибка. test/manager-checkout.test.ts: `everyTool` включает `orch_get_task`, грязный checkout блокирует и его. test/manager-recovery.test.ts: заменённый Manager получает отказ и от `orch_get_task`."
  - criterion: "AC3. На контрольном примере вопрос, полностью разрешённый в описании или предыдущем grill, повторно не задаётся; если осталось решение, меняющее результат, правило grill сохраняется."
    proof: "Детерминированно (testing host): test/requirements.test.ts › 'the control example reaches the Manager with the settled and the open question': две задачи из test/fixtures/grill-control (A — единственный вопрос решён в описании и в `## Decisions (grill)`; B — один вопрос открыт) → prompt A содержит решение, prompt B — нет; test/shipped-profiles.test.ts › 'the manager role tells to read the requirements before asking': тело роли содержит `## Requirements`, `orch_get_task`, `## Decisions (grill)` и якорные фразы правила (`already settled`, `do not ask`, `still open`, `unchanged`). Поведение LLM — только живым прогоном (раздел «Живая проверка»): A → ни одного AskUserQuestion до orch_start_run; B → ровно один вопрос про открытую развилку, прежнее правило grill."
out_of_scope:
  - "Требования родительского эпика в prompt Manager'а одиночной задачи, которая сама подзадача эпика: ticket говорит о задаче и подзадаче эпика; роли получают `## Epic` в brief как раньше."
  - "Выделение решений grill в отдельное поле: решения лежат в описании под `## Decisions (grill)` (ORCH-7), разбор заголовка хрупок, Manager читает текст целиком."
  - "Recovery-Manager (`engine/manager-recovery.ts`): run уже начат, роли читают свой brief; заменяющий Manager `Requirements` в prompt не получает, при нужде читает `orch_get_task`."
  - "Изменение brief ролей (`engine/brief.ts`), схемы профилей, переходов, `orch_record_decisions` (кроме вынесения общей проверки ключа), tracker fork."
  - "Автоматическое определение «решение уже принято» плагином (флаг, парсинг описания): решает Manager по тексту."
  - "Тесты ORCH-14/16/18 из autonomy-observations.test.ts (потеря Manager'а до первой роли, passing checks без merge-handoff): не относятся к ORCH-17."
  - "Выбор моделей ролей (ORCH-13): Manager остаётся claude-code / claude-opus-5-5 / medium по текущему `roles/manager.md`."
---

# ORCH-17 — Manager видит требования задачи до триажа и grill

Ветка `ticket/orch-17` от `epic/orch-1`. Код здесь не пишется: это план для worker'а. Git только локально (push, PR, GitHub запрещены). Все команды из корня worktree; `node_modules` нет → сначала `~/.codex/shared/bin/heavy npm ci`.

## Что есть сейчас (проверено по коду)

- `engine/manager-spawn.ts › spawnManager` собирает prompt из тела роли, `Key`, `Title`, `Mode`, `Chain` и списка tool'ов. Описания нет. `SpawnManagerInput.task` = `{key, title}`.
- `engine/start.ts › runStart` уже читает задачу из трекера (`findTask` по ключу или `createFromText`) на каждом запуске, но в `spawnManager` передаёт её как есть; `TrackerTask.description` в prompt не попадает. Свободный текст: `createFromText` кладёт в `description` весь текст (кроме однострочного ≤ 80 символов: тогда `description` пуст, title = текст).
- `engine/epic.ts › orch_next_task` возвращает `{key, title, status, activeRunId}`; `epicChildren` читает `listAllTasks` на каждом вызове (описание в ответе есть: `apiTasks` разворачивает всю строку задачи), кэша нет.
- Критериев отдельным полем в трекере нет: критерии и решения grill живут в `description`. `orch_record_decisions` дописывает `## Decisions (grill)` В КОНЕЦ описания (повторный вызов — ещё один такой заголовок).
- Права Manager'а: `enforceManagerCheckout` → `store.getActingManager(threadId)` (заменённый Manager не «действующий») → для эпика `epicChildren`. Единая проверка «своя задача или подзадача эпика» сейчас встроена в `orch_record_decisions`.
- `MANAGER_TOOLS` объявлен дважды: `engine/manager-spawn.ts` (в prompt) и `engine/tools.ts` (`resolveAgentConfiguration`). Тест `shipped-profiles` требует, чтобы каждый tool Manager'а назывался в `roles/manager.md` и наоборот; тело роли не должно содержать слова handoff / Graph Studio.
- Observation-тесты ORCH-17 (autonomy-observations.test.ts): 'standalone Manager initial input omits the task description' и 'next subtask omits a decision retained in the child's tracker description'. Оба фиксируют баг и в репозитории не лежат; в RED их утверждения переворачиваются.

## Решения плана

1. **Требования в prompt — раздел `## Requirements` в самом конце prompt'а**, после `## Tools`. Содержимое пользовательское и может нести свои `## …` заголовки; конец prompt'а исключает подмену наших разделов. Состав: описание из трекера на момент запуска; пустое → строка `(no description)`. Заголовки `Key` / `Title` / `Mode` / `Chain` остаются как есть (на них опираются тесты).
2. **Лимит встраивания — `TASK_TEXT_LIMIT = 8000` символов** (константа движка, `engine/task-text.ts`). Выше лимита текст режется «из середины»: первая половина лимита + маркер `[N characters omitted; read the full text with orch_get_task]` + последняя половина. Хвост нужен, потому что решения grill дописываются в конец. Резать по границе суррогатной пары нельзя (сдвиг на один символ). Тот же лимит и тот же клиппер у `next.description` в `orch_next_task`.
3. **`orch_next_task`**: `next` получает `description` (клип по тому же правилу, `""` для пустого) и `truncated: boolean`. Остальные поля и `null`-ветка не меняются. Источник — `epicChildren` (свежий `listAllTasks` на каждый вызов).
4. **Новый tool `orch_get_task({ taskKey })`**, только Manager. Контракт: `enforceManagerCheckout` → `getActingManager` (`this thread is not the Manager`) → ключ: либо `manager.task_key`, либо подзадача эпика этого Manager'а (текст отказа как у `orch_record_decisions`: `<key> is neither the task of this Manager nor a sub-task of its epic`) → `findTask` → ответ `{key, title, status, description}` с ПОЛНЫМ описанием, без клипа. Свой лимит ответа не вводим: описание уже лежит в трекере целиком, Manager запросил его явно. Проверка ключа выносится из `orch_record_decisions` в общую функцию `engine/epic.ts › manageableTaskError(context, manager, taskKey)`; поведение `orch_record_decisions` не меняется (его тесты остаются зелёными).
5. **Один список `MANAGER_TOOLS`**: `engine/tools.ts` импортирует его из `engine/manager-spawn.ts` вместо второй копии; в список добавляется `orch_get_task` (иначе два списка разойдутся).
6. **Правило grill — только в `roles/manager.md`**, плагин ничего не решает за Manager'а. Тексты (формулировки-якоря фиксируются тестом):
   - Input: «Your prompt ends with `## Requirements`: the description of the task as stored in the tracker, including decisions of an earlier grill under `## Decisions (grill)`. If it says `characters omitted`, read the whole text with `orch_get_task` before triage. In `Mode: epic` it is the epic's text; the requirements of a sub-task come with it from `orch_next_task` (`description`, `truncated`).»
   - Triage: решать по описанию из `## Requirements` / `description`, не по заголовку.
   - Grill: «Before asking anything, read the requirements and `## Decisions (grill)`. A question the text already settles is already settled: do not ask it and do not ask the user to confirm it; take the answer as given. Ask only a decision that is still open and changes the plan, exactly as before (`matt-grilling`, `AskUserQuestion`, 2 to 4 options, recommendation first). If nothing is still open the task is not large: start without a grill. Pass `orch_record_decisions` only the new answers.»
   Слова handoff / Graph Studio в тексте не используются.
7. **Recovery-Manager без `Requirements`** (`recoverManager` не передаёт описание; поле в `SpawnManagerInput` необязательное). Эпик-режим не затронут: `orch_next_task` и `orch_get_task` у него есть.
8. **Актуальность** = чтение из трекера в момент выдачи: prompt собирается в `runStart` при каждом запуске, `orch_next_task` / `orch_get_task` читают на каждый вызов; кэшей и сохранённых снимков описания не добавляется. Работающий Manager после правки видит новый текст через `orch_get_task`; prompt остаётся снимком запуска (это ожидаемо, так и тестируется).

## Контрольный пример (fixtures)

`test/fixtures/grill-control/` — два markdown-описания одной и той же задачи («Add CSV export to the board», кандидат на `implement`):

- `settled.md`: все развилки закрыты в тексте (формат CSV, колонки, откуда кнопка, критерии) и под `## Decisions (grill)` записан ответ на единственный вопрос, который иначе пришлось бы задать (разделитель `;`).
- `open.md`: то же, но выбор разделителя / кодировки открыт («either `,` or `;`, undecided»), и это единственная развилка.

Фикстуры нужны и тесту testing host, и живой проверке: один источник.

## Шаги (TDD; тесты — `~/.codex/shared/bin/heavy npx vitest run <file>`; после каждого шага адресный прогон и коммит)

### Шаг 0. База

`~/.codex/shared/bin/heavy npm ci`; `heavy npx vitest run test/epic.test.ts test/start-input.test.ts test/decisions.test.ts test/shipped-profiles.test.ts` → зелёные до правок.

### Шаг 1. RED (tester)

Файлы: `test/requirements.test.ts` (новый), `test/fixtures/grill-control/{settled,open}.md`, `test/support/engine-harness.ts`.

- Harness: `createTaskText(h, {title, description, parentTaskId?, prefix?})` (обёртка над RPC `createTask`; существующий `createTaskRpc` в харнессе подставляет описание `${title} body`) и `managerPrompts(h)` = `callsTo('threads.spawn')` → `prompt` тех, где `pluginMetadata.role === 'manager'`.
- Тесты seam 1 из acceptance (названия в `proof`): same-title, no-description, multi-line text, long text (+ граница ровно `TASK_TEXT_LIMIT` и `+1`), next sub-task with decisions, epic prompt, relaunch after edit, freshness of `orch_next_task` / `orch_get_task`, rights of `orch_get_task`, control example.
- Правки существующих: `test/engine.test.ts` (строка с `toolNames … manager`), `test/plugin-activation.test.ts` и `test/shipped-profiles.test.ts › MANAGER_TOOL_NAMES` получают `orch_get_task`; `test/manager-checkout.test.ts › everyTool` и `test/manager-recovery.test.ts` (список вызовов заменённого Manager'а) получают вызов `orch_get_task`.
- `test/shipped-profiles.test.ts`: новый тест 'the manager role tells to read the requirements before asking' (якоря из решения 6) и расширение 'Profiles.md documents the Manager' словами `orch_get_task`, `## Requirements`.
- Запуск: `heavy npx vitest run test/requirements.test.ts test/shipped-profiles.test.ts test/engine.test.ts test/plugin-activation.test.ts test/manager-checkout.test.ts test/manager-recovery.test.ts` → падают именно: отсутствие описания в prompt, отсутствие `next.description`, неизвестный tool `orch_get_task`, отсутствие якорей в `manager.md`. Остальные тесты этих файлов зелёные. Нет красных по неверной причине (например, из-за опечатки в harness).

### Шаг 2. GREEN A: описание в prompt (worker)

- `engine/task-text.ts` (новый): `TASK_TEXT_LIMIT`, `clipTaskText(text, limit = TASK_TEXT_LIMIT): { text: string; truncated: boolean }`.
- `engine/manager-spawn.ts`: `SpawnManagerInput.description?: string | null`; когда `description !== undefined` — последний раздел `## Requirements` (`clipTaskText`; пустое → `(no description)`); добавить `orch_get_task` в `MANAGER_TOOLS`.
- `engine/start.ts › runStart`: `description: task.description` в `spawnManager`. Для свободного текста `task` — созданная задача, поэтому весь текст приходит из трекера, а не из `argv`.
- `engine/manager-recovery.ts` не меняется (решение 7).
- Прогон: тесты шага 1, относящиеся к prompt (same-title, no-description, multi-line, long text, relaunch, control) зелёные.

### Шаг 3. GREEN B: подзадача эпика (worker)

- `engine/epic.ts › orch_next_task`: `next.description`, `next.truncated` через `clipTaskText`; описание tool'а (`description` в `registerTool`) и тест 'the next sub-task …' зелёные.
- Прогон `test/epic.test.ts test/decisions.test.ts test/requirements.test.ts`.

### Шаг 4. GREEN C: `orch_get_task` (worker)

- `engine/epic.ts`: `manageableTaskError` (вынос из `orch_record_decisions`) и регистрация `orch_get_task` в `registerEpicTools` (рядом со своими соседями); `engine/tools.ts`: удалить локальный `MANAGER_TOOLS`, импортировать из `./manager-spawn`.
- Прогон: `heavy npx vitest run test/requirements.test.ts test/decisions.test.ts test/epic.test.ts test/manager-checkout.test.ts test/manager-recovery.test.ts test/engine.test.ts test/plugin-activation.test.ts`.

### Шаг 5. Правило grill и документация (worker)

- `roles/manager.md`: правки из решения 6 (Input, Triage, Grill); имя `orch_get_task` в теле (требование теста «каждый tool назван»).
- `profiles/Profiles.md` (раздел Manager, строки про Grill и Epic): абзац про `## Requirements`, клип 8000 символов, `orch_get_task` и права.
- Прогон: `heavy npx vitest run test/shipped-profiles.test.ts test/profiles.test.ts test/profile-versions.test.ts`.

### Шаг 6. Гейты (verifier)

`~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`. `harness-check` не нужен: компоненты harness не удаляются. Комментариев в коде нет.

### Шаг 7. Коммиты (worker)

Тест-коммит (RED + fixtures), реализация (шаги 2–4), `roles/manager.md` + `Profiles.md`. Сообщения на английском, без AI-атрибуции.

## Живая проверка (Manager после merge в epic, не worker)

Нужны установленный плагин из `epic/orch-1` и две задачи в проекте ORCH-тестового трекера с описаниями из `test/fixtures/grill-control/`; обе запускаются `bb orchestrator start --chain implement <KEY>`; прогон останавливается после `orch_start_run` / первого вопроса (stop треда, удалить `orch/<KEY>` и `orch-manager/<KEY>`).

1. `settled.md`: в треде Manager'а нет ни одного вызова `AskUserQuestion` до `orch_start_run`; `orch_record_decisions` не повторяет уже записанное.
2. `open.md`: ровно один `AskUserQuestion` про разделитель, 2–4 варианта, рекомендация первой (прежнее правило grill).
3. Длинное описание (> 8000 символов, решение grill в конце): Manager вызывает `orch_get_task` до триажа, если видит `characters omitted`.

## Проверка на самопротиворечия

- Раздел `## Requirements` последний и `manager.md` говорит «ends with» — совпадает с решением 1 и тестом порядка (`## Requirements` после `## Tools`). Recovery-prompt имеет appendix и `Requirements` не получает (решение 7), поэтому «последний» там не применяется и в тестах не утверждается.
- Лимит клипа и ответ `orch_get_task`: клип применяется в prompt и в `next.description`; `orch_get_task` возвращает полный текст по ключу. Маркер называет именно `orch_get_task`, а он доступен в обоих режимах (task и epic) для тех же ключей, где Manager работает; других ключей маркер не покажет.
- Права `orch_get_task` совпадают с правами `orch_record_decisions` через общую функцию, поэтому «чужую задачу прочитать нельзя, но записать решение можно» исключено. Эпик-Manager читает сам эпик (`manager.task_key`) — для `orch_record_decisions` это уже разрешено.
- Тест `shipped-profiles › every orch tool named in the manager role exists and every Manager tool is named` требует `orch_get_task` в теле роли — правка `manager.md` (шаг 5) его выполняет; список в двух файлах сведён в один (решение 5), иначе `resolveAgentConfiguration` и prompt разошлись бы.
- Observation-тест про decisions проверяет `next.description`, а observation про prompt — `## Requirements`; оба берутся из `findTask` / `listAllTasks`, поэтому «актуальность» одним механизмом (решение 8), без кэша; `test/runs-title-cache.test.ts` относится к названию в панели Runs и не затрагивается.
- «Без комментариев в коде»: `task-text.ts` и правки без комментариев; объяснения лежат здесь и в `Profiles.md`.
- Модель Manager'а не меняется (ORCH-13); правка `manager.md` меняет версию профиля (git SHA) — запущенные run'ы держат свой снимок, а сам Manager берёт роль из актуальных профилей при старте, как и раньше.
