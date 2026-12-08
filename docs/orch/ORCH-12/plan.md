---
ticket: ORCH-12
epic: ORCH-1
base: epic/orch-1
scope:
  - package.json
  - package-lock.json
  - tsconfig.json
  - vitest.config.ts
  - server.ts
  - app.tsx
  - nav-badge.ts
  - card-parts.tsx
  - CardViewer.tsx
  - lib/**
  - hooks/**
  - README.md
  - skills/**
  - test/**
seams:
  - "seam 1 — SDK testing host: test/plugin-activation.test.ts активирует server.ts через createFakePluginHost({ pluginId: 'orchestrator' }) из @get-bb/plugin-sdk/testing и проверяет регистрации (tools, CLI, RPC, configure) и поведение (Needs you, review lane, dispatch-бриф)"
  - "guard — test/no-graph-studio.test.ts: сканирует кодовый набор (*.ts, *.tsx, package.json, skills/**; без node_modules, dist, docs, test; README не входит) и падает на любое упоминание Graph Studio или Chief-org API"
  - "manifest — test/manifest.test.ts: package.json даёт plugin id orchestrator и не объявляет skills"
acceptance:
  - criterion: "Репо плагина создано отдельно от рабочего Command Center, plugin id `orchestrator`."
    proof: "`git rev-parse --git-common-dir` указывает на ~/Desktop/dev/bb-plugin-orchestrator/.git (не bb-plugin-command-center); test/manifest.test.ts: package.json name === 'bb-plugin-orchestrator' (id = имя без префикса bb-plugin-); после установки `bb plugin list` показывает строку `orchestrator@`."
  - criterion: "Тест через SDK testing host активирует плагин и подтверждает, что ни одного tool с префиксом `chief_` нет."
    proof: "test/plugin-activation.test.ts › 'registers no chief_ tools': harness.inspection.registrations.agentTools не содержит имён, начинающихся с chief_. До удаления кода тест красный (сейчас регистрируются chief_project_chief, chief_handoff, chief_roster), после — зелёный."
  - criterion: "В коде не осталось вызовов Graph Studio."
    proof: "test/no-graph-studio.test.ts зелёный и первый grep шага 5 (тот же кодовый набор, что сканирует тест) возвращает пусто."
  - criterion: "Тесты и typecheck зелёные."
    proof: "`~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck` — exit 0; вывод приложить к отчёту."
  - criterion: "`bb plugin list` показывает `orchestrator` running, рабочий `command-center` тоже running."
    proof: "После `bb plugin install path:<абсолютный путь checkout'а> --yes`: `bb plugin list | grep -E '^(orchestrator|command-center)@'` — обе строки со статусом running; вывод приложить к отчёту."
out_of_scope:
  - "Трекер-форк BB Tasks (ORCH-2): доска по-прежнему читает задачи через плагин tasks."
  - "Любые orch_* tools, слэш-команда /orchestrator, Profiles.md, роли, run store, bb.agents.configure для будущих tools (ORCH-3 и дальше)."
  - "Зависимости yaml, gray-matter, picomatch из чернового плана — добавит тикет, которому они нужны."
  - "Переход на pnpm."
  - "Голосовая грамматика lib/voice-command.ts (фразы 'send to chief' и т.п. остаются синонимами dispatch)."
  - "Массовая чистка существующих комментариев и переименование внутренних идентификаторов (CommandCenter, CommandCenterHeader)."
  - "Фронтенд-тесты через @get-bb/plugin-sdk/testing/app."
  - "Любые изменения в ~/Desktop/dev/bb-plugin-command-center и в установленном command-center."
  - "push, PR, GitHub."
---

# ORCH-12 — Fork bootstrap: orchestrator plugin without Chief

## Контекст (проверено planner'ом)

- Репо: отдельный git (`~/Desktop/dev/bb-plugin-orchestrator/.git`, без remote), один коммит `559b23e chore: fork command-center` — копия Command Center на `d2ab775`. Ветки `main`, `epic/orch-1`, `ticket/orch-12` указывают на него.
- `@get-bb/plugin-sdk@0.4.34` экспортирует `./testing` с `createFakePluginHost`. Спайк: `await plugin(host.bb)` проходит без стабов, регистрируются 3 tools (`chief_project_chief`, `chief_handoff`, `chief_roster`), 37 RPC, CLI `command-center` (17 команд, включая `chief`), сервисы `notify-watch` и `deliver-answers`. `runCli(["ask", …])`, `callRpc("list")`, `callRpc("attention")`, `callRpc("board")` работают без стабов; карточка `review` попадает в лейн `in_review`.
- Testing host при импорте требует пакет `cron-parser` (опциональный peer SDK); без него `ERR_MODULE_NOT_FOUND`.
- Baseline `tsc -p .` зелёный.
- Plugin id = последний компонент `name` из package.json без префикса `bb-plugin-` (bb-plugin-authoring, quickstart.md › Plugin id). Id задаёт namespace роутов, storage (`<bb-data-dir>/plugins/<id>/`: SQLite, secrets, logs), settings и CLI. Поэтому БД, kv и settings разделяются автоматически после переименования.
- Имена agent tools уникальны **между плагинами**. Без `bb.agents.configure` все tools и manifest-skills плагина выдаются **каждому** треду.
- Graph Studio в коде — только текст брифов: `renderWorkflow` (server.ts ~1319–1350) и `renderWorkflowSection` (~2507–2541) велят вызвать `graph_studio_run`. RPC-вызовов в плагин graph-studio нет. Ещё есть комментарий в `lib/card-status.ts:4` и `skills/chief-architect/SKILL.md`.

## Решения

1. **Менеджер пакетов — npm.** В репо `package-lock.json`, `npm ci` ставит native `better-sqlite3` без доп. настройки. pnpm 11 по умолчанию блокирует build-скрипты зависимостей, и пришлось бы настраивать allow-list ради одного переезда. Команды: `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`. Скрипты: `"test": "vitest run"`, `"typecheck": "tsc -p ."`. Это отступление от чернового плана (`heavy pnpm test`), но не от тикета.
2. **Миграции БД переписываются под чистую базу.** У id `orchestrator` нет установленной базы (`bb plugin list` его не показывает), поэтому из массива `bb.storage.migrate` удаляются DROP/CREATE для `chief`, `project_chiefs`, `architects`, `workflows`, `workflow_steps` и индексов, а также `ALTER TABLE requests ADD COLUMN workflow_name`. Колонка `requests.chief_thread_id` в CREATE переименовывается в `thread_id`. Правило: это допустимо только до первого `bb plugin install` orchestrator. После установки массив снова append-only.
3. **Skill `user-inbox` удаляется вместе с ключом `bb.skills` в package.json.** Без `configure` он ушёл бы в каждый тред и уводил бы вопросы агентов из рабочего Command Center в `bb orchestrator ask`. CLI-usage остаётся документацией Needs you.
4. **`notify` по умолчанию `"off"`.** Обе доски читают одни и те же задачи BB Tasks, иначе каждое событие давало бы два macOS-баннера.
5. **Иконка** `bb.branding.icon` и nav-панели — `"Workflow"` (host glyph), чтобы строка в сайдбаре отличалась от `Mail` у Command Center.

## Что переименовать (коллизии с command-center)

| Что | Было | Стало |
|---|---|---|
| package.json `name` / plugin id | `bb-plugin-command-center` / `command-center` | `bb-plugin-orchestrator` / `orchestrator` |
| package.json `version` | `0.7.1` | `0.1.0` |
| package.json `bb.name`, `bb.description` | `Command Center`, текст про Chief | `Orchestrator`, описание доски/Needs you без Chief |
| CLI `bb.cli.register({ name })` и все `usage`, `summary`, тексты в выводе CLI | `command-center`, `bb command-center …`, «command center» | `orchestrator`, `bb orchestrator …` |
| Брифы `directDispatchBrief`, `directWakeBrief` | `bb command-center ack/ready/ask/review/close` | `bb orchestrator …` |
| `NOTIFY_TITLE` (server.ts ~3449), `bb.log.info("command center ready")`, лог `stopThread` | «Command Center» | «Orchestrator» |
| `nav-badge.ts` `PANEL_TITLE` | `"Command Center"` | `"Orchestrator"`: по нему ищется строка сайдбара, иначе бейдж ляжет на строку Command Center |
| `nav-badge.ts` `BADGE_ATTRIBUTE` | `data-command-center-badge` | `data-orchestrator-badge` (оба content script живут в одном окне) |
| `nav-badge.ts` URL | `/api/v1/plugins/command-center/rpc/attention` | `/api/v1/plugins/orchestrator/rpc/attention` |
| `app.tsx` navPanel `inbox` | `title: "Command Center"`, `icon: "Mail"` | `title: "Orchestrator"`, `icon: "Workflow"` |
| `app.tsx` localStorage-ключ (~1462) | `bb-plugin-command-center:` | `bb-plugin-orchestrator:` |
| Agent tools | `chief_*` | удаляются, новых нет |
| Skills | `chief`, `chief-architect`, `project-chief`, `user-inbox` | удаляются все (решение 3) |
| RPC, storage, kv, settings, services, http | namespace по id | меняются автоматически вместе с id, имена сервисов не трогать |
| Слэш-команды | нет | нет (`/orchestrator` — ORCH-3/7) |

## Что удаляется

**skills/**: `skills/chief/`, `skills/chief-architect/`, `skills/project-chief/`, `skills/user-inbox/`.

**server.ts**:
- Шапка-комментарий файла про Chief: удалить (новых комментариев не писать).
- Settings: `chiefProject`, `architectWorktree`, `hideSubordinateThreads`, `hideChiefThread`, `architectTitlePrefix`. `directWorktree`: label без Chief («Give dispatched work its own worktree»). `notify`: default `"off"`.
- Миграции: см. решение 2.
- Весь блок `// ---- chief` (~987–1686): `CHIEF_BOOTSTRAP_PROMPT`, `handoffParams`, `projectChiefParams`, `chiefRow`, `projectChiefRow`, `selectArchitects`, `chiefThreadId`, `projectChiefThreads`, `architectThreads`, `reloadRoles`, `publishChief`, `recordChief`, `recordProjectChief`, `recordArchitect`, все `*Workflow*` (`chiefWorkflowRow`, `chiefWorkflowSteps`, `getWorkflowByName`, `listChiefWorkflows`, `writeWorkflowSteps`, `createChiefWorkflow`, `updateChiefWorkflowSteps`, `deleteChiefWorkflow`, `parseWorkflowSteps`, `renderWorkflow`), `listChiefProjects`, `chiefHomeProject`, `chiefBullets`, `projectChiefBrief`, `architectBrief`, `resolveChiefProjectName`, `ensureChief`, `ensureProjectChief`, `handoff`, `roster`, `chiefNeedsInput`. `statusOf` оставить, только если после чистки у него остались вызовы.
- `republishIfTracked` и пять `bb.events.on("thread.*")` (~2081–2100): удалить целиком, они существуют только ради Chief-рейла.
- `bb.agents.registerTool` × 3 (`chief_project_chief`, `chief_handoff`, `chief_roster`) и `bb.agents.configure(...)` (~2104–2240).
- Dispatch: `protectedOrgThreadIds` (и его фильтр в `wakeTask`/`archiveCard`: архивировать всех старых воркеров), `FetchedWorkflow`, `renderWorkflowSection`, `fetchWorkflow`, `chiefThread`, `projectHasLiveChief`, `dispatchBrief`. `dispatchRequest` оставляет только прямой путь `spawnWorkerDirect` + `directDispatchBrief(row, projectName)` без workflow; провайдер и модель берутся из `row.provider_id`/`row.model`. Текст брифов: убрать «no project chief or architect above you», остальное по смыслу оставить, CLI переименовать.
- `wakeTask`: оставить только ветку `spawnWorkerDirect` + `directWakeBrief` (с `dispatchPreferenceFor`), ветку `handoff` удалить.
- RPC-контракт и handlers: удалить `workflows`, `state`, `ensureChief`, `adoptChief`, `setRetired`, `dispatchPreference`. В оставшихся: `queue.output` без `chiefThreadId/chiefStatus/chiefError`; `board.output` без `chiefThreadId/chiefError`; `addRequest`/`updateRequest` без `workflowName`; `requestDto.chiefThreadId` и `boardCardDto.chiefThreadId` → `threadId` (из колонки `thread_id`). Типы `ChiefNavThread`, `ChiefNavGroup`, `ChiefNavNeedsInput` и zod-схемы `navThread`, `projectGroup`, `chiefNeedsInputItem` удалить.
- CLI: подкоманду `chief` целиком (usage и ветку `case "chief"` с `start/adopt/project-chief/adopt-project-chief/handoff/workflow/retire/tidy`). `dispatch` summary: «Dispatch a queued request to a worker thread».

**app.tsx**: импорт `ChiefNav*`, весь раздел `// ---- chief` (~1371–конец: `ChiefState`, `EMPTY_CHIEF_STATE`, `StatusDot` (если больше нигде не используется), `useChiefState`, `ChiefPanel`, `ChiefHeader`), `app.slots.navPanel({ id: "chief" })`, селектор workflow в композере (`workflows`, `workflowName`, `call("workflows")`), баннер `board.chiefError`, поля `chiefThreadId/chiefError` в состоянии, тексты «Chief» в UI («Dispatch to Chief» → «Dispatch»). `chiefThreadId` карточки → `threadId`.

**Комментарии в оставшемся коде**: каждый комментарий в кодовом наборе (см. шаг 5), где встречается Chief, architect, handoff, workflow, Graph Studio или command center, удалить (не переписывать). Известные места: server.ts ~2–16, 304, 412, 454–455, 493, 587, 926–927, 2059–2067, 2788, 4108; app.tsx 228, 1049–1050, 1065, 1131; CardViewer.tsx:129; lib/card-status.ts:4; lib/voice-command.ts:2,12; hooks/useVoiceCapture.ts:2. Регексы фраз в `lib/voice-command.ts` не трогать.

**Хвосты workflow в requests**: поле `RequestRow.workflow_name`, параметр `workflowName` у внутреннего `addRequest(...)`, колонка `workflow_name` в его INSERT, передача `workflowName` в handlers `addRequest`/`updateRequest`.

**README.md** (это документация, кодовые grep'и и тест-сторож его не сканируют; для него своя проверка в шаге 5): заголовок `bb-plugin-orchestrator`, вступление (доска + Needs you + review lane, форк Command Center, Chief удалён), все `bb command-center` → `bb orchestrator`, удалить абзацы про Chief, `chief_handoff`, workflow и «Never archive Chief's own thread», в таблице шорткатов «Dispatch to Chief» → «Dispatch». Скриншоты не трогать.

**Что остаётся работать**: доска (Queue → In progress → In review → Done), лейн Needs you (`ask`, `list`, `answer`, `dismiss`, `snooze`, доставка ответов `deliver-answers`), review lane (`review`, `ready`), очередь и прямой dispatch/wake, архив карточек, голос, harness-селектор, `notify-watch`.

## Шаги (TDD)

### 0. Подготовка
```sh
npm ci
npm install --save-dev vitest cron-parser
```
`tsconfig.json`: в `include` добавить `"test"`. `package.json`: `scripts.test`, `scripts.typecheck` (решение 1). `vitest.config.ts` создавать только если vitest не резолвит импорты без него.

### 1. Красные тесты (seam 1 + guard + manifest)

`test/plugin-activation.test.ts`. Хелпер `activate()`: `createFakePluginHost({ pluginId: "orchestrator", settings: { directWorktree: false } })`, затем `await plugin(host.bb)`; `afterEach` → `host.harness.lifecycle.dispose()`. Кейсы:
1. `registers no chief_ tools`: `registrations.agentTools.map(t => t.name).filter(n => n.startsWith("chief_"))` пуст. **Красный сейчас.**
2. `gives threads no plugin tools or skills`: `registrations.agentTools` пуст и `registrations.agentConfigurationProvider === null`. **Красный сейчас.**
3. `registers the orchestrator CLI without chief`: `registrations.cli?.name === "orchestrator"`, среди `commands` нет `chief`, ни один `usage` не содержит `command-center`. **Красный сейчас.**
4. `exposes no Chief RPC and keeps the board`: `rpcMethods` не содержит ни одного из `workflows, state, ensureChief, adoptChief, setRetired, dispatchPreference` и содержит `board, list, answer, dismiss, snooze, attention, moveCard, addRequest, dispatchRequest, wakeTask, archiveCard`. **Красный сейчас.**
5. `ask lands in Needs you`: `runCli(["ask", "--task", "T-1", "--question", "Ship it?"])` → exitCode 0; `callRpc("attention").needsYou` вырос на 1 относительно значения до `ask`; в `callRpc("board")` карточка с этим вопросом в лейне `needs_you`. Страховка: зелёный до и после.
6. `review lands in the review lane`: `runCli(["review", "--task", "T-1", "--question", "Look", "--url", "https://example.com/pr/1"])` → карточка в лейне `in_review`. Страховка: зелёный до и после.
7. `dispatch spawns one worker with an orchestrator brief`: стабы `harness.sdk.stub("projects.list", …)` и `harness.sdk.stub("threads.spawn", …)` (вернуть `{ id: "thr-worker" }`, при нехватке полей — `makeThreadResponse`). `callRpc("addRequest", { title: "Do X", projectId: "proj-1" })`, затем `callRpc("dispatchRequest", { id })` → `ok: true, threadId: "thr-worker"`. `sdk.callsTo("threads.spawn")` — ровно один вызов, его `prompt` содержит `bb orchestrator ack` и не содержит `command-center`, `chief`, `graph_studio`. **Красный сейчас** (бриф содержит `bb command-center`). Если SDK-путь стаба отличается, взять его из `FakeSdkOverrides` в `bundled-types/bb-plugin-sdk-testing.d.ts`.

`test/no-graph-studio.test.ts`: рекурсивно читает **кодовый набор**: `*.ts`, `*.tsx`, `package.json` и всё под `skills/`, кроме каталогов `node_modules`, `dist`, `docs`, `test`. README и прочие `*.md` вне `skills/` не входят. Ожидает, что нет совпадений с `/graph[-_ ]?studio|graphstudio|graph_studio|chief_(handoff|roster|project_chief)|ensure(Project)?Chief|\bhandoff\b/i`. Литералы живут в самом тесте, но `test/` исключён из скана, поэтому тест себя не ловит. Набор файлов совпадает с grep'ами шага 5. **Красный сейчас.**

`test/manifest.test.ts`: `package.json` → `name === "bb-plugin-orchestrator"`, `bb.name === "Orchestrator"`, `bb.skills` отсутствует, каталога `skills/` нет (или он пуст), `scripts.test` и `scripts.typecheck` заданы. **Красный сейчас.**

Прогон: `~/.codex/shared/bin/heavy npm test`. Ожидание: падают 1, 2, 3, 4, 7, no-graph-studio и manifest; 5 и 6 зелёные. Зафиксировать вывод.

### 2. Удаление Chief и Graph Studio
По разделу «Что удаляется»: сначала server.ts (контракт → handlers → блок chief → tools/configure → dispatch/wake → CLI → settings → миграции), потом app.tsx, nav-badge.ts, мелкие файлы, skills/, README. Новых комментариев не добавлять.

### 3. Переименование
По таблице «Что переименовать». После смены `name` в package.json выполнить `npm install`, чтобы `package-lock.json` получил новое имя (шаг 0 запускался ещё со старым).

### 4. Зелёный прогон
```sh
~/.codex/shared/bin/heavy npm test
~/.codex/shared/bin/heavy npm run typecheck
```
Оба exit 0.

### 5. Проверка (механическая)
Из корня checkout'а. Кодовый набор — те же файлы, что сканирует `test/no-graph-studio.test.ts`: `*.ts`, `*.tsx`, `package.json`, `skills/**`, без `node_modules`, `dist`, `docs`, `test`. README и `docs/` в кодовые проверки не входят: README по плану называет Command Center и сообщает об удалении Chief, `test/` содержит литералы-образцы.
```sh
CODE=(-g '*.ts' -g '*.tsx' -g 'package.json' -g 'skills/**' -g '!node_modules/**' -g '!dist/**' -g '!docs/**' -g '!test/**')
rg -n -i -e 'graph[-_ ]?studio' -e 'graphstudio' -e 'graph_studio' "${CODE[@]}" .
rg -n -i -e 'chief' -e 'architect' -e 'handoff' "${CODE[@]}" -g '!lib/voice-command.ts' .
rg -n -i 'workflow' "${CODE[@]}" -g '!components/ui/icon.tsx' . | rg -v -e 'icon: "Workflow"' -e '"icon": "Workflow"'
rg -n -i -e 'command[- ]center' "${CODE[@]}" .
rg -n 'command-center' package-lock.json
rg -n -e 'bb command-center' -e 'chief_' -e 'graph_studio' README.md
ls skills 2>/dev/null
```
Ожидание: пустой вывод у каждой команды. Исключения сделаны осознанно: `lib/voice-command.ts` (голосовые фразы «send to chief» остаются синонимами dispatch, out of scope) и `components/ui/icon.tsx` (`WorkflowCircle03Icon` — имя иконки). Идентификаторы `CommandCenter`/`CommandCenterHeader` под `command[- ]center` не попадают и остаются.

### 6. Установка рядом с command-center
```sh
bb plugin install "path:$(pwd)" --yes
bb plugin list | grep -E -A3 '^(orchestrator|command-center)@'
bb orchestrator list
bb command-center list
```
Ожидание: обе строки `running`, обе CLI отвечают. `command-center` не трогать (не `remove`, не `reload`, не `config`). Если установка падает, приложить `bb plugin logs orchestrator`.

### 7. Коммит
Один коммит на ветке тикета: `feat: fork command-center as orchestrator without chief`. Без AI-атрибуции, без push. `node_modules/` не коммитить (уже в `.gitignore`).

## Риски

- Удаление полей DTO (`chiefThreadId` → `threadId`) затрагивает `app.tsx`, `CardViewer.tsx`, `card-parts.tsx`. typecheck ловит все места.
- `StatusDot` и `statusOf` могут использоваться вне Chief-кода. Удалять только при нуле ссылок.
- Миграции (решение 2): если до коммита кто-то уже установил orchestrator, вместо переписывания нужно дописать DROP/RENAME в конец массива.
