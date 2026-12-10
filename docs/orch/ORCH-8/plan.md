---
ticket: ORCH-8
epic: ORCH-1
base: ticket/orch-8
scope:
  - engine/profiles/diagram.ts
  - engine/profiles/view.ts
  - engine/rpc.ts
  - components/profiles/**
  - app.tsx
  - vitest.config.ts
  - README.md
  - package.json
  - package-lock.json
  - test/**
seams:
  - "seam 1 — весь плагин через SDK testing host (test/support/engine-harness.ts, настоящий временный git-репо для профилей как в test/profile-versions.test.ts: `makeRoot`/`edit`, `vi.mock('../engine/profiles/root')`). Вход: `harness.callRpc('orchGetProfiles', null)`, `orch_start_run`, `orch_spawn_role`, `orch_report`, `orch_transition`, правка файлов профиля на диске. Выход: ответ RPC (роли, цепочки, переходы, when, max_rework, diagram, ошибки), отказ `orch_start_run` с текстом ошибок, `orchGetRun` (profileVersion, state, status) идущего run'а, параметры `threads.spawn`. Проверяется, что RPC и движок читают одно описание: каждый переход из ответа RPC согласуется с `decide()` движка, а текст ошибок RPC входит в отказ `orch_start_run`."
  - "seam 2 — генератор текста Mermaid (чистая функция `chainDiagram(chain: ChainDef): string`, test/profile-diagram.test.ts): вход — ChainDef (синтетический и из `loadProfiles(resolve('.'))`), выход — текст схемы. Проверяются строки схемы: пунктир `-.->` ровно на обратных рёбрах (`isBackEdge` движка), сплошные `-->` на остальных, подписи when, безопасные id узлов и экранирование подписей."
  - "seam 3 — панель в UI через `@get-bb/plugin-sdk/testing/app` (jsdom, test/profiles-panel.test.tsx): `loadPluginApp(() => import('../app'))`, `renderSlot(navPanel 'profiles', { subPath: '' }, { rpc: { orchGetProfiles } })`. Ответ RPC строится настоящим `profilesView(loadProfiles(...))` из shipped-профилей, а не вручную. Проверяется видимый текст: роли и настройки, тело роли, переходы с when и пометкой rework, max_rework, блок ошибок, кнопка Refresh. Библиотека Mermaid в jsdom не рисует: она подменяется `vi.mock`, проверяется только что в неё передан текст из RPC и что при её падении показан текст схемы."
  - "Не проверяется тестами: внешний вид и реальная отрисовка SVG Mermaid. Закрывается ручным шагом Manager'а (скриншот вкладки через browser-automation после merge). Парсинг профилей заново в UI не делается, поэтому отдельных тестов на него нет."
acceptance:
  - criterion: "Тест: Mermaid-схема цепочки рисует рёбра доработок пунктиром."
    proof: "test/profile-diagram.test.ts: 'rework edges are dashed, forward edges are solid' (синтетическая цепочка a→b→c→done/blocked с обратным ребром c→a: ровно одна строка `-.->`, остальные `-->`); 'shipped chains dash exactly their back edges' (implement/bugfix: reviewer→worker, worker→planner с подписью plan_invalid, watcher→worker с подписью fix; oneshot: worker→planner, watcher→worker; research: пунктиров нет; множество пунктирных рёбер равно множеству `isBackEdge` из engine/transitions.ts, а не списку, написанному вручную); 'a when condition becomes the edge label' (shipper→watcher сплошное с подписью ok); 'edges into terminals are never dashed'; 'node ids are safe and labels are escaped' (состояние `end` и состояние с кавычкой дают валидный текст: id узлов `s0..sN`, подпись в кавычках, `\"` экранируется)."
  - criterion: "Тест через testing host: при битом `Profiles.md` RPC профилей отдаёт ошибки, а `orch_start_run` отказывает."
    proof: "test/profile-versions.test.ts › 'the profiles RPC and orch_start_run report the same errors for broken files': makeRoot(), activate, launch, `edit('profiles/Profiles.md', () => 'not frontmatter')` → `callRpc('orchGetProfiles', null)` = `{ ok: false, errors }` с 'profiles/Profiles.md' в errors; `orch_start_run` → isError, текст содержит 'profiles are invalid' и КАЖДУЮ строку errors из RPC; `runCreates(harness)` пуст; CLI `start` → exitCode 1 (как в существующем 'broken profiles refuse a new run and name the errors', который остаётся). Парный: 'a broken role file gives errors and no roles' (`edit('roles/scout.md', () => 'broken')` → ok false, errors содержат 'roles/scout.md', в ответе нет roles/chains)."
  - criterion: "Тест: идущий run продолжает на прежней версии профиля."
    proof: "Уже есть: test/profile-versions.test.ts › 'an in-flight run keeps the profile it started with' и 'an in-flight run keeps working while profiles are broken' — не переписываются, запускаются как доказательство. В новый тест ниже добавлено только утверждение про RPC."
  - criterion: "Вкладка показывает фактические условия перехода (when.status) и лимит доработок из того же описания, которым пользуется движок; у shipper → watcher видно условие ok."
    proof: "test/profile-versions.test.ts › 'the profiles RPC agrees with the engine on transitions': для каждой цепочки из ответа RPC и каждого её перехода `decide(chain, from, to, when ?? null).ok === true`, а для переходов с when ещё `decide(..., otherStatus)` даёт `condition_not_met` с тем же `required`; maxRework равен значению из файла (3); у implement есть переход `{ from: 'shipper', to: 'watcher', when: 'ok', rework: false }`, у `watcher→worker` — `when: 'fix', rework: true`. test/profiles-panel.test.tsx › 'the panel shows when conditions and the rework limit' (в строке перехода shipper → watcher виден текст `ok`, в строке watcher → worker — `fix` и метка rework, в заголовке цепочки `max rework 3`)."
  - criterion: "UI показывает ошибку текущих файлов при продолжающемся старом run."
    proof: "test/profile-versions.test.ts › 'the profiles RPC shows the errors of the current files while an in-flight run continues': startRun implement; ломаем Profiles.md → RPC ok false с errors; scout этого run'а спавнится, `orch_report` ok, `orch_transition planner` ok (тот же сценарий, что в существующем тесте), `getRun(...).profileVersion` не изменился; затем валидная правка `roles/scout.md` (model: edited-model) → RPC ok true и показывает edited-model (текущие файлы, не снимок), а `threads.spawn` старого run'а по-прежнему получил прежнюю модель. test/profiles-panel.test.tsx › 'load errors replace the roles and say that runs in flight continue' (rpc возвращает ok false → список errors, роли не показаны, видна фраза про отказ новых run'ов и про продолжение идущих)."
  - criterion: "Скриншот вкладки приложен к тикету."
    proof: "Ручной шаг Manager'а: после merge ветки ticket/orch-8 в эпик `bb plugin build .`, установка/перезагрузка плагина, browser-automation открывает /plugins/orchestrator/profiles, скриншот прикладывается к ORCH-8. Тестом не доказывается."
out_of_scope:
  - "Выбор моделей и профилей ролей по A/B (ORCH-13): вкладка показывает то, что лежит в файлах, и ничего не знает про матрицу моделей."
  - "Редактирование профилей в UI (спека, Out of Scope): вкладка только читает."
  - "Вкладка Runs, таймлайн и метрики (ORCH-9); показ активных run'ов на вкладке Profiles."
  - "Показ прозы из тела Profiles.md (разделы '## research' и т. п.): показываются frontmatter-описание цепочек и тела ролей."
  - "Показ последней рабочей версии профилей при ошибке: при ошибке загрузки RPC отдаёт только ошибки (так же отвечает загрузчик)."
  - "Автообновление вкладки при правке файлов (watcher файловой системы): обновление при открытии и кнопкой Refresh."
  - "Изменение загрузчика профилей, схемы, ролей, Profiles.md и семантики переходов: ORCH-8 только читает то, что уже есть."
  - "Рендер Markdown в телах ролей: тело показывается как предформатированный текст."
  - "Скриншот и любой push, PR, GitHub."
---

# ORCH-8 — UI: вкладка Profiles

Все команды — из корня worktree. Тесты, typecheck и сборка — через `~/.codex/shared/bin/heavy` (npm). Комментариев в коде нет. В этом worktree нет `node_modules`: первым шагом `~/.codex/shared/bin/heavy npm ci`.

## Что есть сейчас (опорные факты)

- Описание профилей одно: `engine/profiles/load.ts` (`loadProfiles(root)`, `loadProfilesFromSnapshot`) возвращает `{ ok: true, roles: Map<string, RoleDef>, chains: Map<string, ChainDef>, version, files }` или `{ ok: false, errors }`. `RoleDef`/`ChainDef` — `engine/profiles/schema.ts` (`conditions` = `"from>to" → status`, `maxRework`, `transitions`, `terminals`, `states`).
- Движок читает ТЕКУЩИЕ файлы через `profilesOf(context)` (`engine/context.ts`, `loadProfiles(context.root)`, без кэша) и снимок run'а через `profilesOfRun(run)`. `orch_start_run` и CLI `start` при битых файлах отказывают текстом `profiles are invalid:\n<errors>` (`engine/start.ts:116-117`). Это уже покрыто тестом `'broken profiles refuse a new run and name the errors'`.
- Обратное ребро определяет `isBackEdge(chain, from, to)` в `engine/transitions.ts` (индекс цели в `states` меньше индекса источника, терминалы не считаются). `decide()` проверяет переход и when.
- RPC движка: `engine/rpc.ts` (`engineRpcContract` с `orchGetRun`, `registerRpc(context)`); `bb.rpc.register` вызывается несколькими контрактами (Command Center, tracker, engine), `harness.callRpc(name, input)` вызывает любой.
- UI: `app.tsx` регистрирует `app.slots.navPanel` для `inbox` (Orchestrator) и `tasks` (Tracker); данные берёт `useRpc<typeof rpcContract>()` + `rpc.call(...)` в эффекте. Тесты UI — `tracker/app.test.tsx` (`loadPluginApp`, `renderSlot`, jsdom).
- `vitest.config.ts` подхватывает `test/**/*.test.ts` и `tracker/**/*.test.{ts,tsx}`: `.tsx` в `test/` сейчас не запускается.
- Mermaid и Markdown-рендерера в зависимостях нет (`markdown-it` лежит только транзитивно).
- Тело роли — это её prompt (`RoleDef.body`); модели ролей временно claude-code / claude-sonnet-5-5 / medium до ORCH-13, вкладка читает их из файлов и ничего не зашивает.

## Решения плана

1. **Один источник.** Парсит только `engine/profiles/load.ts`. Новый `engine/profiles/view.ts` (`profilesView(result: LoadResult)`) переводит `LoadResult` в DTO для RPC: никакого второго парсера YAML/Markdown, UI получает готовые поля. Рёбра доработок помечает тот же `isBackEdge`, текст Mermaid строит `chainDiagram` на сервере и отдаёт в ответе (`diagram`), UI его только рисует.
2. **RPC `orchGetProfiles`** (input `z.null()`, как `list` у Command Center; output — `z.discriminatedUnion('ok', …)`), в том же `engineRpcContract` и `registerRpc`. Ответ `ok: true`: `{ version, roles[], chains[] }`; роль: `id, provider, model, reasoning, skills, writes, longLived, artifact, verdict: { status[], fields: { name, type, required }[] } | null, body, chains[]` (в каких цепочках участвует; manager — пустой список); цепочка: `id, initial, states[], terminals[], maxRework, transitions: { from, to, when: string | null, rework: boolean }[], diagram`. Ответ `ok: false`: `{ errors: string[] }`. Роли и цепочки отсортированы по id (роли) и по порядку объявления (цепочки).
3. **Где живёт вкладка.** Новая `navPanel` `id: 'profiles'`, `path: 'profiles'`, `title: 'Profiles'` рядом с `inbox` и `tasks` (URL `/plugins/orchestrator/profiles`); ORCH-9 добавит `runs` так же. Файлы: `components/profiles/ProfilesPanel.tsx` (+ `MermaidDiagram.tsx`).
4. **Раскладка вкладки.** Шапка: версия профилей (короткий SHA) и кнопка Refresh. Блок ошибок (если `ok: false`): список errors, фраза «New runs are refused until the files are fixed. Runs in flight continue on the version they started with.», ролей и цепочек нет. Иначе раздел Roles (карточка: id, provider/model/reasoning, skills, writes, long-lived, artifact, статусы verdict и поля, тело роли предформатированным текстом, цепочки роли) и раздел Chains (на цепочку: initial, `max rework N`, таблица переходов `from → to` с when и меткой rework, схема).
5. **Схема.** `chainDiagram(chain)` даёт `flowchart LR`; узлы `s0..sN` в порядке `states` (подпись в кавычках, терминалы `(["done"])`), ребро `sA --> sB` или `sA -->|"ok"| sB`; обратное ребро `sA -.->|"rework: plan_invalid"| sB` (без when: `-.->|"rework"|`). Рёбра в `blocked` рисуются как остальные. Порядок рёбер детерминирован.
6. **Битые профили и идущий run.** Отказ `orch_start_run` уже есть. Новое — RPC отдаёт ошибки ТЕКУЩИХ файлов независимо от run'ов; снимок run'а не меняется (проверка `profileVersion` и параметров `threads.spawn`).
7. **Рендер схемы (зависит от вопроса 1).** При согласии: `mermaid` как dependency, `await import('mermaid')` в эффекте `MermaidDiagram`, `initialize({ startOnLoad: false, securityLevel: 'strict' })`, `render(id, text)` → SVG; при ошибке или пока грузится — текст схемы в `<pre>`. Тест подменяет модуль.

## Шаги (TDD; после каждого шага — адресный прогон и коммит)

### Шаг 0. Базовая линия
- `~/.codex/shared/bin/heavy npm ci`; `~/.codex/shared/bin/heavy npx vitest run test/profile-versions.test.ts test/shipped-profiles.test.ts` — зелёные до изменений.

### Шаг 1. Генератор схемы (RED → GREEN)
- RED: `test/profile-diagram.test.ts` — тесты из acceptance 1 (импорт `chainDiagram` из `../engine/profiles/diagram`, настоящие цепочки из `loadProfiles(resolve('.'))`, множество пунктирных рёбер сравнивается с `isBackEdge` из `../engine/transitions`). Запуск `~/.codex/shared/bin/heavy npx vitest run test/profile-diagram.test.ts` — падает (модуля нет).
- GREEN: `engine/profiles/diagram.ts` — `export function chainDiagram(chain: ChainDef): string` по решению 5; подпись when берётся из `chain.conditions[loopKey(from, to)]`; экранирование `"` → `#quot;`.
- Коммит: `feat: Mermaid text for a profile chain`.

### Шаг 2. Представление и RPC (RED → GREEN)
- RED: в `test/profile-versions.test.ts` три новых теста через host (`callRpc('orchGetProfiles', null)`): `'the profiles RPC agrees with the engine on transitions'` (на настоящих профилях, `makeRoot()`), `'the profiles RPC and orch_start_run report the same errors for broken files'` (+ парный про `roles/scout.md`), `'the profiles RPC shows the errors of the current files while an in-flight run continues'` — сценарии из acceptance. Падают: метода нет.
- GREEN: `engine/profiles/view.ts` (`profilesView`), `engine/rpc.ts` — `orchGetProfiles` в `engineRpcContract` и обработчик `orchGetProfiles: () => profilesView(profilesOf(context))` (импорт `profilesOf` из `./context`, он уже экспортируется).
- Проверка: `~/.codex/shared/bin/heavy npx vitest run test/profile-versions.test.ts test/profile-diagram.test.ts`; существующие тесты файла зелёные без правок.
- Коммит: `feat: profiles RPC for the Profiles tab`.

### Шаг 3. Конфигурация тестов UI
- `vitest.config.ts`: в `include` добавить `test/**/*.test.tsx`. Проверка: `heavy npx vitest run --reporter=dot` на одном тривиальном `.tsx` не нужна — `test/profiles-panel.test.tsx` из шага 4 сам станет доказательством.

### Шаг 4. Панель (RED → GREEN)
- RED: `test/profiles-panel.test.tsx` (`// @vitest-environment jsdom`, `vi.mock('mermaid', …)` если вопрос 1 решён в пользу библиотеки): `'registers a Profiles nav panel next to Orchestrator and Tracker'` (`app.navPanels` содержит `id 'profiles'`, `path 'profiles'`, прежние `inbox` и `tasks` на месте); `'the panel lists roles with their settings and body'`; `'the panel shows when conditions and the rework limit'`; `'load errors replace the roles and say that runs in flight continue'`; `'Refresh loads the profiles again'` (stub RPC возвращает сначала ok, потом ошибки); `'the diagram text from the RPC is handed to Mermaid'` и `'a failing Mermaid render falls back to the diagram text'`. Ответ ok строится `profilesView(loadProfiles(resolve('.')))`. Падает: панели нет.
- GREEN: `components/profiles/ProfilesPanel.tsx`, `components/profiles/MermaidDiagram.tsx`; в `app.tsx` — `app.slots.navPanel({ id: 'profiles', title: 'Profiles', icon: <BbIconName, проверяется typecheck'ом>, path: 'profiles', component: ProfilesPanel })`; данные `useRpc<typeof engineRpcContract>().call('orchGetProfiles', null)` в эффекте по образцу `useCommandCenter`. Стили — существующие классы Tailwind и vendored `@tracker-ui` компоненты.
- Проверка: `~/.codex/shared/bin/heavy npx vitest run test/profiles-panel.test.tsx tracker/app.test.tsx`.
- Коммит: `feat: Profiles tab with roles, chains and Mermaid diagram`.

### Шаг 5. Зависимость Mermaid (только после ответа на вопрос 1)
- `~/.codex/shared/bin/heavy npm install mermaid` (package.json, package-lock.json), затем `bb plugin build .`: сборка должна принять динамический `import('mermaid')`. Если сборка не принимает или бандл раздувается неприемлемо — остановиться и вернуть вопрос, не обходить.
- Если пользователь выбрал вариант без библиотеки: шаг пропускается, `MermaidDiagram` показывает только текст схемы, а тест рендера заменяется на проверку текста.

### Шаг 6. Документация и финальные проверки
- `README.md`: строка о вкладке Profiles (источник данных, что битые профили блокируют новые run'ы).
- Гейты: `~/.codex/shared/bin/heavy npm test` (весь набор, по решению эпика), `~/.codex/shared/bin/heavy npm run typecheck`, `bb plugin build .` — все 0.
- Ручной шаг Manager'а (не worker'а): скриншот вкладки после merge.

## Проверка на самопротиворечия

- Acceptance 3 доказывается существующими тестами; новый тест шага 2 только добавляет RPC-утверждение, поэтому «переиспользовать test/profile-versions.test.ts» выполнено без копирования helper'ов (новые тесты живут в том же файле, helper'ы `makeRoot`/`edit` остаются локальными).
- Scope не содержит `engine/profiles/load.ts`, `schema.ts`, `roles/**`, `profiles/Profiles.md`: загрузчик и описание не меняются, значит второго парсера нет. `engine/transitions.ts` только импортируется.
- `package.json`/`package-lock.json` в scope только ради вопроса 1; без ответа worker их не трогает.
- `vitest.config.ts` в scope ради запуска `.tsx` в `test/`; других правок конфигурации нет.
- Один активный writer: worker; ни push, ни PR.
