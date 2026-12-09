---
ticket: ORCH-3
epic: ORCH-1
base: ticket/orch-3
scope:
  - package.json
  - package-lock.json
  - tsconfig.json
  - server.ts
  - engine/**
  - roles/**
  - profiles/**
  - skills/**
  - test/**
seams:
  - "seam 2 — загрузчик профилей (пишется первым): test/profiles.test.ts + фикстуры test/fixtures/profiles/**. Вход: каталог с roles/*.md и profiles/Profiles.md (любой подкаталог репо плагина; версия = HEAD репо). Выход: loadProfiles(root) → { ok: true, roles, chains, version } | { ok: false, errors }. Покрывает разбор frontmatter роли, разбор цепочек, тело роли как промпт, ошибки (unknown state, missing role, нет max_rework, verdict без summary), версию (git SHA, ошибка вне git), поставляемые roles/ и profiles/."
  - "seam 1 — весь плагин через SDK testing host: test/engine.test.ts активирует корневой server.ts через createFakePluginHost({ pluginId: 'orchestrator', agentSkillIds: ['orchestrator'], sdk: {…стабы…} }). Входы: harness.runCli(['start', …]), harness.callAgentTool('orch_*', …, { threadId, projectId }), harness.resolveAgentConfiguration(…), реальный трекер через runCli(['task', …]). Выходы: harness.inspection.sdk.callsTo('threads.spawn' | 'threads.send' | 'environments.experimental_create'), комментарии и статус задачи через callRpc('listComments' | 'getTaskByKey'), состояние run через callRpc('orchGetRun'), результаты tools. Стабы: threads.spawn, threads.send, environments.experimental_create, environments.get, files.read."
  - "регрессия ORCH-12/ORCH-2: test/manifest.test.ts и test/plugin-activation.test.ts правятся только в тех ассертах, которые прямо противоречат ORCH-3 (шаг 4); no-graph-studio.test.ts, tracker.test.ts и 30 апстрим-тестов трекера не трогаются и остаются зелёными."
acceptance:
  - criterion: "Загрузчик: тесты на разбор frontmatter роли, на разбор цепочек, на тело роли как промпт и на ошибки (неизвестное состояние, отсутствующая роль, нет max_rework)."
    proof: "test/profiles.test.ts: 'parses role frontmatter into RoleDef', 'parses Profiles.md chains', 'keeps role body as prompt text', 'rejects transition to unknown state', 'rejects chain referencing missing role', 'rejects missing max_rework'. До шага 2 красные (модуля нет), после зелёные."
  - criterion: "Через testing host: спавн scout получает настройки роли, родителя-Manager и окружение worktree задачи."
    proof: "test/engine.test.ts › 'spawn_role starts scout with role settings under the Manager in the task worktree': args threads.spawn содержат providerId/model/reasoningLevel из loadProfiles(root).roles.get('scout'), parentThreadId = тред Manager'а, environment { type: 'reuse', environmentId } из environments.experimental_create, parentNotifications 'off', pluginMetadata { role: 'scout', runId }. Значения моделей в тесте не хардкодятся (ORCH-13 их заменит)."
  - criterion: "Через testing host: report проходит валидацию схемы, на задаче появляется комментарий, Manager получает сообщение с вердиктом."
    proof: "test/engine.test.ts › 'report posts the summary on the task and messages the Manager': listComments задачи содержит summary; threads.send адресован Manager'у и содержит status и summary. › 'report with an invalid verdict is refused and leaves no trace': isError, нет комментария, нет send, шаг остаётся running. › 'report without the artifact file is refused'."
  - criterion: "Run хранит версию профиля, с которой стартовал."
    proof: "test/engine.test.ts › 'run keeps the profile version it started with': callRpc('orchGetRun').profileVersion === `git rev-parse HEAD` (execFileSync в тесте)."
  - criterion: "В репо плагина лежат роли manager и scout и Profiles.md с цепочкой research, загрузчик принимает их без ошибок."
    proof: "test/profiles.test.ts › 'shipped profiles load without errors': loadProfiles(корень репо) → ok, роли manager и scout, цепочка research, состояния цепочки = ['scout', 'done', 'blocked'], manager не входит в цепочки."
  - criterion: "Ручной прогон: /orchestrator на research-задаче доходит до in_review с артефактом."
    proof: "Не автоматизируется. Делает Manager после установки (раздел «Ручной прогон»): задача OR-n в проекте Orchestrator трекера плагина; результат — статус in_review, комментарий scout'а на задаче, research.md в worktree. Вывод и ссылки приложить к тикету."
out_of_scope:
  - "ORCH-4: роли planner/worker/reviewer, остальные цепочки; полный guard переходов (отклонённый переход как событие transition_rejected, подсчёт доработок, blocked + карточка Needs you); обработчики thread.idle/thread.failed без report; тесты на дубль report и чужой report (в ORCH-3 их проверки есть как следствие поиска шага по треду, но отдельных тестов и событий нет)."
  - "ORCH-5: scope guard, plan.md; исключение docs/orch/<ключ>/** из проверки scope (там лежит research.md)."
  - "ORCH-6: shipper, watcher, PR, merge time, уборка worktree после завершения run."
  - "ORCH-7: триаж, grill, режим эпика, свободный текст в качестве входа /orchestrator; здесь /orchestrator принимает только ключ задачи трекера плагина."
  - "ORCH-8/ORCH-9: вкладки «Профили» и «Runs»; RPC orchGetRun — минимальный read-only для теста, UI на него не опирается. Отказ в новых run при битых профилях как отдельная фича и закрепление in-flight run на своей версии профиля (истории 39 и 40) — тоже сюда или в ORCH-4, решает Manager."
  - "ORCH-10: metrics-запрос и retro. Колонки токенов в steps создаются, но не заполняются."
  - "ORCH-13: выбор моделей и reasoning по A/B; проверка полноты полей профиля; per-role JSON-schema параметров orch_report."
  - "Авто-создание проекта Orchestrator/OR в трекере: проект создаётся командой вручную (ручной прогон)."
  - "Правки трекера (tracker/**), доски, app.tsx, builtin tasks и command-center; mentions и thread-таб трекера."
  - "push, PR, GitHub."
---

# ORCH-3 — Tracer bullet: research run end-to-end

## Проверено planner'ом

- **SDK 0.6.240** (типы: `node_modules/@get-bb/plugin-sdk/bundled-types/bb-plugin-sdk*.d.ts` в основном чекауте `~/Desktop/dev/bb-plugin-orchestrator`; в этом worktree `node_modules` нет, нужен `npm ci`).
  - Tools: `bb.agents.registerTool({ name, description, parameters: zod, execute(params, { threadId, projectId, signal }) })`. Без `bb.agents.configure` все tools и manifest-skills плагина получает **каждый** тред.
  - `bb.agents.configure(ctx => ({ tools, skills, instructions? }))`: синхронный, один на плагин, на старте треда/хода. В `ctx` есть `pluginMetadata` (метаданные треда под id плагина; их может писать кто угодно, это не авторизация), `thread`, `project`, `environment`.
  - `bb.sdk.threads.spawn({ projectId, parentThreadId, environment, providerId, model, reasoningLevel, title, prompt, pluginMetadata, parentNotifications })`; `environment: { type: 'reuse', environmentId }` подключает к готовому окружению; `pluginMetadata` при spawn атомарно привязывает тред к плагину и виден `configure` на его старте.
  - `bb.sdk.environments.experimental_create({ projectId, name?, hold: 'user', wait: true })` создаёт окружение (по умолчанию провайдер Worktree) до появления треда; `hold: 'user'` позволяет тредам присоединяться (`hold: 'plugin'` — нет). Возвращает `Environment` (id, path, branchName, hostId). API помечен experimental.
  - `bb.sdk.environments.get({ environmentId })`, `bb.sdk.files.read({ hostId, path, rootPath })`, `bb.sdk.threads.send({ threadId, mode: 'auto', input: [{ type: 'text', text, mentions: [] }] })` (форма вызова уже есть в `server.ts`).
  - CLI-контекст: `PluginCliContext { threadId?, projectId?, cwd? }`.
  - Скилл плагина = каталог из `bb.skills` в manifest (`["skills"]`, как у command-center) + `SKILL.md` с frontmatter `name`; слэш-команда `/<name>` в композере универсальна для всех провайдеров.
  - Testing host: `callAgentTool`, `resolveAgentConfiguration` (нужна опция `agentSkillIds`), `emitThreadEvent`, `runCli(argv, ctx)`, `inspection.sdk.callsTo(path)`, `sdk` overrides. Вызов `bb.sdk.*` без стаба бросает ошибку с именем пути.
- **БД.** `bb.storage.migrate(db, statements)` хранит индекс оператора как id миграции; доска уже занимает индексы 0..N одним списком. Второй вызов `migrate` из движка с индекса 0 конфликтует («rejects changed or reused indexes»). Поэтому движок ведёт собственную таблицу версий (по образцу `schema_version` трекера), `bb.storage.migrate` не вызывает.
- **Таблицы без пересечений.** Доска: `items`, `requests`, `request_comments`, `card_workers`, `archived_cards`, `notify_state`. Трекер: `tasks`, `projects`, `folders`, `labels`, `task_labels`, `task_threads`, `comments`, `attachments`, `presets`, `task_key_aliases`, `task_list_revision`, `schema_version`. Движок: только с префиксом `orch_` (`orch_schema_version`, `orch_managers`, `orch_runs`, `orch_steps`, `orch_events`). У трекера включён `PRAGMA foreign_keys = ON` на общем соединении, поэтому внешние ключи движка допустимы, но нужен только `orch_steps.run_id → orch_runs.id` и `orch_events.run_id → orch_runs.id`.
- **Guard ORCH-12** (`test/no-graph-studio.test.ts`) сканирует `*.ts/*.tsx`, `package.json` и `skills/**`: слова `handoff`, `graph studio`, `chief_*` в коде и SKILL.md запрещены.
- **Трекер** (`tracker.call(method, input)` из `registerTracker`): `getTaskByKey { taskKey }` → `{ task: { id, key, title, description, status } | null }`; `createComment { taskId, body, notify }`; `updateTask { taskId, status, authorName }`; `listComments { taskId }`. Статусы включают `in_review`.
- `tsconfig.json` перечисляет `include` явно: `engine` нужно добавить. `vitest.config.ts` включает `test/**/*.test.ts`, менять не нужно, поэтому все новые тесты лежат в `test/`.

## Решения

1. **Раскладка.**
   - `engine/profiles/{schema,load,root}.ts` — загрузчик (seam 2).
   - `engine/store/{migrations,runs}.ts` — хранилище.
   - `engine/{brief,tools,start,rpc,index}.ts` — движок; `index.ts` экспортирует `registerEngine(bb, { tracker })`.
   - `roles/{manager,scout}.md`, `profiles/Profiles.md`, `skills/orchestrator/SKILL.md`.
   - `server.ts`: вызов `registerEngine`, команда CLI `start`, маршрутизация `argv[0] === "start"`.
   - Никаких комментариев в коде (решение эпика).

2. **Формат роли `roles/<id>.md`.** Имя файла без `.md` = id роли. YAML frontmatter + тело (тело = промпт роли, как есть, без обрезки внутри; крайние пустые строки отрезаются).

   ```yaml
   ---
   provider: claude-code
   model: claude-sonnet-5-5
   reasoning: medium
   skills: []
   writes: false
   artifact: research.md
   verdict:
     status: [ok, not_reproducible]
     fields:
       summary: { type: string }
       open_questions: { type: "string[]", required: false }
   ---
   ```

   - `provider`, `model`, `reasoning` (`low|medium|high`) — обязательны; `skills` — массив строк (по умолчанию `[]`); `writes` — boolean (по умолчанию `false`).
   - `artifact` и `verdict` необязательны в схеме (у manager их нет), но роль, на которую ссылается цепочка, обязана иметь оба; иначе ошибка `role "<id>" has no verdict schema` / `no artifact`.
   - `verdict.status` — непустой список строк; `verdict.fields` — карта `имя → { type: string|number|boolean|"string[]", required?: boolean (по умолчанию true) }`. Обязательно поле `summary` типа `string` с `required` не `false` (оно уходит комментарием на задачу). Загрузчик компилирует схему в `z.strictObject({ status: z.enum(...), ...fields })`.
   - **Модели временные**, YAML-комментарий рядом с `model` в обоих файлах: `# temporary until ORCH-13`. Значения: `manager` = claude-code / claude-opus-5-5 / medium; `scout` = claude-code / claude-sonnet-5-5 / medium. Решение пользователя 2026-12-09; матрица спеки ORCH-1 не используется.
   - `RoleDef = { id, providerId, model, reasoningLevel, skills, writes, artifact: string | null, verdictSpec: VerdictSpec | null, verdict: z.ZodType | null, body }`. Spec-объект нужен брифу (перечень статусов и полей).

3. **Формат `profiles/Profiles.md`.** Frontmatter — машинная часть, тело — человеческая документация формата и цепочек.

   ```yaml
   ---
   chains:
     research:
       initial: scout
       states: [scout, done, blocked]
       terminals: [done, blocked]
       max_rework: 3
       transitions:
         scout: [done, blocked]
   ---
   ```

   - `ChainDef = { id, initial, states, terminals, transitions, maxRework }`.
   - Правила загрузчика (каждая нарушенная даёт строку в `errors`, ошибки копятся, а не обрываются на первой): `max_rework` целое ≥ 0 и обязательно (`chain "research": max_rework is required`); `initial ∈ states`; `terminals ⊆ states`; ключи и цели `transitions` ∈ `states` (`chain "research": unknown state "x" in transitions`); каждое нетерминальное состояние — файл роли (`chain "research": missing role "scout"`); роль в цепочке имеет `verdict` и `artifact`.
   - Ошибки роли и файла: `roles/<file>: <сообщение>`; отсутствие `roles/` или `Profiles.md` — одна ошибка с путём; битый YAML — ошибка с именем файла.
   - Для ORCH-3 `transitions` используются только так: `orch_spawn_role` допускает роль `== run.state` (на старте `initial`), `orch_finish` допускает цель из `transitions[run.state]`. Остальной guard — ORCH-4.

4. **Версия профиля = git SHA репо плагина.**
   - `loadProfiles(root)` сам вызывает `git -C <root> rev-parse HEAD` (`execFileSync`); `version` = полный SHA. Вне git-репо или без git — ошибка в `errors` (`profile version unavailable: …`), новые run отказываются.
   - **Рантайм установленного path-плагина:** `pluginRoot()` в `engine/profiles/root.ts` идёт вверх от `import.meta.url` до первого каталога с `package.json`, где `name === "bb-plugin-orchestrator"`. Для path-плагина это чекаут (в том числе из `dist/server.js`, потому что `dist/` лежит внутри чекаута). Если установленный бандл окажется вне чекаута, роли не найдутся и `start` ответит ошибкой загрузки — это проверяет ручной прогон (проверка 7).
   - **В тестах:** каталог `test/fixtures/profiles/<case>/` лежит внутри репо, поэтому `git -C <fixture> rev-parse HEAD` даёт тот же HEAD репо; ожидаемое значение в тестах — `execFileSync('git', ['rev-parse', 'HEAD'])`. Для ветки «вне git» тест копирует фикстуру в `mkdtemp` под `os.tmpdir()`. Реальный git, стабов нет.
   - Неучтённые коммитом правки roles/ и Profiles.md версию не меняют (спека: версия = SHA). Это ограничение, не фича; ретро/A-B ведут правки коммитами.

5. **Как стартует `/orchestrator <ключ>`.**
   - Skill `skills/orchestrator/SKILL.md` (`name: orchestrator`; manifest `bb.skills: ["skills"]`). Тело: выполнить `bb orchestrator start <аргумент>` и сообщить ссылку на тред Manager'а; ничего больше не делать.
   - CLI `bb orchestrator start <TASK-KEY>`: проверяет формат ключа (`^[A-Z][A-Z0-9]*-\d+$`; иначе exit 1 «free text and epics arrive with ORCH-7»), `ctx.projectId` (иначе exit 1), загрузку профилей, наличие задачи в трекере плагина (`getTaskByKey`), роль `manager`. Затем `threads.spawn({ projectId: ctx.projectId, parentThreadId: ctx.threadId, title: "Manager · <KEY>", providerId/model/reasoningLevel из manager.md, environment: { type: "project-default" }, prompt: <тело manager.md + ключ задачи + путь вызова tools>, pluginMetadata: { role: "manager", taskKey } })` и записывает тред в `orch_managers(thread_id, project_id, task_key, created_at)`. Вывод: `@thread:<id>` и JSON.
   - Причина запуска через CLI, а не «усыновления» набранного треда: провайдер/модель/reasoning Manager'а должны браться из `manager.md`, а у уже идущего треда их не сменить. Тред, в котором набрана команда, остаётся тонким лаунчером и родителем Manager'а.
   - Запуск `/orchestrator` разрешает push и PR (спека); для research-цепочки это не используется, формулировка уходит в `manager.md` в ORCH-7.

6. **Кому выдаются tools (`bb.agents.configure`).** Регистрируются `orch_start_run`, `orch_spawn_role`, `orch_finish`, `orch_report`; `configure` выбирает по `ctx.pluginMetadata.role`:

   | Тред | tools | skills |
   |---|---|---|
   | `role === "manager"` | `orch_start_run`, `orch_spawn_role`, `orch_finish` | — |
   | любая другая строка `role` (scout …) | `orch_report` | — |
   | без метаданных плагина (все остальные) | — | `orchestrator` |

   - Метаданные задают только **видимость**. Авторизация — в каждом tool по хранилищу: Manager = тред из `orch_managers` (для `orch_start_run`) или `orch_runs.manager_thread_id` (для `orch_spawn_role`/`orch_finish`); `orch_report` — только тред с шагом `running`. Подделка метаданных открывает tool, но вызов отклоняется.
   - `orch_*` уникальны между плагинами; рабочие command-center и tasks tools не регистрируют.
   - Риск гонки: запись в `orch_managers` делается после возврата `spawn`; первый tool-вызов Manager'а идёт после хода модели, то есть заведомо позже. Проверяет ручной прогон.

7. **Tools (parameters — zod; результат — JSON-строка, ошибка — `{ content: [text], isError: true }`).**
   - `orch_start_run({ taskKey, chain })` — только Manager из `orch_managers` и только для его `task_key`: профили загружены (иначе ошибки в тексте), `chain` существует, задача есть в трекере, активного run по этой задаче нет. Создаёт окружение `environments.experimental_create({ projectId: manager.project_id, name: "orch/<taskKey>", hold: "user", wait: true })`, затем run (`state = chain.initial`, `profile_version = version`, `worktree_env_id`, `project_id`), события `worktree_created { environmentId, branchName }` и `run_started`. Возвращает `{ runId, taskKey, chain, state, profileVersion, worktree: { environmentId, path, branchName } }`.
   - `orch_spawn_role({ runId, role })` — вызывает Manager этого run; `role === run.state`, шагов `running` нет, `role` не `manager` (иначе ошибка с перечнем допустимого, spawn не вызывается). `threads.spawn({ projectId: run.project_id, parentThreadId: run.manager_thread_id, environment: { type: "reuse", environmentId: run.worktree_env_id }, providerId, model, reasoningLevel, title: "<KEY> · <role>", prompt: buildBrief(...), parentNotifications: "off", pluginMetadata: { role, runId } })`; шаг `startStep` (attempt = число прошлых шагов роли + 1) и событие `step_started`.
   - `parentNotifications: "off"`: единственный канал handoff роли — `orch_report`; автоматический финальный ответ саб-треда не должен дублировать его Manager'у. Проверяется ручным прогоном.
   - `orch_report({ verdict })` — вызывает тред шага `running` (`runByThread`). Порядок: (1) схема роли, `verdict` разбирается `RoleDef.verdict`; при ошибке — `isError` с перечнем проблем, событие `report_invalid`, шаг остаётся `running`; (2) артефакт: путь `docs/orch/<taskKey>/<role.artifact>` в worktree (путь окружения берётся из `environments.get`, чтение через `files.read`), файл должен существовать и быть непустым, иначе `isError` «write the file and call orch_report again», шаг остаётся `running`; (3) `finishStep(verdict, artifactPath)` + событие `step_reported`; (4) комментарий на задаче через трекер плагина: `**<role> · attempt <n> · <status>**\n\n<summary>\n\nArtifact: docs/orch/<KEY>/<artifact> (branch <branch>)`; (5) `threads.send` Manager'у: `[orchestrator] <KEY> · <role> reported <status>\n<summary>\nArtifact: …\nAllowed next: <transitions[run.state]>`. Сбой комментария или send после шага (3) не откатывает шаг: пишется событие `comment_failed` / `manager_notify_failed`, текст ошибки возвращается роли. Путь артефакта фиксирован плагином, поэтому `artifactPath` во входе нет (отклонение от чернового плана, не от тикета).
   - `orch_finish({ runId, status: "done" | "blocked", reason? })` — вызывает Manager этого run; шагов `running` нет; `status ∈ transitions[run.state]`; `blocked` требует `reason`. `done` ставит run `status = done`, `finished_at`, и через трекер задачу в `in_review` (`updateTask { status: "in_review", authorName: "Orchestrator" }`); `blocked` ставит run `blocked` и пишет `reason` комментарием на задачу (карточка Needs you — ORCH-4). Событие `run_finished`.
   - Окружение после `orch_finish` не удаляется (hold `user`): артефакт остаётся в worktree до ручной уборки или ORCH-6.

8. **Бриф роли (`engine/brief.ts`, чистая функция).** Разделы: тело роли; `## Task` (ключ, заголовок, описание из трекера); `## Worktree` (путь, ветка); `## Artifact` (точный путь `docs/orch/<KEY>/<artifact>`); `## Finish` — «заверши вызовом `orch_report`», список статусов и полей из `verdictSpec` с типами и обязательностью. Ссылки на прошлые артефакты и причина отката — ORCH-4.

9. **Хранилище.** `engine/store/migrations.ts` применяет список операторов в одной транзакции, версия каждого — строка в `orch_schema_version(version INTEGER PRIMARY KEY, applied_at TEXT)`, по образцу `tracker/db/schema.ts` (`CREATE TABLE IF NOT EXISTS`, дописывать в конец).
   - `orch_managers(thread_id PK, project_id, task_key, created_at)` — добавка к спеке: без неё Manager неотличим до `orch_start_run`.
   - `orch_runs(id PK, task_key, chain, state, status CHECK IN ('active','blocked','done','failed'), manager_thread_id, worktree_env_id, project_id, profile_version, pr_url NULL, merged_at NULL, created_at, finished_at NULL)` — `project_id` добавка к спеке: он нужен для spawn.
   - `orch_steps(id PK, run_id FK, role, thread_id, attempt, status CHECK IN ('running','reported','failed'), verdict_json NULL, artifact_path NULL, started_at, ended_at NULL, input_tokens NULL, output_tokens NULL)`.
   - `orch_events(id INTEGER PK AUTOINCREMENT, run_id FK, ts, kind, payload_json)`.
   - Операции (`engine/store/runs.ts`): `createManager`, `getManager`, `createRun`, `getRun`, `activeRunForTask`, `startStep`, `finishStep`, `runByThread`, `runningStep`, `setRunState`, `recordEvent`, `listSteps`, `listEvents`. Метрики — ORCH-10.
   - Время — миллисекунды `Date.now()`; id — `crypto.randomUUID()`.

10. **RPC `orchGetRun({ runId })`** (через `bb.rpc.register(defineRpcContract(...))` в `engine/rpc.ts`, имя не пересекается с доской и трекером): `{ id, taskKey, chain, state, status, managerThreadId, worktreeEnvironmentId, profileVersion, prUrl, mergedAt, createdAt, finishedAt, steps: [{ id, role, threadId, attempt, status, verdict, artifactPath, startedAt, endedAt }], events: [{ id, ts, kind, payload }] }`. Нужен как видимый выход seam 1 (спека: «RPC run state»); ORCH-9 расширит.

## Какие проверки нельзя сделать в testing host

Остаются ручному прогону Manager'а (после установки плагина) и фиксируются в тикете:

1. Реальная выдача tools: `configure` отрабатывает при старте настоящих тредов — Manager видит ровно 3 tools, scout — `orch_report`, обычный тред — ни одного. Тест проверяет только функцию `configure` по подставленному контексту.
2. Слэш-команда: `/orchestrator OR-n` появляется в композере и запускает скилл с аргументом (имя может получить префикс плагина).
3. Реальный worktree: `experimental_create` с `hold: 'user'` и `wait: true` работает; scout присоединяется через `reuse`; **фактическое имя ветки** (`orch/<ключ>` или выбранное провайдером) и путь; `files.read` читает артефакт в окружении.
4. Провайдеры и модели `claude-code` / `claude-opus-5-5` / `claude-sonnet-5-5` / `medium` принимаются хостом; родитель-Manager виден в дереве; `parentNotifications: 'off'` действительно глушит автоответ.
5. Реальный scout пишет `docs/orch/<KEY>/research.md` и завершается `orch_report`; сообщение `threads.send` будит Manager'а (в тесте только факт вызова).
6. Комментарий и статус `in_review` видны на карточке OR-n в UI трекера и на доске.
7. Установленный path-плагин: `bb plugin build .` проходит; `pluginRoot()` находит чекаут; `profileVersion` в run равен HEAD установленного чекаута.
8. Подготовка: проект трекера создаётся вручную: `bb orchestrator task project create --name Orchestrator --prefix OR` и research-задача `bb orchestrator task create --project OR --title …`.

## Шаги для worker'а (TDD)

Все команды — из корня checkout'а. Тесты, typecheck и lint — только через `~/.codex/shared/bin/heavy`. Коммиты на английском, без AI-атрибуции, без push.

### Шаг 0 — окружение

`~/.codex/shared/bin/heavy npm ci`. Базовый прогон `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck` зелёные (ORCH-12 и ORCH-2). Если нет — стоп, `plan_invalid` с выводом.

### Шаг 1 — RED, seam 2

1. Фикстуры `test/fixtures/profiles/`: `valid/` (roles `scout.md`, `manager.md` с вымышленными значениями `fixture-model` и т. п.; `profiles/Profiles.md` с цепочкой `research`), `unknown-state/` (transitions ссылается на `ghost`), `missing-role/` (состояние `reviewer` без файла), `no-max-rework/`, `no-summary/` (verdict без `summary`).
2. `test/profiles.test.ts`, тесты:
   - `parses role frontmatter into RoleDef` (providerId, model, reasoningLevel, skills, writes, artifact; схема принимает корректный вердикт и отвергает неизвестный статус и лишнее поле);
   - `parses Profiles.md chains` (initial, states, terminals, transitions, maxRework);
   - `keeps role body as prompt text` (точное совпадение с телом после frontmatter);
   - `rejects transition to unknown state` (ошибка содержит `unknown state` и `ghost`);
   - `rejects chain referencing missing role` (`missing role` и `reviewer`);
   - `rejects missing max_rework` (ошибка называет `max_rework`);
   - `rejects verdict schema without a summary field`;
   - `version is the git SHA of the repo` (`=== execFileSync('git', ['rev-parse', 'HEAD']).toString().trim()`);
   - `fails when the profiles root is not in a git repository` (копия фикстуры в `mkdtemp`, `ok === false`, ошибка про версию);
   - `shipped profiles load without errors` (корень репо; роли `manager` и `scout`; цепочка `research` со состояниями `['scout', 'done', 'blocked']`; `manager` не в состояниях).
3. `~/.codex/shared/bin/heavy npm test -- test/profiles.test.ts`: все красные (модуля нет). Сохранить вывод. Коммит `test: add failing profile loader tests`.

### Шаг 2 — GREEN, загрузчик

1. `npm install yaml` (dependencies; коммитится `package-lock.json`).
2. `engine/profiles/schema.ts` (zod для frontmatter роли и цепочек, компиляция `verdict` в zod), `engine/profiles/load.ts` (`loadProfiles(root)`, версия через `execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'])`), `engine/profiles/root.ts` (`pluginRoot()`). Добавить `engine` в `tsconfig.json › include`.
3. Тесты шага 1 кроме `shipped profiles…` зелёные; typecheck зелёный. Коммит `feat: load role and chain profiles with git version`.

### Шаг 3 — роли и Profiles.md

Создать `roles/manager.md`, `roles/scout.md`, `profiles/Profiles.md` по решениям 2–3 (YAML-комментарий `# temporary until ORCH-13` рядом с `model`; тело scout — research/диагностика, read-only для исходников, артефакт пишется в `docs/orch/<KEY>/research.md`, завершение `orch_report`; тело manager — шаги research-цепочки: `orch_start_run` → `orch_spawn_role scout` → дождаться сообщения → `orch_finish`; Manager не пишет код; слова `handoff`/Graph Studio не использовать). Тело `Profiles.md` описывает формат ролей и цепочек. `shipped profiles load without errors` зелёный. Коммит `feat: add manager and scout roles and the research chain`.

### Шаг 4 — RED, seam 1

1. Править существующие тесты минимально:
   - `test/manifest.test.ts`: тест «without skills» заменить на ассерты `bb.skills` = `["skills"]` и наличия `skills/orchestrator/SKILL.md`; остальные ассерты (name, `scripts.test`, `scripts.typecheck`) не трогать;
   - `test/plugin-activation.test.ts › gives threads no plugin tools or skills` заменить на проверку, что зарегистрированы ровно `orch_start_run`, `orch_spawn_role`, `orch_finish`, `orch_report` и `agentConfigurationProvider` не `null`; ассерт `registers no chief_ tools` остаётся.
2. `test/engine.test.ts` по образцу `activate()` из plugin-activation; опции хоста `{ pluginId: 'orchestrator', agentSkillIds: ['orchestrator'], settings: { directWorktree: false }, sdk: { … } }`. Стабы: `threads.spawn` (счётчик id `thr-1…`), `threads.send`, `environments.experimental_create` и `environments.get` (возвращают `{ id: 'env-1', path: <mkdtemp>, branchName: 'orch/OR-1', hostId: 'host-1' }`), `files.read` (читает реальный файл из `<mkdtemp>`; форму результата взять из `FileReadResult` в типах SDK). Реальный трекер: `runCli(['task','project','create','--name','Orchestrator','--prefix','OR'])` и `task create`.
3. Тесты:
   - `tool exposure follows the thread role`: `resolveAgentConfiguration` — manager → 3 tools; `role: 'scout'` → `['orch_report']`; без метаданных → нет tools, skills `['orchestrator']`;
   - `start launches a Manager with the manager role settings`: `runCli(['start','OR-1'], { threadId: 'launcher', projectId: 'p1' })` → exit 0; args `threads.spawn`: parentThreadId `launcher`, providerId/model/reasoningLevel как у `loadProfiles(root).roles.get('manager')`, `pluginMetadata.role === 'manager'`, prompt содержит `OR-1`;
   - `start refuses an unknown task and a non-key argument` (exit ≠ 0, `threads.spawn` не вызван);
   - `start_run creates the worktree and the run`: `environments.experimental_create` вызван с `hold: 'user'`, `wait: true`, `name: 'orch/OR-1'`, `projectId: 'p1'`; `orchGetRun`: chain `research`, state `scout`, status `active`;
   - `run keeps the profile version it started with`: `profileVersion === git rev-parse HEAD`;
   - `start_run refuses an unknown chain, an unknown task, a foreign thread and a second active run for the task`;
   - `spawn_role starts scout with role settings under the Manager in the task worktree` (acceptance 2; плюс шаг в `orchGetRun` со статусом `running` и threadId);
   - `spawn_role refuses a role outside the run state and a thread that is not the run's Manager` (spawn не вызван);
   - `brief carries the task, the worktree, the artifact path and the report instruction` (prompt содержит тело scout, заголовок и описание задачи, `docs/orch/OR-1/research.md`, `orch_report`, статусы из verdict);
   - `report posts the summary on the task and messages the Manager` (файл артефакта создаётся в `<mkdtemp>/docs/orch/OR-1/research.md`; `listComments` содержит summary; `threads.send` адресован Manager'у, содержит status и summary; шаг `reported`, `artifactPath` относительный);
   - `report with an invalid verdict is refused and leaves no trace`; `report without the artifact file is refused` (нет комментария, нет send, шаг `running`);
   - `finish moves the task to in_review` (`getTaskByKey.status === 'in_review'`, run `done`) и `finish is refused while a step is running`;
   - `research run end to end` — один сценарий: start CLI → `orch_start_run` → `orch_spawn_role` → артефакт → `orch_report` → `orch_finish`; итог: комментарий на задаче, `in_review`, события `run_started`, `step_started`, `step_reported`, `run_finished` по порядку в `orchGetRun`.
4. `~/.codex/shared/bin/heavy npm test`: новые и правленые тесты красные, остальные зелёные. Сохранить вывод. Коммит `test: add failing research run tests`.

### Шаг 5 — GREEN, движок

В порядке: `engine/store/migrations.ts` и `runs.ts` → `engine/brief.ts` → `engine/tools.ts` (регистрация 4 tools и `bb.agents.configure`) → `engine/start.ts` (CLI `start`) → `engine/rpc.ts` → `engine/index.ts` (`registerEngine(bb, { tracker })`, вызывается из `server.ts` после `registerTracker`) → `server.ts` (команда `start` в `commands`, маршрут `argv[0] === 'start'`) → `package.json` (`bb.skills: ["skills"]`) → `skills/orchestrator/SKILL.md`. После каждого блока целевые тесты шага 4 переходят в зелёные. Коммиты по блокам, например `feat: add run store`, `feat: add orchestrator tools and /orchestrator launcher`.

### Шаг 6 — проверка

1. `~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck`: exit 0 (в том числе 30 апстрим-тестов трекера, `tracker.test.ts`, `no-graph-studio`, `manifest`, `plugin-activation`).
2. `bb plugin build .`: exit 0, `dist/server.js` и `dist/app.js` созданы.
3. `git status --short` чист; `git diff epic/orch-1 --stat` не содержит файлов вне `scope`, кроме `docs/orch/ORCH-3/plan.md`.
4. Отчёт: вывод тестов шагов 1, 4 (красные) и 6 (зелёные), список коммитов.

## Ручной прогон (Manager, после merge и установки)

1. `bb plugin install path:<чекаут> --yes`; `bb plugin list` показывает `orchestrator` running.
2. `bb orchestrator task project create --name Orchestrator --prefix OR`; `bb orchestrator task create --project OR --title "Research: <вопрос>"`.
3. В треде проекта: `/orchestrator OR-1`. Проверить пункты 1–7 из раздела «Какие проверки нельзя сделать в testing host»; приложить: ссылку на Manager-тред, `bb orchestrator task show OR-1` (статус `in_review`, комментарий scout'а), путь и содержимое `research.md`, `orchGetRun` (версия профиля, шаги, события), фактическое имя ветки.
4. Если фактическая ветка не `orch/OR-1`, это вопрос 1 ниже: не чинить в ORCH-3 без решения.

## Самопроверка плана

- **scope против файлов.** Все файлы шагов лежат под `engine/**`, `roles/**`, `profiles/**`, `skills/**`, `test/**` и перечислены явно: `server.ts`, `package.json`, `package-lock.json`, `tsconfig.json`. `vitest.config.ts` не меняется, потому что тесты в `test/`; `tracker/**`, `app.tsx`, `README.md` не трогаются; `docs/` в scope нет (план коммитит planner).
- **Проверки против тестов.** Каждый пункт acceptance привязан к имени теста или к ручной проверке; ручные проверки перечислены отдельно и не дублируют тесты.
- **Guard ORCH-12.** В `engine/**`, `skills/**`, `package.json` нет слов `handoff`, `graph studio`, `chief_*`; в `roles/**` и `profiles/**` guard не сканирует, но они тоже без них. В плане слово встречается только в `docs/`, который guard исключает.
- **Существующие тесты.** Правятся два ассерта (manifest «без skills», activation «без tools»), потому что ORCH-3 прямо меняет это поведение; остальное нетронуто.
- **Миграции.** Движок не вызывает `bb.storage.migrate`, чтобы не занять индексы доски.
- **Пересечения с ORCH-4.** В ORCH-3 есть минимальные проверки «роль == состояние», «нет running-шага», «шаг найден по треду»; события `transition_rejected`, подсчёт доработок, `blocked` + Needs you, обработка idle/failed и тесты на дубль/чужой report остаются ORCH-4.
