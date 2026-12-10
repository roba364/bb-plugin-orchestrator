---
ticket: ORCH-9
epic: ORCH-1
base: ticket/orch-9
scope:
  - engine/store/migrations.ts
  - engine/store/runs.ts
  - engine/usage.ts
  - engine/run-view.ts
  - engine/rpc.ts
  - engine/events.ts
  - engine/reconcile.ts
  - engine/tools.ts
  - engine/index.ts
  - components/runs/**
  - app.tsx
  - scripts/check-bundle-chunks.mjs
  - package.json
  - README.md
  - test/**
seams:
  - "seam 1 — весь плагин через SDK testing host (test/support/engine-harness.ts, `harness.callRpc`, `harness.emitThreadEvent`, `harness.sdk.stub`, `harness.inspection.realtimeSignals`). Входы: orch_start_run / orch_spawn_role / orch_report / orch_transition, `thread.idle` / `thread.failed` через `settle(harness, threadId, kind)`, стаб `threads.events.list` (строки `thread/tokenUsage/updated` формы реального хоста, см. раздел «Источник usage»), правка артефакта `writeArtifact(role, content)` между попытками, `runService('orch-reconcile')`, `harness.lifecycle.reload`. Выходы: ответы RPC `orchListRuns`, `orchGetRun`, `orchGetArtifact`; `harness.inspection.realtimeSignals`; события журнала. Проверяется только видимое: шаги, вердикты, метаданные и содержимое артефактов попыток, доработки, время, usage (число или неизвестно), публикации realtime."
  - "seam 2 — панель Runs в UI через `@get-bb/plugin-sdk/testing/app` (jsdom, test/runs-panel.test.tsx): `loadPluginApp(() => import('../app'))`, `renderSlot(navPanel 'runs', { subPath }, { rpc, realtimeConnectionState })`, `emitRealtime`, `setRealtimeConnectionState`, запись вызовов `useBbNavigate`. Ответы RPC строятся настоящими обработчиками на seam 1 (test/runs-feed.test.ts собирает run в host и отдаёт его ответ панели как есть), а не вручную сочинёнными JSON. Проверяется видимый текст и количество строк: список, карточка, «unknown» вместо нуля, один ряд на шаг после повтора события, догон после reconnect и после повторного открытия."
  - "seam 3 — миграция БД (test/store.test.ts): строки старой формы (до новых колонок) остаются читаемыми после migrateEngine. Это единственный тест на таблицы, как в ORCH-4."
  - "Не проверяется тестами: внешний вид, вёрстка, реальные значения usage живого хоста и реальный realtime-канал. Закрывается ручным шагом Manager'а (раздел «Ручные проверки»): сверка чисел с `bb thread log <thread> --json`, скриншоты списка и карточки."
acceptance:
  - criterion: "Тест через testing host: RPC orchGetRun отдаёт шаги run'а с вердиктами, артефактами, доработками, временем и токенами."
    proof: "test/runs-rpc.test.ts › 'orchGetRun returns steps with verdicts, artifacts, reworks, times and tokens': implement-run: scout, planner, worker, reviewer (findings) → worker (rework) → reviewer ok; для каждого шага проверяются status, verdict (status + summary), artifact {path, sha256, bytes, availability: 'stored'}, startedAt/endedAt (endedAt ≥ startedAt), usage (стаб events.list + settle idle), settings {provider, model, reasoning} из снимка профиля; на уровне run — reworks [{loop: 'reviewer>worker', count: 1, max: 3}], usage-сумма, events в порядке id. Парный: 'orchListRuns lists runs newest first with task title, chain, state, status and usage totals'."
  - criterion: "Новое событие журнала публикуется в realtime."
    proof: "test/runs-realtime.test.ts › 'every journal event is published once': сценарий run → шаги → доработка → finish; `harness.inspection.realtimeSignals` содержит ровно по одному сигналу на строку orch_events (канал 'orch-runs', payload {runId, eventId, kind}), порядок и eventId совпадают с events из orchGetRun, повторов нет; 'a repeated thread.idle publishes nothing new' (usage не изменился → нет события и нет сигнала); 'usage_recorded is published when usage arrives'."
  - criterion: "Скриншот списка и карточки run'а приложен к тикету."
    proof: "Ручной шаг Manager'а после merge (раздел «Ручные проверки»): `bb plugin build .`, reload, browser-automation открывает /plugins/orchestrator/runs и карточку, скриншоты прикладываются к ORCH-9. Тестом не доказывается."
  - criterion: "Уточнить и использовать существующий orchGetRun. На фикстуре с повтором одной роли обе попытки имеют отдельные время, вердикт и ссылку на артефакт именно своей попытки; после записи второго work.md содержимое первого отчёта по-прежнему можно проверить; для старых run с одним путём показать ограничение доступной истории."
    proof: "test/runs-rpc.test.ts › 'two attempts of one role keep their own time, verdict and artifact': worker attempt 1 (work.md = A, verdict ok) → reviewer просит доработку → worker attempt 2 (work.md = B, другой summary); orchGetRun: два шага role 'worker', attempt 1 и 2, разные startedAt/endedAt/verdict.summary/artifact.sha256 (sha256(A) ≠ sha256(B)), одинаковый artifact.path; `orchGetArtifact({stepId: первый})` → text === A, второй → text === B, файл на диске = B (первый отчёт проверяем уже после перезаписи). 'a failed attempt has its own time and no artifact' (idle без report → шаг failed, artifact null, следующий шаг rework.reason содержит 'without a report'). 'a run from before snapshots shows the history limit': после обнуления `artifact_text`/`artifact_sha256` у шагов прямым SQL через `host.bb.storage.database()` для двух попыток worker с общим путём — первая 'overwritten', вторая 'path_only', `history.limited === true` с текстом; у свежего run limited false; orchGetArtifact старой попытки отвечает text null и availability. test/runs-panel.test.tsx › 'the card says that earlier attempts are not preserved'."
  - criterion: "Указать источник фактического input/output usage и единицу атрибуции (тред роли/попытка). Проверить через SDK host ненулевые значения, отсутствующие данные и повторную доставку. Отсутствие usage отображается как неизвестное. Эти же значения доступны retro и сравнению моделей."
    proof: "Источник и единица зафиксированы в разделе «Источник usage» (SDK: `bb.sdk.threads.events.list`, событие `thread/tokenUsage/updated`, поле `tokenUsage.total` — накопленные значения треда; единица — тред роли = одна попытка шага). test/usage.test.ts: 'non-zero usage lands on the attempt of the thread' (input 16, output 3249, cached 475103 → шаг и сумма run'а), 'usage arriving after the report is recorded on the reported step', 'no usage data is unknown, not zero' (events.list → [], ошибка SDK, строка неверной формы → usage null, сумма knownSteps 0, totals null; не записывается событие usage_recorded), 'real zeros are zeros' (total 0/0/0 → известное значение), 'a redelivered idle does not count twice' (два settle idle подряд и reconcile → то же число, одно событие usage_recorded), 'growing totals replace, they do not add' (100 → 250 = 250), 'attempts are attributed separately' (два треда worker: свои числа, сумма = их сумма), 'a long-lived watcher keeps refreshing on idle', 'reconcile backfills usage missed while the plugin was down'. Доступность retro и ORCH-13: те же значения лежат в `orch_steps` (input_tokens, output_tokens, cached_input_tokens, usage_at), агрегируются одной функцией `sumUsage` (engine/usage.ts), модель шага берётся из снимка профиля run'а (`settings`); test/runs-rpc.test.ts › 'usage and role settings are exposed per step for retro and model comparison'. test/runs-panel.test.tsx › 'unknown usage is shown as unknown, never as 0'."
  - criterion: "После потери realtime-соединения и повторного открытия карточка догоняет сохранённый журнал. Повтор события не удваивает шаг."
    proof: "test/runs-panel.test.tsx › 'the card catches up with the journal after a lost connection' (карточка открыта; setRealtimeConnectionState('reconnecting'); обработчик RPC начинает отдавать run с новыми шагами и событиями, сигналы не доставлены; setRealtimeConnectionState('connected') → новые шаги видны), '… after the card is opened again' (unmount, повторный renderSlot → полная сохранённая история), 'a repeated signal does not double a step' (emitRealtime одного и того же payload дважды и сигнал с уже виденным eventId → один ряд `step-<id>` на шаг, лишнего запроса нет для уже виденного eventId), 'a signal for an unseen event refreshes the card' и 'a signal for another run only refreshes the list'. Серверная сторона: test/runs-rpc.test.ts › 'a repeated orch_report or thread.idle does not add a step or an event'."
out_of_scope:
  - "Retro-метрики, ранжирование ролей и `/orchestrator-retro` (ORCH-10): здесь только значения usage и функция `sumUsage`, запроса метрик нет."
  - "Выбор моделей по A/B и сравнение моделей (ORCH-13): здесь только данные (usage + model/reasoning шага)."
  - "Деньги и тарифы: стоимость не считается и не показывается, только токены."
  - "Отмена, повтор, блок и любые действия над run'ами из UI: вкладка read-only."
  - "Рендер Markdown артефактов: текст показывается предформатированным."
  - "Курсорный догон `afterEventId` в RPC и пагинация списка (список ограничен 100 последними run'ами, карточка перечитывается целиком)."
  - "Смена `thread.idle`-логики settle, схемы вердиктов, Profiles.md, ролей, профилей и guard'ов переходов."
  - "Снимок артефакта шагов, закрытых движком (watcher при merge/blocked), и run'ов до миграции: восстановить содержимое перезаписанных файлов нельзя."
  - "Скриншоты и любые push, PR, GitHub."
---

# ORCH-9 — UI: вкладка Runs

Все команды — из корня worktree. Тесты, typecheck и сборка — через `~/.codex/shared/bin/heavy` (npm). Комментариев в коде нет. В worktree нет `node_modules`: первым шагом `~/.codex/shared/bin/heavy npm ci`. Git только локально.

## Что есть сейчас (проверено по коду)

- `orchGetRun({runId})` (engine/rpc.ts) отдаёт run, `steps` (id, role, threadId, attempt, status, verdict, artifactPath, startedAt, endedAt) и `events`. ORCH-3 завёл его «минимальным, ORCH-9 расширит». Списка run'ов нет. Единственный потребитель — тесты (`getRun` в test/support/engine-harness.ts).
- Шаг = один тред роли. `startStep` считает `attempt` как число прошлых шагов (run, role) плюс 1, включая failed. Каждый `orch_spawn_role` создаёт новый тред, поэтому «попытка = тред» уже верно. Исключение — долгоживущий watcher: один шаг и один тред на весь PR.
- Артефакт роли пишется в один путь `docs/orch/<KEY>/<artifact>` (work.md и т. д.); повторная попытка перезаписывает файл. В `orch_report` движок уже читает файл (`artifactText`, `files.read`) и проверяет непустоту, но в БД кладёт только путь. Файл в worktree не закоммичен (`docs/orch/**` исключён из scope-guard), так что git его не хранит.
- Колонки `orch_steps.input_tokens` и `output_tokens` созданы миграцией 3 и нигде не пишутся.
- Журнал: `store.recordEvent` — единственная точка записи `orch_events` (AUTOINCREMENT id, глобально возрастает). Каждое изменение состояния run/шага сопровождается событием (`run_started`, `step_started`, `step_reported`, `step_failed`, `step_closed`, `transition`, `rework_limit`, `run_finished`…): проверено по engine/tools.ts, finish.ts, block.ts, settle.ts, watch.ts.
- Доработки: таблица `orch_reworks (run_id, loop, count)`, ключи `from>to` и служебные `<role>:scope`, `<role>>` повторы после failed (`worker>worker`). В `orchGetRun` они не отдаются; причина доработки лежит в событии `transition` (`rework: true`, `loop`, `count`, `reason`) и `step_failed`.
- `thread.idle` / `thread.failed` обрабатываются в engine/events.ts только для шага со статусом `running`; после `orch_report` шаг уже `reported`, поэтому idle после отчёта сейчас игнорируется.
- UI: nav-панели в app.tsx (`inbox`, `profiles`, `tasks`); образец — components/profiles/ProfilesPanel.tsx (`useRpc`, загрузка в эффекте); в app.tsx уже есть `useRealtime`, `useRealtimeConnectionState`, `useBbNavigate` (`navigate.toThread`, `navigate.toPluginPanel('inbox', { subPath })`). Тесты панелей: test/profiles-panel.test.tsx (`loadPluginApp`, `renderSlot`).
- Нет `node_modules` в worktree; чанк-урок ORCH-8: хост 0.51 отбрасывает бандл, если имя чанка не проходит `^chunks/[A-Za-z0-9_-]+\.js$`. Проверки имён в репо нет (ORCH-8 пометил это как риск).

## Источник usage и единица атрибуции (проверено на реальных claude-code тредах)

- **Источник:** SDK, `bb.sdk.threads.events.list({ threadId, types: ['thread/tokenUsage/updated'], order: 'desc', limit: 1 })`. Строка: `data.tokenUsage.total` = накопленные за всю жизнь треда `{ inputTokens, outputTokens, cachedInputTokens, cacheReadInputTokens?, cacheWriteInputTokens?, reasoningOutputTokens, totalTokens }`, `data.tokenUsage.last` = последний ход. Хранится одна строка «последнее значение» на тред, не по строке на ход (у реального worker-треда с тремя ходами событие одно, `total` по всем трём). Событие появляется к концу хода (у ещё работающего треда его нет) — поэтому читать usage нужно после `thread.idle`/`thread.failed`, а не в момент `orch_report` (отчёт приходит посреди хода).
- **Что такое input.** У Claude `inputTokens` — только некэшированная часть (реальный пример: input 16, cachedInputTokens 475103, output 3249). Поэтому храним и показываем три числа: input (некэшированный), cached input, output. `totalTokens` не храним (= сумме).
- **Единица атрибуции:** тред роли = попытка шага (`orch_steps.thread_id`). Usage пишется в строку шага по `threadId`; сумма run'а = сумма известных шагов; повторная попытка роли — отдельный тред и отдельные числа.
- **Идемпотентность:** `total` накопленный, поэтому запись — «установить последнее значение», не «прибавить». Повторная доставка того же `thread.idle`, reconcile и backfill дают то же число; запись события `usage_recorded` (и realtime-сигнал) только при изменении значения.
- **Неизвестное:** `input_tokens`/`output_tokens`/`cached_input_tokens`/`usage_at` = NULL, пока значение не получено (события нет, провайдер не отдаёт usage, SDK упал, строка неверной формы). Настоящий ноль хранится как 0 (отличается от NULL). В RPC неизвестное — `usage: null`; в сумме run'а — `knownSteps`/`unknownSteps` и поля `null`, если известных шагов нет; в UI — «unknown» (при частичных данных — «N of M steps»).
- **Retro и ORCH-13:** данные — колонки `orch_steps` + `sumUsage(steps)` (engine/usage.ts) + модель шага из снимка профиля run'а (`settings`), без второго источника.

## Решения плана

1. **Снимок артефакта в БД при report.** В `orch_report`, после успешной проверки, `finishStep` получает `artifactText` (уже прочитан) и пишет `artifact_text`, `artifact_sha256`. Новый RPC `orchGetArtifact({ stepId })` отдаёт `{ stepId, path, sha256, text | null, availability }`; список шагов в `orchGetRun` несёт только метаданные (`artifact: { path, sha256, bytes, availability } | null`), чтобы ответ не раздувался. `availability`: `stored` (снимок есть), `path_only` (снимка нет: шаг до миграции или закрыт движком; это последний отчёт по пути), `overwritten` (снимка нет и более поздний шаг того же run с тем же путём перезаписал файл). Файлы в worktree не копируются: дополнительные файлы загрязнили бы diff и scope-guard.
2. **Ограничение для старых run'ов.** `history: { limited, note }` на уровне run: `limited = true`, если есть шаг `overwritten`; `note` называет роли и причину. Карточка показывает это текстом.
3. **Доработки.** `reworks: [{ loop, count, max }]` из `orch_reworks` (max — `maxRework` цепочки из снимка профиля run'а, null при нечитаемом снимке). У шага `rework: { loop, reason } | null`: причина выводится сканом событий по порядку (`transition` с `rework: true` или `step_failed` ставят «ожидающую» причину, следующий `step_started` этой роли и попытки её забирает, обычный `transition` сбрасывает).
4. **Список.** Новый `orchListRuns({ limit? })` (по умолчанию и максимум 100, новые первыми): `id, taskKey, taskTitle | null (best effort через tracker, ошибка → null), chain, state, status, createdAt, finishedAt, mergedAt, prUrl, managerThreadId, reworkTotal, usage`. Фильтров нет.
5. **Realtime.** `createRunStore(db, { onEvent })`; `recordEvent` после вставки вызывает `onEvent(runId, id, kind)`. В `registerEngine` хук публикует `bb.realtime.publish('orch-runs', { runId, eventId, kind })` в try/catch (публикация не должна ломать движок). Realtime эфемерный (без хранения, всем клиентам), поэтому сигнал — только инвалидация; состояние всегда перечитывается из БД RPC.
6. **Догон и «не удваивать».** Клиент (components/runs/useRunsFeed.ts): карточка хранит максимальный виденный `eventId` run'а; сигнал со своим `runId` и `eventId` ≤ виденного игнорируется, иначе — перечитывание `orchGetRun` (слияние запросов без таймеров: пока запрос идёт, повторные сигналы помечают «грязно», после ответа — один повторный запрос). Сигнал любого run'а обновляет список. Переход состояния соединения `reconnecting → connected` перечитывает список и карточку. Повторное открытие карточки (URL `/plugins/orchestrator/runs/<runId>`) читает сохранённое целиком. Ряды таймлайна ключуются по `step.id`, поэтому дубль не создаёт второй ряд.
7. **Вкладка.** `app.slots.navPanel({ id: 'runs', title: 'Runs', icon: 'Activity', path: 'runs', component: RunsPanel })` рядом с `profiles`. `subPath` пуст — список; иначе `subPath` — runId карточки (`navigate.toPluginPanel('runs', { subPath: runId })`, как inbox). Ссылки: на тред роли и Manager-тред — `navigate.toThread(threadId)`; PR — `UrlLink` с `run.prUrl`.
8. **Размер и бандл.** Новые зависимости не добавляются, динамических `import()` нет; значит новых чанков нет. Автоматическая проверка имён чанков после сборки — по решению Manager'а (открытый вопрос 4 из ответа planner'а: добавлять ли проверку, хотя зависимостей и `import()` нет), шаг 7.

## Шаги (TDD; после каждого шага адресный прогон и коммит)

### Шаг 0. База
- `~/.codex/shared/bin/heavy npm ci`; `~/.codex/shared/bin/heavy npx vitest run test/chains.test.ts test/reports.test.ts test/store.test.ts` — зелёные до правок.

### Шаг 1. Снимок артефакта каждой попытки (RED → GREEN)
- RED: `test/runs-rpc.test.ts` — 'two attempts of one role keep their own time, verdict and artifact', 'a failed attempt has its own time and no artifact', 'a repeated orch_report or thread.idle does not add a step or an event', 'a run from before snapshots shows the history limit' (шаблон: `startRun(harness, 'implement')`, `driveToWorker`, `reportRole`, `transition(…, 'reviewer')`, отчёт reviewer с `findings`, `transition(…, 'worker', reason)`, `writeArtifact('worker', B)`). Дополнить `getRun` helper не нужно (возвращает `any`). Падают: `artifact`, `orchGetArtifact` нет.
- RED (seam 3): test/store.test.ts › 'steps created before the snapshot columns stay readable after migration' (по образцу существующих: версии 1..N вручную, вставка шага, `migrateEngine`, чтение через `createRunStore`).
- GREEN: engine/store/migrations.ts — добавить в конец `ENGINE_MIGRATIONS` (append-only): `ALTER TABLE orch_steps ADD COLUMN artifact_text TEXT`, `… artifact_sha256 TEXT`, `… cached_input_tokens INTEGER`, `… usage_at INTEGER`. engine/store/runs.ts — `StepRow` получает четыре новых поля; `finishStep(stepId, verdict, artifactPath, artifact?: { text: string; sha256: string })`; `getStep(stepId)`. engine/tools.ts — в `orch_report` передать `{ text: artifactText, sha256: sha256(artifactText) }` (функция `sha256` уже импортируется из ./scope). engine/run-view.ts — `artifactView(step, siblings)` (stored / path_only / overwritten) и `historyOf(steps)`. engine/rpc.ts — расширить `orchGetRun` (поля шага `artifact`, run `history`, `taskTitle`) и добавить `orchGetArtifact`. Старые поля ответа (`artifactPath` и прочие) не убираются.
- Проверка: `~/.codex/shared/bin/heavy npx vitest run test/runs-rpc.test.ts test/store.test.ts test/reports.test.ts`.
- Коммит: `feat: keep a snapshot of each attempt's artifact`.

### Шаг 2. Usage шага: источник, идемпотентность, неизвестное (RED → GREEN)
- RED: `test/usage.test.ts` — все тесты acceptance 5 (стаб строки: `harness.sdk.stub('threads.events.list', ({ threadId }) => rows[threadId] ?? [])`, строка `{ id, scope: { kind: 'turn', turnId: 't' }, threadId, seq, createdAt, type: 'thread/tokenUsage/updated', data: { tokenUsage: { total: { inputTokens: 16, outputTokens: 3249, cachedInputTokens: 475103, … }, last: {…}, modelContextWindow: 1000000 } } }`, форма взята с реального хоста). Падают: usage нигде не пишется.
- GREEN: engine/usage.ts — `readThreadUsage(bb, threadId)` (zod на `data.tokenUsage.total`: три неотрицательных целых; иначе `null`; любое исключение SDK → `null`), `collectUsage(context, threadId)` (шаг `store.stepByThread(threadId)`, нет шага/нет значения → выход; `store.setStepUsage` возвращает «изменилось»; при изменении `recordEvent('usage_recorded', { stepId, role, attempt, inputTokens, outputTokens, cachedInputTokens })`), `sumUsage(rows)` → `{ inputTokens, outputTokens, cachedInputTokens, knownSteps, unknownSteps }` (поля `null`, если `knownSteps` = 0). engine/store/runs.ts — `setStepUsage(stepId, usage)` (UPDATE input/output/cached/usage_at; сравнение со старым значением в одном запросе `WHERE … IS NOT`). engine/events.ts — в `handle` после `settleStep` (и когда шаг не `running`) вызвать `collectUsage` для `thread.idle` и `thread.failed`; долгоживущий watcher не закрывается, usage обновляется на каждом idle. engine/reconcile.ts — после сверки running-шагов `backfillUsage`: до 100 последних шагов с `usage_at IS NULL` и статусом не `running`, по одному `collectUsage` (ошибки глотаются). engine/rpc.ts — шаг `usage: { inputTokens, outputTokens, cachedInputTokens, readAt } | null`, `settings` из `profilesOfRun`; run `usage` из `sumUsage`.
- Проверка: `~/.codex/shared/bin/heavy npx vitest run test/usage.test.ts test/failures.test.ts test/reconcile.test.ts test/pr-watch.test.ts` (существующие тесты не стабят `threads.events.list`: вызов без стаба бросает, `readThreadUsage` его глотает; убедиться, что последовательности событий в старых тестах не изменились).
- Коммит: `feat: record role thread token usage per attempt`.

### Шаг 3. Доработки, список, карточка (RED → GREEN)
- RED: в test/runs-rpc.test.ts: 'orchGetRun returns steps with verdicts, artifacts, reworks, times and tokens', 'orchListRuns lists runs newest first with task title, chain, state, status and usage totals', 'usage and role settings are exposed per step for retro and model comparison'. Падают: `reworks`, `rework`, `orchListRuns` нет.
- GREEN: engine/store/runs.ts — `listReworks(runId)`, `listRuns(limit)`. engine/run-view.ts — `buildRunView({ run, steps, events, reworks, profiles, title })` (чистая функция, собирает DTO: шаги, `rework` по скану событий, `reworks` с `max`, `history`, `usage`); engine/rpc.ts — `orchGetRun` и `orchListRuns` строят ответ только через неё; `taskTitle` через `findTask` (`context.ts`), ошибка → null. Контракт Zod расширяется, старые поля сохранены.
- Проверка: `~/.codex/shared/bin/heavy npx vitest run test/runs-rpc.test.ts`.
- Коммит: `feat: run list and run card data in the run RPC`.

### Шаг 4. Realtime (RED → GREEN)
- RED: `test/runs-realtime.test.ts` — тесты acceptance 2.
- GREEN: engine/store/runs.ts — `createRunStore(db, options?: { onEvent? })`, `recordEvent` вызывает `onEvent(runId, id, kind)` после вставки (id берётся из `lastInsertRowid`); engine/index.ts — `createRunStore(db, { onEvent })` с публикацией `bb.realtime.publish('orch-runs', { runId, eventId, kind })` в try/catch. Существующие вызовы `createRunStore(db)` без второго аргумента работают без изменений.
- Проверка: `~/.codex/shared/bin/heavy npx vitest run test/runs-realtime.test.ts test/store.test.ts`.
- Коммит: `feat: publish journal events to realtime`.

### Шаг 5. Вкладка Runs (RED → GREEN)
- Конфигурация vitest уже запускает `test/**/*.test.tsx` (ORCH-8).
- RED: `test/runs-panel.test.tsx` (`// @vitest-environment jsdom`; данные — ответы настоящего host из `test/runs-feed.test.ts`/общий helper, не ручной JSON): 'registers a Runs nav panel next to Profiles' (id `runs`, path `runs`, рядом `inbox`, `profiles`, `tasks`); 'the list shows task, chain, state, status and tokens'; 'unknown usage is shown as unknown, never as 0' (в т. ч. «N of M steps» при частичных данных); 'the card shows a timeline row per step with thread link, verdict, artifact, time and tokens' (клик по ссылке записывается в navigate: `toThread(threadId)`); 'two attempts of a role are two rows with their own artifacts' (кнопка «show artifact» вызывает `orchGetArtifact` нужного шага); 'the card shows reworks with their reason'; 'the card shows the PR link'; 'the card says that earlier attempts are not preserved'; тесты догона и дубля из acceptance 6.
- GREEN: components/runs/RunsPanel.tsx (по `subPath`: список или карточка), components/runs/RunList.tsx, components/runs/RunCard.tsx, components/runs/useRunsFeed.ts (загрузка, `useRealtime('orch-runs', …)`, `useRealtimeConnectionState`, правило виденного eventId, слияние запросов без таймеров), components/runs/format.ts (длительность, числа токенов, «unknown»). app.tsx — `app.slots.navPanel({ id: 'runs', … })` после `profiles`. Стили — существующие классы Tailwind и vendored ui-компоненты (как ProfilesPanel); тексты на английском.
- Проверка: `~/.codex/shared/bin/heavy npx vitest run test/runs-panel.test.tsx test/profiles-panel.test.tsx`.
- Коммит: `feat: Runs tab with list, run card and live updates`.

### Шаг 6. Документация и гейты
- README.md: раздел «Runs»: что показывает вкладка, источник usage (`thread/tokenUsage/updated`, `total`, единица — тред роли), смысл «unknown», что снимки артефактов хранятся с этой версии, ограничение для старых run'ов, канал realtime `orch-runs`, откуда retro и сравнение моделей берут usage.
- Гейты: `~/.codex/shared/bin/heavy npm test` (весь набор по решению эпика), `~/.codex/shared/bin/heavy npm run typecheck`, `bb plugin build .` — все 0.
- Коммит: `docs: Runs tab, usage source and artifact snapshots`.

### Шаг 7. Проверка имён чанков после сборки (выполняется только если Manager подтвердил вопрос 4)
- RED: `test/bundle-chunks.test.ts` на чистой функции `invalidChunkNames(meta)` (синтетические meta, включая имя `chunks/mermaid.core-HTYMODKH.js` из ORCH-8: оно невалидно, `chunks/mermaid-core-HTYMODKH.js` валидно).
- GREEN: `scripts/check-bundle-chunks.mjs` (экспортирует `invalidChunkNames`, при запуске читает `dist/app.meta.json` и выходит с кодом 1 со списком плохих имён по регулярке `^chunks/[A-Za-z0-9_-]+\.js$`); `package.json` — скрипт `"check:bundle": "node scripts/check-bundle-chunks.mjs"`. Гейт: `bb plugin build . && ~/.codex/shared/bin/heavy npm run check:bundle` → 0.
- Коммит: `test: fail when a build chunk name is rejected by the host`.

## Ручные проверки (Manager после merge, не worker)

1. `bb plugin build .`, `bb plugin reload orchestrator`, `app.bundle` отдаётся (не `null`), все панели доступны.
2. Живой run (любая безвредная research/implement-задача): после `thread.idle` роли на карточке появляются числа; сверить с `bb thread log <thread> --json` (`thread/tokenUsage/updated` → `data.tokenUsage.total`: input, cached, output); тред без события показывается как unknown. Это единственная проверка реальных значений usage живого хоста.
3. Realtime вживую: открыть карточку идущего run'а, шаг появляется без ручного refresh; закрыть сеть/перезагрузить страницу — карточка показывает сохранённый журнал.
4. Скриншоты списка и карточки (browser-automation, /plugins/orchestrator/runs и /plugins/orchestrator/runs/<runId>) — приложить к ORCH-9.

## Проверка на самопротиворечия

- Scope: `engine/tools.ts` меняется только вызовом `finishStep` со снимком (поведение отчёта, guard'ы и тексты отказов не меняются); `engine/events.ts` и `reconcile.ts` только добавляют `collectUsage`/`backfillUsage` и не меняют `settleStep`. Scope-guard исключает `docs/orch/<KEY>/<артефакт роли>`, поэтому plan.md и отчёты не мешают.
- «Не меняет существующее поведение»: старые поля `orchGetRun` сохранены; существующие тесты не стабят `threads.events.list`, а `readThreadUsage` глотает ошибку без записи события, поэтому их ожидания по журналу не меняются.
- Usage из `thread.idle`, а не из `orch_report`: отчёт приходит посреди хода, итоговое событие треда появляется к концу хода (проверено на реальных тредах). Поэтому шаг `reported` получает usage позже, это покрыто тестом 'usage arriving after the report…'.
- Атрибуция «тред = попытка» согласована с долгоживущим watcher'ом: один тред, один шаг, накопленное значение перезаписывается.
- «Повтор не удваивает шаг» держится на трёх уровнях: сервер (guard'ы ORCH-4 и запись usage «установить», событие только при изменении), сигнал (виденный eventId игнорируется) и ключ ряда `step.id`.
- Шаг 7 и пункты `scripts/**`, `package.json` в scope зависят от вопроса 4; без согласия worker их не трогает (записи в scope тогда остаются неиспользованными).
- Один активный writer: worker; ни push, ни PR.
