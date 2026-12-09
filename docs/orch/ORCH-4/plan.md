---
ticket: ORCH-4
epic: ORCH-1
base: ticket/orch-4
scope:
  - server.ts
  - engine/**
  - roles/**
  - profiles/**
  - skills/**
  - test/**
seams:
  - "seam 2 — загрузчик профилей и поставляемые профили: test/profiles.test.ts (снимок профилей) и новый test/shipped-profiles.test.ts. Вход: каталог roles/ + profiles/Profiles.md (корень репо или фикстура). Выход: loadProfiles(root) и loadProfilesFromSnapshot(snapshot, version) → { ok: true, roles, chains, version, files } | { ok: false, errors }. Покрывает: условие перехода `when` (разбор в `conditions`, ошибки: неизвестный статус роли, дубль цели; фикстуры test/fixtures/profiles/when-ok, when-unknown-status, when-duplicate); в каждой цепочке кроме research есть planner перед worker; в implement и bugfix нет worker → shipper, в oneshot есть; обратные рёбра и max_rework: 3; у каждой роли цепочки есть verdict, artifact и непустое тело; из initial достижим done; снимок даёт те же роли и цепочки, что и каталог, и не зависит от последующих правок каталога."
  - "seam 1 — весь плагин через SDK testing host. Общий каркас test/support/engine-harness.ts (выносится из test/engine.test.ts без смены поведения). Входы: harness.callAgentTool('orch_*', …), harness.runCli(['start', …]), harness.emitThreadEvent('thread.idle' | 'thread.failed', { thread: makeThreadResponse({ id }), … }), harness.resolveAgentConfiguration(…). Выходы: callsTo('threads.spawn' | 'threads.send' | 'environments.experimental_create'), комментарии и статус задачи через callRpc('listComments' | 'getTaskByKey'), состояние run и журнал через callRpc('orchGetRun'), карточка Needs you через callRpc('attention' | 'list'), результаты tools. Файлы: test/chains.test.ts, test/failures.test.ts, test/reconcile.test.ts (перезагрузка плагина через harness.lifecycle.reload(plugin) на той же БД и harness.runService('orch-reconcile'), стаб threads.get), test/reports.test.ts, test/races.test.ts, test/profile-versions.test.ts; регрессия — правка test/engine.test.ts только в ассертах выдачи tools."
  - "profile-versions.test.ts подменяет корень профилей через vi.mock('../engine/profiles/root') на временный git-репо с копией roles/ и profiles/: в продакшн-коде нет настройки корня ради тестов."
  - "Не проверяются напрямую: таблицы, store, чистые функции engine/transitions.ts. Они покрыты через tools. Исключение — миграция orch_runs/orch_reworks в test/store.test.ts (старые строки остаются читаемыми)."
acceptance:
  - criterion: "Тест: в implement переход worker → shipper отклоняется со списком разрешённых, состояние run не меняется, в журнале событие transition_rejected."
    proof: "test/chains.test.ts › 'implement rejects worker to shipper with the allowed list and leaves the run unchanged': orch_transition вернул isError, текст содержит reviewer, planner и blocked; orchGetRun: state 'worker', status 'active', шагов и threads.spawn не прибавилось; events содержит transition_rejected { from: 'worker', to: 'shipper', reason: 'not_allowed' }."
  - criterion: "Тест: reviewer → worker засчитывается как доработка."
    proof: "test/chains.test.ts › 'reviewer to worker counts as a rework and the next brief carries the reason': events содержит transition { from: 'reviewer', to: 'worker', rework: true, loop: 'reviewer>worker', count: 1 }; state 'worker'."
  - criterion: "Тест: четвёртая доработка при max_rework: 3 переводит run в blocked и создаёт карточку Needs you."
    proof: "test/chains.test.ts › 'the fourth rework in one loop blocks the run and raises a Needs you card': три reviewer → worker проходят (status active), четвёртая возвращает сообщение о блокировке; orchGetRun: status 'blocked', events rework_limit и run_finished { status: 'blocked' }; callRpc('attention').needsYou вырос на 1, callRpc('list') содержит карточку с OR-1; на задаче комментарий с причиной; дальнейшие orch_spawn_role и orch_transition отклоняются."
  - criterion: "Тест: idle без report — шаг failed, Manager уведомлён."
    proof: "test/failures.test.ts › 'idle without a report fails the step, tells the Manager and counts a rework': emitThreadEvent('thread.idle') для треда роли → orchGetRun: шаг failed, run active и в том же state; threads.send на Manager'а содержит 'without a report' и '1 of 3'; повторный orch_spawn_role той же роли даёт attempt 2. Тот же сценарий для 'thread.failed' с текстом ошибки в событии step_failed."
  - criterion: "Тест: дубль report и чужой report отклоняются."
    proof: "test/reports.test.ts: второй orch_report того же треда → isError, на задаче один комментарий, у Manager'а одно сообщение, вердикт шага прежний; параллельные два orch_report → ровно один успех; orch_report, orch_transition и orch_finish из треда без шага или чужого Manager'а → isError без изменений состояния."
  - criterion: "Тест на поставляемые профили: в каждой цепочке, кроме research, есть planner; в implement запрещён worker → shipper."
    proof: "test/shipped-profiles.test.ts › 'every chain except research has a planner before the worker' и 'implement and bugfix forbid worker to shipper, oneshot allows it'."
  - criterion: "При битых профилях новый run не стартует, ошибка возвращается Manager'у (история 39)."
    proof: "test/profile-versions.test.ts › 'broken profiles refuse a new run and name the errors': после порчи Profiles.md во временном корне orch_start_run возвращает isError с текстом ошибок загрузки, experimental_create не вызван, run не создан; bb orchestrator start тоже отказывает (exit 1)."
  - criterion: "Идущие run'ы продолжают на версии профиля, с которой стартовали (история 40)."
    proof: "test/profile-versions.test.ts › 'an in-flight run keeps the profile it started with' и 'an in-flight run keeps working while profiles are broken': после правки роли и цепочки (без коммита и с коммитом) spawn идёт с прежними provider/model/brief, переходы и вердикты проверяются по прежним определениям, новый run берёт новые; при битых профилях in-flight run проходит spawn, report, transition и finish, роль по-прежнему получает orch_report."
  - criterion: "Перенесено из ревью ORCH-3 (1): гонка check-then-act в orch_start_run и orch_spawn_role."
    proof: "test/races.test.ts: два параллельных orch_start_run по одной задаче → один успех и один вызов experimental_create; два параллельных orch_spawn_role → один threads.spawn роли и один шаг; после сбоя create или spawn повтор проходит (резерв снят)."
  - criterion: "Перенесено из ревью ORCH-3 (2): orch_report выдаётся только ролям из профилей run."
    proof: "test/engine.test.ts › 'tool exposure follows the thread role': {role:'scout', runId} → orch_report; {role:'bogus', runId} и {role:'scout'} без известного runId → пусто; manager → orch_start_run, orch_spawn_role, orch_transition, orch_finish."
  - criterion: "Перенесено из ревью ORCH-3 (3): тесты дубля orch_report и orch_report/orch_finish из чужого треда."
    proof: "test/reports.test.ts (см. критерий про дубль и чужой report)."
  - criterion: "Новые роли planner, worker, reviewer и заглушки shipper, watcher описаны в roles/, во frontmatter claude-code / claude-sonnet-5-5 / medium с пометкой 'temporary until ORCH-13'; цепочки oneshot, implement, bugfix описаны в Profiles.md."
    proof: "test/shipped-profiles.test.ts (загрузка без ошибок, состав цепочек, наличие verdict и artifact у ролей); grep -c 'temporary until ORCH-13' roles/*.md даёт по 1 в каждом из planner, worker, reviewer, shipper, watcher (шаг 12)."
  - criterion: "Сверка running-шагов при активации плагина: тред уже idle/failed (или отсутствует) → шаг failed, доработка, сообщение Manager'у, как при живом событии (решение пользователя 2026-12-09)."
    proof: "test/reconcile.test.ts: run со шагом running, harness.lifecycle.reload(plugin), threads.get → idle / error / not found, runService('orch-reconcile'): шаг failed, count 1 of 3, threads.send на Manager'а; тред active и ошибка чтения threads.get не трогают шаг; reported-шаги и завершённые run'ы не опрашиваются; четвёртый сбой блокирует run с карточкой."
  - criterion: "Карточка Needs you и при orch_finish(status: blocked) через тот же blockRun (решение пользователя 2026-12-09)."
    proof: "test/chains.test.ts › 'finish blocked goes through blockRun and raises a Needs you card': attention +1, комментарий с причиной, run blocked, run_finished { status: 'blocked', cause: 'manager' }."
  - criterion: "worker → planner разрешён только если последний вердикт worker'а plan_invalid: условие в Profiles.md, загрузчик валидирует, guard проверяет (решение пользователя 2026-12-09)."
    proof: "test/profiles.test.ts (when-ok, when-unknown-status, when-duplicate) и test/shipped-profiles.test.ts (conditions['worker>planner'] === 'plan_invalid' в oneshot, implement, bugfix); test/chains.test.ts › 'worker to planner needs a plan_invalid verdict': после worker ok отказ, transition_rejected { reason: 'condition_not_met', required: 'plan_invalid', actual: 'ok' }, state и счётчик прежние; после plan_invalid проходит как доработка loop 'worker>planner'."
  - criterion: "Ручной прогон Manager'ом: oneshot/implement-задача проходит цепочку до заглушек shipper и watcher; реальные thread.idle/thread.failed; карточка Needs you на реальной доске."
    proof: "Не автоматизируется. Раздел «Ручной прогон»; результаты Manager прикладывает к тикету."
out_of_scope:
  - "ORCH-5: проверка diff против scope из plan.md. Здесь planner только пишет plan.md с ключами scope, seams, acceptance, out_of_scope."
  - "ORCH-6: настоящие shipper и watcher, PR, prUrl, время merge, сервис опроса PR, уборка worktree. Заглушки не пушат и не открывают PR."
  - "ORCH-7: триаж, grill, режим эпика, свободный текст. Выбор цепочки в ручном прогоне — флаг `--chain` (решение пользователя), триаж остаётся в ORCH-7."
  - "ORCH-8/ORCH-9: вкладки UI; orchGetRun не расширяется."
  - "ORCH-10: metrics-запрос, ранжирование ролей. Журнал пишется, запросов поверх него нет; токены не заполняются."
  - "ORCH-13: выбор моделей и reasoning по A/B; применение поля skills во frontmatter (configure по-прежнему выдаёт skills: [], тела ролей называют навыки словами)."
  - "Разблокировка blocked run (tool или команда): после блокировки пользователь решает вне плагина; новый run по задаче допускается, потому что проверяется только active."
  - "Таймауты зависшей роли без idle/failed."
  - "Условия `when` на других рёбрах (например worker → reviewer только при ok): механизм общий, но в поставляемых профилях условие стоит только на worker → planner."
  - "push, PR, GitHub."
---

# ORCH-4 — Full chains and transition guard

## Проверено planner'ом

- **Репо и SDK.** Worktree без `node_modules` (нужен `npm ci`); типы SDK 0.6.240 лежат в основном чекауте `~/Desktop/dev/bb-plugin-orchestrator/node_modules/@get-bb/plugin-sdk/bundled-types/`.
- **События тредов.** `bb.events.on('thread.idle', ({ thread, lastAssistantText }) => …)` и `bb.events.on('thread.failed', ({ thread, error }) => …)`; обработчики идут fire-and-forget, ошибки логируются. Событие треда, созданного нашим `threads.spawn`, ждёт возврата вызова: шаг нужно записать **до следующего await** после `spawn` (так сделано в `orch_spawn_role`, это правило сохраняется). Тестовый хост: `harness.emitThreadEvent(event, payload)`, фабрика `makeThreadResponse({ id })` из `@get-bb/plugin-sdk/testing`.
- **Needs you.** Карточка — строка `items` доски в `server.ts`: `insertItem({ kind: 'ack', taskKey, threadId, projectId, … })`; `questionLane` относит любой не-`review` вопрос к `needs_you`. `insertItem` — function declaration внутри `plugin()`, недоступна движку: `registerEngine(bb, { tracker })` получает только трекер. Нужна инъекция `needsYou`. Приёмка в тесте — как в `plugin-activation.test.ts › 'ask lands in Needs you'` (`attention`, `list`).
- **Что есть из ORCH-3.** Tools `orch_start_run`, `orch_spawn_role`, `orch_report`, `orch_finish`. Состояние run меняет только `orch_finish` (в терминал); `orch_spawn_role` допускает только `role === run.state`; перехода между ролями нет. Профили грузятся с диска при каждом вызове (`profilesOf`), поэтому правка файла посреди run меняет его поведение, а битый файл ломает tools in-flight run. `orch_report` выдаётся треду с любой строкой `pluginMetadata.role` (`bb.agents.configure`, `engine/tools.ts`). Проверки «шаг не `running`» и «нет активного run» делаются до `await` и записываются после — гонка.
- **Тесты ORCH-3.** `test/engine.test.ts` (441 строк) держит каркас (`activate`, `tool`, `startRun`, …) локально; `test/profiles.test.ts` загружает фикстуры из `test/fixtures/profiles/**`; `test/store.test.ts` проверяет миграцию. Дубль report и чужой report в ORCH-3 отклоняются как следствие `runningStepByThread`, отдельных тестов нет.

## Решения

**D1. Формат переходов и обратных рёбер.** Новых ключей в `Profiles.md` нет. `transitions` остаётся картой `состояние → допустимые следующие`; обратное ребро — переход к состоянию, которое стоит **раньше** текущего в `states`, при условии что оба нетерминальные (спека: «backwards in chain order counts as rework»). Терминалы идут в конце `states`. `blocked` указан в `transitions` каждого нетерминального состояния; `done` — только у `watcher` (в research — у `scout`). Правило описывается в теле `Profiles.md`.
- **Условие перехода.** Элемент списка `transitions` — строка или объект `{ to: <состояние>, when: { status: <статус вердикта роли from> } }`. Пример: `worker: [reviewer, { to: planner, when: { status: plan_invalid } }, blocked]`. `ChainDef.transitions` остаётся `Record<string, string[]>` (цели), условия лежат в новом `ChainDef.conditions: Record<string, string>` с ключом `<from>><to>` и значением-статусом. Загрузчик: `when` допустим только у нетерминального `from`; `status` должен входить в `verdict.status` роли `from`, иначе ошибка `chain "X": transition worker>planner: status "s" is not a verdict status of role "worker"`; повтор одной цели у одного `from` — ошибка `duplicate transition`.

**D2. Что такое «петля» и как считаются доработки.**
- Петля = обратное ребро `<from>><to>` (`reviewer>worker`, `worker>planner`, `watcher>worker`). Счётчик ведётся на run и петлю: таблица `orch_reworks(run_id, loop, count)`.
- Переход по обратному ребру увеличивает счётчик на 1. Если новое значение `> max_rework` цепочки, run блокируется (D6), переход не применяется. С `max_rework: 3` три доработки проходят, четвёртая блокирует.
- Шаг без report (D5) увеличивает счётчик петли `<role>><role>` (повтор той же роли), порог тот же.
- Счётчики разных петель независимы: три круга `reviewer>worker` не мешают `worker>planner` и `watcher>worker` (PR-замечания не гасятся прошлым ревью). Это интерпретация спеки, подтверждена пользователем.
- Обратный переход требует `reason` (причина попадает в бриф, D7); без него отказ без подсчёта.

**D3. Tool `orch_transition({ runId, to, reason? })` (только Manager этого run).** Правило проверяется одним синхронным блоком (без `await` между проверкой и записью):
1. run `active`, нет резерва на run (D8), нет шага `running`;
2. `to ∈ transitions[run.state]` по определениям из снимка run (D4); иначе отказ + событие `transition_rejected { from, to, allowed, reason: 'not_allowed', tool }`; текст ошибки содержит список разрешённых целей, цели с условием помечены `(only after <from> reports <status>)`;
3. последний шаг run принадлежит `run.state` и имеет статус `reported`; иначе отказ + `transition_rejected { reason: 'step_not_reported' }` (запрет пропуска роли: нельзя пройти planner без запуска planner);
4. условие: если у ребра есть `conditions['<from>><to>']`, статус вердикта последнего шага (`verdict_json.status`) должен совпасть; иначе отказ + `transition_rejected { reason: 'condition_not_met', required, actual }` и текст «<to> is allowed only after <from> reports <status> (last verdict: <actual>)»;
5. цель терминальная → отказ «use orch_finish» без события (переход допустим, неверен инструмент);
6. обратное ребро: нужен `reason`, затем счётчик (D2); иначе прямой переход;
7. `moveRun` (compare-and-set по `state` и `status = 'active'`) и событие `transition { from, to, rework, loop, count, reason }`.
- `orch_spawn_role`: роль `!== run.state` → отказ + `transition_rejected { reason: 'role_not_current', from: run.state, to: role, allowed: [run.state] }`; кроме того роль уже отчиталась в этом посещении состояния (последний шаг run — `reported` этой роли) → отказ «transition first». Повторный spawn после `failed` разрешён.
- `orch_finish`: статус вне `transitions[run.state]` → `transition_rejected { reason: 'not_allowed', tool: 'orch_finish' }`; `done` требует, чтобы последний шаг run принадлежал `run.state` и был `reported`; условие `when` проверяется так же, как в `orch_transition` (общая функция `decide`); `blocked` идёт через `blockRun` (D6).
- Сообщение Manager'у после report: `Allowed next: reviewer, planner (rework), blocked`; цели, чьё условие не выполнено только что отданным вердиктом, не показываются (после `worker ok` planner не в списке, после `plan_invalid` в списке).

**D4. Профили run закреплены снимком.**
- `loadProfiles(root)` возвращает дополнительно `files` — исходные тексты `Profiles.md` и `roles/*.md` (`{ profiles: string, roles: Record<string, string> }`). Разбор вынесен в `parseProfiles(files, version)`; `loadProfiles` = чтение файлов + `git rev-parse HEAD` + `parseProfiles`. Сообщения об ошибках загрузки не меняются.
- `orch_start_run` берёт `loadProfiles(root)` **до** первого `await` и пишет в `orch_runs.profile_snapshot` (новая колонка, `JSON.stringify(files)`) тот же объект, по которому проверил цепочку.
- `profilesOfRun(context, run)` = `loadProfilesFromSnapshot(run.profile_snapshot, run.profile_version)`. Все tools и обработчики событий, работающие с существующим run, берут определения из него; `orch_start_run` и `bb orchestrator start` — из `profilesOf(context)` (текущие файлы).
- Снимок хранит содержимое, а не только SHA: версия по спеке остаётся git SHA (`profile_version`), но незакоммиченные правки не влияют на идущий run, а повторный разбор не требует git-объектов старого SHA. Разбор снимка дешёвый (десяток небольших файлов), кеш не нужен.
- Снимок нечитаем или отсутствует (run из ORCH-3 без колонки) → tool отвечает ошибкой «profile snapshot of the run is unreadable», обработчик idle/failed блокирует run с этой причиной. Незавершённых run'ов ORCH-3 нет (OR-2, OR-3 завершены).
- `bb.agents.configure`: для роли ≠ manager берёт `pluginMetadata.runId`, находит run, смотрит роли из его снимка; `orch_report` выдаётся, если роль есть в снимке и у неё есть `verdict` и `artifact`. Иначе (нет runId, неизвестный run, неизвестная роль) tools пусты. Manager по-прежнему определяется по `role === 'manager'` (запись в `orch_managers` появляется после возврата `spawn`, поэтому по ней нельзя). Метаданные — только видимость, авторизация остаётся в tools.

**D5. Роль без report (idle/failed).** `engine/events.ts`: обработчики `thread.idle` и `thread.failed` вызывают общую функцию:
1. `runningStepByThread(thread.id)`; шага нет (чужой тред, Manager, роль уже отчиталась) → выход;
2. `failStep` (CAS по `status = 'running'`; `false` → выход), событие `step_failed { stepId, role, cause: 'idle' | 'failed', error, loop, count }`;
3. `bumpRework(run, '<role>><role>')`; `count > max_rework` → `blockRun` (D6) с причиной «role <role> ended without a report <n> times» и сообщение Manager'у о блокировке; иначе сообщение Manager'у: `[orchestrator] <KEY> · <role> ended without a report (<cause>); attempt <n> failed; rework <count> of <max>. Re-spawn <role> with orch_spawn_role, or go back with orch_transition.` (`threads.send`, сбой пишется как `manager_notify_failed`).
- Run остаётся в том же state; шаг `failed` не блокирует повторный `orch_spawn_role`. Прямой переход из state с `failed` последним шагом запрещён (D3 п. 3). Обратный тоже: Manager сначала повторяет роль.
- Поздний `orch_report` от треда с `failed` шагом отклоняется («step already failed»).

**D5a. Сверка running-шагов при активации (решение пользователя 2026-12-09).**
- `engine/settle.ts`: общая функция `settleStep(context, step, cause, error)` (шаги 2–3 из D5: `failStep`, `step_failed`, счётчик, сообщение или `blockRun`); её зовут живые обработчики и сверка. Причина `cause`: `idle`, `failed` или `missing`.
- `engine/reconcile.ts`: `reconcileRunningSteps(context)`: для каждого шага `running` (`store.listRunningSteps()` только по run со статусом `active`) читает `bb.sdk.threads.get({ threadId })`; статус `idle` → `idle`, `error` → `failed`, ошибка «тред не найден» (форму ошибки worker берёт из типов SDK и использует в стабе теста) → `missing`; `active`, `pending`, `starting`, `stopping` и любая другая ошибка чтения шаг не трогают (повтор при следующей активации).
- Запуск: `bb.background.service('orch-reconcile', { start })` в `engine/index.ts`. Сервис стартует после фабрики, когда `bb.sdk` доступен; прямой вызов SDK внутри фабрики не используется. Один проход за запуск сервиса, без таймера.
- Гонка с живым событием безопасна: `failStep` — CAS, проигравший выходит.

**D6. `blockRun(context, run, reason, cause)` (`engine/block.ts`).** CAS `active → blocked` (`state = 'blocked'`, `finished_at`); при успехе: событие `run_finished { status: 'blocked', reason, cause }`; комментарий на задаче `**Run blocked**\n\n<reason>` (сбой → `comment_failed`); карточка `context.needsYou({ task: <KEY>, question: 'Run <id8> of <KEY> is blocked: <reason>', taskKey, threadId: manager, projectId })` (сбой → `needs_you_failed`). Вызывается из лимита доработок, из D5 и из `orch_finish(blocked)`. Карточка и при `orch_finish(blocked)` — решение пользователя (история 30).
- `needsYou` инъецируется: `registerEngine(bb, { tracker, needsYou })`; в `server.ts` — обёртка над `insertItem` с `kind: 'ack'`, `askedBy: 'Orchestrator'`, `urgent: false`, `notify: true`, `threadId` Manager'а.

**D7. Бриф следующей роли (история 18).** `buildBrief` получает `earlier` и `rollback`:
- `## Earlier steps`: все прошлые шаги run по порядку: `<role> · attempt <n> · <status> · <artifact path>` и сводка из вердикта; для `failed` — «ended without a report». Артефакты ссылками на пути `docs/orch/<KEY>/<artifact>`, содержимое не копируется.
- `## Rollback`: если последнее событие `transition` run — обратное ребро с `to === run.state`: «<from> sent the run back: <reason>. Read <artifact of from> first.» Пока Manager не сделает следующий переход, при повторном spawn того же шага раздел сохраняется.
- Артефакт одного шага перезаписывается следующим шагом той же роли (`review.md`), история в комментариях задачи и журнале.

**D8. Резервы вместо check-then-act (перенос из ревью ORCH-3).**
- `context.reserve(key): (() => void) | null` — синхронный набор в памяти. Ключи: `task:<KEY>` для `orch_start_run`, `run:<id>` для `orch_spawn_role`, `orch_finish`, `orch_transition` (проверка занятости).
- `orch_start_run`: все `await` до проверки (`findTask`, `linkedBbProject`) выполняются раньше; затем синхронно `activeRunForTask` + `reserve('task:KEY')`; после создания run и в `finally` резерв снимается. Откат worktree при сбое — как в ORCH-3.
- `orch_spawn_role`: синхронно проверки состояния, нет `running`, `reserve('run:id')`; `startStep` — сразу после возврата `threads.spawn` (без `await` между ними); резерв снимается в `finally`.
- Шаги меняются compare-and-set: `finishStep` и `failStep` обновляют только `status = 'running'` и возвращают `boolean`; проигравший (дубль report, report против idle) получает отказ без побочных эффектов; `moveRun`/`blockRun`/`finishRun` — CAS по `status = 'active'`.
- Резервы в памяти не переживают перезапуск плагина; незавершённый spawn при перезапуске не оставляет строк.

**D9. Роли и цепочки (содержимое).**
- Frontmatter: `provider: claude-code`, `model: claude-sonnet-5-5 # temporary until ORCH-13`, `reasoning: medium`, `skills: []` (как у scout; решение пользователя 2026-12-09, матрица спеки не используется).
- planner: `writes: false`, артефакт `plan.md`, статусы `[ok]`, поля `summary`. Тело: прочитать `research.md` и задачу; написать `plan.md` с YAML frontmatter `ticket`, `scope` (globs), `seams`, `acceptance` (criterion + proof), `out_of_scope` и пошаговым TDD-планом (файлы, символы, команды); не писать код; завершить `orch_report`.
- worker: `writes: true`, артефакт `work.md`, статусы `[ok, plan_invalid]`, поля `summary`, `plan_issues` (`string[]`, необязательное). Тело: TDD по `plan.md` (навык `matt-tdd` словами), работать только в scope плана, коммиты в ветку worktree, не пушить; при ошибке в плане — `plan_invalid` с перечнем в `plan_issues`; `work.md` — что сделано, какие тесты, отклонения.
- reviewer: `writes: false`, артефакт `review.md`, статусы `[ok, rework]`, поля `summary`, `findings` (`string[]`, необязательное). Тело: diff ветки против `plan.md` и acceptance; не править код; `rework` — только с находками, нужными для acceptance; `review.md` — вердикт и находки с путями и строками.
- shipper и watcher — заглушки: `writes: false`, артефакты `ship.md` и `watch.md`, статусы `[ok]`, поле `summary`. Тело: «заглушка до ORCH-6; не пушить и не открывать PR; записать в артефакт, что шаг не реализован, и сообщить `ok`».
- Цепочки (`max_rework: 3` везде):

  | Цепочка | `states` | `transitions` |
  |---|---|---|
  | research | как в ORCH-3 | как в ORCH-3 |
  | oneshot | `[scout, planner, worker, shipper, watcher, done, blocked]` | scout: planner, blocked; planner: worker, blocked; worker: shipper, planner (when plan_invalid), blocked; shipper: watcher, blocked; watcher: done, worker, blocked |
  | implement | `[scout, planner, worker, reviewer, shipper, watcher, done, blocked]` | scout: planner, blocked; planner: worker, blocked; worker: reviewer, planner (when plan_invalid), blocked; reviewer: shipper, worker, blocked; shipper: watcher, blocked; watcher: done, worker, blocked |
  | bugfix | как implement (отдельный ключ, дубль записан явно) | как implement |

  `initial: scout`, `terminals: [done, blocked]`. Условие `when: { status: plan_invalid }` стоит только на `worker → planner` (во всех трёх цепочках). `scout → blocked` покрывает `not_reproducible` (история 22).
- `roles/manager.md` обобщается: после отчёта роли Manager читает `Allowed next`, вперёд идёт `orch_transition`, назад — `orch_transition` с `reason`, в конец — `orch_finish`; `blocked` разрешён из любого состояния; пропускать роли нельзя. Цепочку Manager получает из промпта `start` (`--chain`, по умолчанию `research`).
- `engine/start.ts`: список tools в промпте Manager'а дополняется `orch_transition`.

**D10. Что хранится в БД (миграции дописываются в конец `ENGINE_MIGRATIONS`).** `ALTER TABLE orch_runs ADD COLUMN profile_snapshot TEXT`; `CREATE TABLE IF NOT EXISTS orch_reworks (run_id TEXT NOT NULL REFERENCES orch_runs(id), loop TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (run_id, loop))`. Дополнения стора: `bumpRework`, `failStep`, `listRunningSteps`, `latestStep`, `stepByThread`, `moveRun`, `blockRun`, `finishRun`, `latestEvent`; `finishStep` возвращает `boolean`; `createRun` принимает `profileSnapshot`; `setRunState` удаляется (заменён CAS-методами).

## Матрица сценариев (всё через seam 1, кроме S*)

| ID | Сценарий | Ожидание | Сейчас |
|---|---|---|---|
| T1 | implement: worker → shipper | отказ со списком, state и шаги прежние, `transition_rejected` | RED |
| T2 | implement end to end: scout → planner → worker → reviewer → shipper → watcher → done | каждый spawn с настройками роли из файла и `environment: reuse`, комментарии, task `in_review` | RED |
| T3 | reviewer → worker | `transition` rework, loop `reviewer>worker`, count 1; бриф worker содержит причину, `review.md`, `plan.md` | RED |
| T4 | четвёртая доработка в петле | blocked, `rework_limit`, карточка, комментарий, дальнейшие вызовы отказ | RED |
| T5 | три `reviewer>worker`, затем `worker>planner` | проходит, счётчики независимы | RED |
| T6 | переход без отчёта роли; роль не из state | `transition_rejected` `step_not_reported` / `role_not_current`, spawn не вызван | RED |
| T7 | переход при running-шаге; из чужого треда; терминал через `orch_transition`; обратное ребро без reason | отказ, счётчик и state прежние | RED |
| T8 | `orch_finish` со статусом вне списка; `done` без отчёта текущей роли; `blocked` с причиной | первые два отказ (первый с событием), третий блокирует run с карточкой | RED |
| F1 | idle без report | шаг failed, сообщение Manager'у, count 1 of 3, повторный spawn attempt 2 с упоминанием в брифе | RED |
| F2 | `thread.failed` с текстом | то же, ошибка в `step_failed` | RED |
| F3 | четвёртый no-report подряд | blocked + карточка | RED |
| F4 | idle после успешного report; idle чужого треда и Manager'а | без изменений | green сразу (характеризация) |
| F5 | report после failed-шага | отказ, комментариев нет | RED |
| R1 | дубль report | отказ, один комментарий, одно сообщение, вердикт прежний | green сразу (характеризация) |
| R2 | параллельные два report | один успех | RED |
| R3 | report, transition, finish из треда вне run и из чужого Manager'а | отказ, состояние прежнее | частично RED (transition) |
| C1 | два параллельных `orch_start_run` | один успех, один `experimental_create` | RED |
| C2 | два параллельных `orch_spawn_role` | один spawn, один шаг | RED |
| C3 | сбой `experimental_create` / `threads.spawn`, затем повтор | повтор проходит | green после C1/C2 |
| T9 | worker ok → planner; затем plan_invalid → planner | первое отказ `condition_not_met`, state и счётчик прежние; второе доработка `worker>planner` count 1; Allowed next без planner после ok | RED |
| T10 | `orch_finish(blocked)` | карточка, комментарий, `run_finished` cause manager | RED |
| X1–X6 | сверка при активации (idle / error / not found / active / ошибка чтения / reported и завершённые / четвёртый сбой) | см. acceptance | RED |
| L2 | `when` в загрузчике | разбор в `conditions`; неизвестный статус и дубль цели — ошибки | RED |
| C4 | `thread.idle`, пришедший пока `threads.spawn` ещё выполняется | шаг записан и затем помечен failed | зависит от хоста, см. шаг 8 |
| P1 | битые профили | `orch_start_run` и `start` отказывают с ошибками, ничего не создано | green сразу (характеризация) |
| P2 | правка роли и цепочки после старта (без коммита и с коммитом) | in-flight run: прежние model/бриф/переходы; новый run: новые; `profileVersion` у нового другой после коммита | RED |
| P3 | профили сломаны после старта | in-flight run проходит spawn, report, transition, finish; `resolveAgentConfiguration` роли даёт `orch_report` | RED |
| E1 | выдача tools | manager: 4 tools (после шага 5); роль из снимка + runId: `orch_report`; неизвестная роль, нет runId: пусто | RED |
| S1–S4 | поставляемые профили (seam 2) | planner в каждой цепочке кроме research и раньше worker; implement/bugfix без worker → shipper, oneshot с ним; обратные рёбра и `max_rework: 3`; роли цепочек с verdict, artifact, телом; `done` достижим | RED |
| L1 | снимок профилей (seam 2) | `loadProfilesFromSnapshot` даёт те же роли и цепочки и не зависит от правок каталога | RED |

## Какие проверки нельзя сделать в testing host

Остаются ручному прогону Manager'а (после `bb plugin build .` и `bb plugin reload orchestrator`):

1. Реальные `thread.idle` / `thread.failed` роли без `orch_report`: шаг становится `failed`, Manager просыпается от `threads.send` (при `parentNotifications: off`). Идёт ли `idle` в нормальном порядке (после report, не раньше первого хода), нет ли ложного `idle` у роли, которая ждёт ответ.
2. Порядок событий относительно возврата `threads.spawn`: `startStep` успевает до `idle` реального быстрого треда.
3. Карточка Needs you на реальной доске и уведомление (`notify`); поведение при закрытии карточки пользователем.
4. Полный прогон oneshot (и implement) на тривиальной задаче проекта OR: planner пишет `plan.md` в ожидаемом формате, worker коммитит в ветку worktree, reviewer находит замечание, возврат worker'у, бриф содержит причину, заглушки shipper и watcher ничего не пушат, `orch_finish` ставит `in_review`.
5. Реальный лимит доработок: искусственно три `rework` подряд, четвёртая блокирует.
6. Перезагрузка плагина (`bb plugin reload`) посреди run: run, снимок и шаг в БД сохраняются; `orch_report` роли проходит; роль, ушедшая в idle без report за время перезагрузки, помечается failed сервисом `orch-reconcile` (проверить на реальном `bb.sdk`: сервис стартует после фабрики, `threads.get` отвечает; статус свежеспавненного треда не `idle`).
7. Правка роли или `Profiles.md` посреди run в установленном плагине: идущий run продолжает по снимку.
8. Модели `claude-sonnet-5-5` / `medium` принимаются хостом для всех ролей.

## Шаги для worker'а (TDD)

Все команды из корня checkout'а. Тесты, typecheck и lint только через `~/.codex/shared/bin/heavy`. Коммиты на английском, без AI-атрибуции, без push. Комментарии в коде не пишутся (решение эпика; YAML-пометка `# temporary until ORCH-13` в roles/ допустима, как у scout).

### Шаг 0 — окружение

`~/.codex/shared/bin/heavy npm ci`; `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck` зелёные (ожидается 424 теста по итогам ORCH-3). Иначе стоп, `plan_invalid` с выводом.

### Шаг 1 — каркас тестов (рефакторинг, зелёный до и после)

- Создать `test/support/engine-harness.ts`: вынести из `test/engine.test.ts` константы (`LINKED_PROJECT`, `LAUNCHER_PROJECT`, `MANAGER_CTX`), `activate`, `seedTask`, `launch`, `tool`, `startRun(harness, chain = 'research')`, `getRun`, `task`, `comments`, `writeArtifact(role, content?)`, очистку (`afterEach`) и добавить помощники для полных цепочек: `spawnRole(harness, runId, role)` → id треда, `reportRole(harness, threadId, role, verdict)` (пишет артефакт роли и вызывает `orch_report`), `transition(harness, runId, to, reason?)`, `driveTo(harness, runId, role)` (spawn + отчёт `ok` для всех ролей до указанной), `settle(harness, threadId, 'idle' | 'failed', error?)` через `emitThreadEvent` и `makeThreadResponse`, `tick()` для задержек стабов.
- `test/engine.test.ts` импортирует каркас вместо локальных определений; ассерты не меняются.
- `~/.codex/shared/bin/heavy npm test -- test/engine.test.ts` зелёный, 424 теста, прежнее число. Коммит `test: extract the engine test harness`.

### Шаг 2 — RED, поставляемые профили (seam 2)

1. `test/shipped-profiles.test.ts` (S1–S4): корень репо (`resolve('.')`), `loadProfiles`.
   - `every chain except research has a planner before the worker`;
   - `implement and bugfix forbid worker to shipper, oneshot allows it`;
   - `rework edges and max_rework match the spec` (implement: `reviewer→worker`, `worker→planner`, `watcher→worker`; `max_rework === 3` во всех цепочках);
   - `every chain role has a verdict, an artifact and a body, and done is reachable from the initial state`;
   - `worker to planner is conditional on plan_invalid in oneshot, implement and bugfix` (`conditions['worker>planner'] === 'plan_invalid'`).
2. Загрузчик (L2): фикстуры `test/fixtures/profiles/when-ok`, `when-unknown-status`, `when-duplicate`; в `test/profiles.test.ts`: `parses a transition with a when condition into conditions` (цели остаются в `transitions`), `rejects a when status the role cannot report`, `rejects a duplicate transition target`.
3. `~/.codex/shared/bin/heavy npm test -- test/shipped-profiles.test.ts test/profiles.test.ts`: красные. Коммит `test: add failing shipped profile and transition condition tests`.

### Шаг 3 — GREEN, роли и цепочки

0. Загрузчик: `engine/profiles/schema.ts` (элемент `transitions` — строка или `{ to, when: { status } }`, `ChainDef.conditions`), `engine/profiles/load.ts` (валидация D1: статус из `verdict.status` роли `from`, дубль цели, `when` только у нетерминального `from`).
1. `roles/planner.md`, `worker.md`, `reviewer.md`, `shipper.md`, `watcher.md` по D9; `roles/manager.md` обобщён; `profiles/Profiles.md`: цепочки по D9 и раздел про переходы (D1, D2: обратное ребро, счётчик на петлю, `blocked` из любого состояния, формат `when`), описания oneshot/implement/bugfix.
2. `~/.codex/shared/bin/heavy npm test -- test/shipped-profiles.test.ts test/profiles.test.ts` зелёные. `grep -c 'temporary until ORCH-13' roles/planner.md roles/worker.md roles/reviewer.md roles/shipper.md roles/watcher.md` даёт по 1. Коммит `feat: add the planner, worker, reviewer and stub roles and the full chains`.

### Шаг 4 — снимок профилей и выдача tools (истории 39–40, перенос ревью п. 2)

1. RED:
   - `test/profiles.test.ts › 'a snapshot loads to the same roles and chains and ignores later edits'` (L1);
   - `test/profile-versions.test.ts` (P1–P3): `vi.hoisted` держит путь временного корня, `vi.mock('../engine/profiles/root', …)` возвращает его; помощник создаёт git-репо (`git init`, копия `roles/` и `profiles/`, коммит с `-c user.name=… -c user.email=…`), правки файлов и коммиты делает тест;
   - `test/engine.test.ts › 'tool exposure follows the thread role'` переписать под E1 без строки manager: роль + `runId` существующего run → `orch_report`; неизвестная роль и роль без известного run → пусто; обычный тред → `skills: ['orchestrator']`; строка manager остаётся с тремя tools до шага 5, где в неё добавляется `orch_transition`. Правка трогает только ассерты ORCH-3 о выдаче tools.
   - Тесты красные (нет снимка, `configure` выдаёт `orch_report` любой роли). Коммит `test: add failing profile snapshot and tool exposure tests`.
2. GREEN: `engine/profiles/load.ts` (`parseProfiles`, `loadProfilesFromSnapshot`, `files` в результате), миграция `profile_snapshot`, `createRun`, `profilesOfRun` в `engine/context.ts`, замена `profilesOf` на `profilesOfRun` во всех tools для существующего run, `configure` по D4.
3. Тесты шага зелёные; `store.test.ts` дополняется проверкой миграции (старая строка `orch_runs` остаётся читаемой, `profile_snapshot` равен `null`). Коммит `feat: pin each run to a snapshot of its profiles and narrow orch_report exposure`.

### Шаг 5 — RED/GREEN, переходы и доработки

1. RED: `test/chains.test.ts` (T1–T10) на каркасе шага 1. Для T4 карточку проверять через `attention` (+1) и `list` (карточка с `OR-1`); `board` — если хост отдаёт карточку задачи трекера. В `test/engine.test.ts › 'tool exposure follows the thread role'` строка manager получает `orch_transition`. Коммит `test: add failing transition guard tests`.
2. GREEN:
   - `engine/transitions.ts`: `isBackEdge(chain, from, to)`, `loopKey(from, to)`, `decide(chain, from, to, lastStatus)` → `{ ok: true, rework: boolean, loop?: string } | { ok: false, reason: 'not_allowed' | 'condition_not_met', allowed: string[], required?: string }` (учитывает `chain.conditions`); чистые функции без своих тестов.
   - миграция `orch_reworks`, стор: `bumpRework`, `moveRun`, `blockRun`, `finishRun`, `latestStep`, `latestEvent`; `setRunState` удалить.
   - `engine/block.ts` (`blockRun`, D6), `needsYou` в `EngineContext`, `registerEngine(bb, { tracker, needsYou })`, обёртка в `server.ts`.
   - `engine/tools.ts`: `orch_transition` (D3); охрана в `orch_spawn_role` и `orch_finish`; сообщение `Allowed next` с пометкой `(rework)`; `orch_finish(blocked)` через `blockRun`; фильтр `Allowed next` по условиям.
3. Зелёные `test/chains.test.ts` и весь набор. Коммит `feat: guard transitions, count reworks and block a run at the limit`.

### Шаг 6 — RED/GREEN, роль без report

1. RED: `test/failures.test.ts` (F1–F5) и `test/reconcile.test.ts` (X1–X6: сид run со шагом через обычные tools, `harness.lifecycle.reload(plugin)` на той же БД, стаб `threads.get`, `harness.runService('orch-reconcile').done`). Коммит `test: add failing no-report and reconcile tests`.
2. GREEN: `engine/settle.ts`, `engine/reconcile.ts` и сервис в `engine/index.ts` (D5a), `engine/events.ts` (`registerEvents(context)` из `engine/index.ts`), `engine/notify.ts` (`notifyManager`, общий с `orch_report`), `failStep`, `stepByThread`; поздний report с `failed` шагом отклоняется с понятным текстом. Коммит `feat: fail a step when its thread ends without a report, also after a restart`.

### Шаг 7 — RED/GREEN, дубль и чужой report

1. RED: `test/reports.test.ts` (R1–R3). R1 может сразу пройти (характеризация); R2 и transition/finish из чужого треда красные. Коммит `test: add duplicate and foreign report tests`.
2. GREEN: `finishStep` как CAS; отказ при `false` до комментария и сообщения; в `orch_report` различать тексты «no step for this thread», «step already reported», «step failed». Коммит `fix: reject a concurrent or repeated report without side effects`.

### Шаг 8 — RED/GREEN, гонки (перенос ревью п. 1)

1. RED: `test/races.test.ts` (C1–C3): стабы `experimental_create` и `threads.spawn` с `await tick()`; `Promise.all` двух вызовов. C4 — если `emitThreadEvent` в фейк-хосте воспроизводит ожидание события до возврата `spawn`: событие во время ожидания, затем проверка, что шаг записан и помечен `failed`. Если хост это не воспроизводит, C4 не пишется, а ограничение «`startStep` сразу после `spawn`» остаётся в ручной проверке 2. Коммит `test: add failing race tests`.
2. GREEN: `context.reserve`, переписанные `orch_start_run`, `orch_spawn_role`, `orch_finish`, проверка резерва в `orch_transition` (D8). Коммит `fix: reserve the run and the step before awaiting`.

### Шаг 9 — RED/GREEN, бриф (история 18)

1. RED: в `test/chains.test.ts` строки T2 и T3 дополняются ассертами брифа (planner: `research.md` и сводка scout; worker после отката: путь `review.md`, причина, `plan.md`; повторный spawn после failed: «without a report»). Если T2 и T3 прошли шаг 5 без этих ассертов, добавить их красными здесь. Коммит `test: add failing brief tests`.
2. GREEN: `engine/brief.ts` (`earlier`, `rollback`), сбор данных в `orch_spawn_role` из `listSteps` и `latestEvent(run, 'transition')`. Коммит `feat: brief the next role with earlier artifacts and the rollback reason`.

### Шаг 10 — Manager и вход

1. `roles/manager.md` и `engine/start.ts`: список tools с `orch_transition`; цепочка из промпта. Тест в `test/engine.test.ts › 'start launches a Manager…'` дополняется проверкой, что промпт упоминает `orch_transition`.
2. Флаг `--chain` (решение пользователя): `bb orchestrator start <KEY> [--chain <id>]` (по умолчанию `research`), цепочка из профилей проверяется до spawn; тесты: неизвестная цепочка отказ, цепочка попадает в промпт.
3. Коммит `feat: let the Manager drive the full chains`.

### Шаг 11 — проверка целиком

- `~/.codex/shared/bin/heavy npm test` — весь набор зелёный (регресс: `test/manifest.test.ts`, `test/no-graph-studio.test.ts`, `test/tracker.test.ts`, 30 тестов трекера не тронуты).
- `~/.codex/shared/bin/heavy npm run typecheck` — 0.
- `bb plugin build .` — 0.
- `grep -rnE '^\s*(//|/\*)' engine/ server.ts test/support/ | head`: новых комментариев в коде нет (в `server.ts` допустимы прежние чужие).
- `git diff --stat epic/orch-1...HEAD`: правки только в scope плана.
- Ручной прогон — по разделу выше, делает Manager.

## Сверка плана на самопротиворечия

- Один инструмент меняет состояние на каждый класс действия: `orch_transition` — между нетерминальными ролями, `orch_finish` — в терминал, `orch_spawn_role` — не меняет state. Отказ «use orch_finish» согласован с D3 п. 4.
- Счётчик петли `<role>><role>` для no-report и `<from>><to>` для обратных рёбер используют одну таблицу и один порог; ключ `worker>worker` не совпадает ни с одним обратным ребром (обратное ребро всегда на разные состояния).
- Блокировка из D2, D5 и `orch_finish(blocked)` проходит через `blockRun`, поэтому карточка создаётся ровно один раз на run (CAS по `active`).
- `orch_report` не меняет state: переход всегда делает Manager; поэтому проверка «последний шаг run принадлежит state и reported» достаточна и для прямого перехода, и для `done`.
- Миграции дописываются в конец `ENGINE_MIGRATIONS` (индексы 7 и 8 — после уже существующих 6), `test/store.test.ts` берёт срез `slice(0, 4)` и остаётся валидным.
- `profile_version` остаётся git SHA (спека); снимок — отдельная колонка; `orchGetRun` не меняется.
- Строка manager в тесте выдачи tools получает четвёртый tool `orch_transition` в шаге 5 (вместе с регистрацией), поэтому шаг 4 не опирается на несуществующий tool.
- Условие `when` проверяется после «шаг отчитался» (D3 п. 3–4), поэтому `worker → planner` недоступен без вердикта `plan_invalid` и при failed-шаге; никакой другой переход от `when` не зависит.
- `settleStep` общий для живых событий и сверки (D5, D5a), счётчик петли `<role>><role>` один; двойная обработка исключена CAS в `failStep`.
- Сверка запускается сервисом `orch-reconcile`, а не из фабрики: `bb.sdk` в фабрике может быть недоступен; тест вызывает его через `harness.runService`.
- Все три ранее открытых вопроса решены пользователем (петля на ребро, `--chain`, расширения); открытых вопросов в плане не осталось.
