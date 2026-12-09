---
ticket: ORCH-2
epic: ORCH-1
base: ticket/orch-2
upstream: "get-bb/bb@e2445b06cf7e37a233c074d3c9abfc65d5497684 (2026-12-07), plugins/tasks v0.1.2, MIT"
scope:
  - package.json
  - package-lock.json
  - tsconfig.json
  - vitest.config.ts
  - server.ts
  - app.tsx
  - README.md
  - test/**
  - tracker/**
  - nav-badge.ts
  - card-parts.tsx
  - CardViewer.tsx
  - components/**
  - lib/**
  - hooks/**
seams:
  - "seam 1 — SDK testing host: новый test/tracker.test.ts активирует корневой server.ts через createFakePluginHost({ pluginId: 'orchestrator' }) из @get-bb/plugin-sdk/testing. Входы: harness.runCli(['task', …]), harness.callRpc(...). Выходы: код выхода и stdout/stderr CLI, RPC board, inspection.registrations (CLI, agentTools, rpcMethods), промпты threads.spawn. Пишется первым и до порта красный."
  - "seam 2 — апстрим-тесты трекера как есть: 30 файлов tracker/**/*.test.{ts,tsx}, байт в байт равные апстриму, гоняются корневым vitest.config.ts (globalSetup @get-bb/plugin-sdk/testing/vitest-global-setup, setupFiles ./tracker/vitest.setup.ts, jsdom через прагму в файлах)."
  - "seam 3 — регрессия ORCH-12: test/manifest.test.ts, test/no-graph-studio.test.ts и test/plugin-activation.test.ts остаются зелёными. В plugin-activation меняется только setup хелпера dispatchedCard: задача заводится в трекере вместо стаба plugins.callRpc. Ассерты не трогаются."
  - "seam 4 — верность апстриму (shell): сравнение tracker/ с клоном апстрима на зафиксированном коммите, команды в шаге 7."
  - "seam 5 — бандл: `bb plugin build .` собирает server и app с vendored-кодом и алиасами."
acceptance:
  - criterion: "Решение по spike `@bb/shared-ui` зафиксировано комментарием в тикете."
    proof: "`bb tasks show ORCH-2`: в комментариях есть решение пользователя (вариант A, SDK 0.6.240), его записал Manager. Worker этот пункт не дублирует."
  - criterion: "Апстрим-тесты трекера перенесены и зелёные."
    proof: "Шаг 7, проверка 1: все 30 апстрим-тестов в tracker/ байт в байт равны апстриму (`cmp`, пустой вывод). `~/.codex/shared/bin/heavy npm test` с exit 0, в выводе есть все 30 файлов tracker/**/*.test.* skipped/todo только те, что помечены в самих апстрим-файлах."
  - criterion: "Подзадачи эпика возвращаются в порядке сортировки, это покрыто тестом."
    proof: "test/tracker.test.ts › 'epic subtasks come back in sort order': до шага 4 красный (команды `task` нет), после зелёный. Порядок подзадач в выводе `task show <EPIC> --json` отличается от порядка создания (S3 перемещён перед S1 через RPC boardMove) и совпадает с ручной сортировкой трекера."
  - criterion: "CLI-неймспейс плагина не конфликтует с `bb tasks`."
    proof: "test/tracker.test.ts › 'tracker CLI lives under bb orchestrator task': плагин регистрирует ровно один CLI с именем `orchestrator`; `task --help`, help подкоманды и ошибка неизвестной подкоманды дают `bb orchestrator task` и не содержат подстроки `bb tasks`. 'dispatch and wake briefs point at bb orchestrator task': в промптах threads.spawn нет `bb tasks`. Ручная проверка после установки (её делает Manager): `bb tasks show ORCH-2` по-прежнему отвечает builtin-трекер."
  - criterion: "Задача, созданная через CLI плагина, видна на доске плагина."
    proof: "test/tracker.test.ts › 'task created through the plugin CLI shows on the plugin board': `task project create` → `task create` → callRpc('board') содержит карточку kind 'task' с этим title, без стаба plugins.callRpc."
  - criterion: "Лицензия и копирайт апстрима сохранены."
    proof: "`cmp tracker/LICENSE \"$U_ROOT/LICENSE\"` — пусто (MIT, `Copyright (c) 2026 Michael Yong`). tracker/UPSTREAM.md называет репозиторий, коммит, скопированные пути (включая vendor) и список локальных патчей. README.md ссылается на tracker/LICENSE."
  - criterion: "Тесты ORCH-12 и typecheck зелёные на SDK 0.6.240."
    proof: "`~/.codex/shared/bin/heavy npm test` и `~/.codex/shared/bin/heavy npm run typecheck` с exit 0. В package.json `@get-bb/plugin-sdk` 0.6.240, scripts.typecheck по-прежнему `tsc -p .`. Вывод приложить к отчёту."
  - criterion: "Плагин собирается."
    proof: "`bb plugin build .` с exit 0, dist/server.js и dist/app.js созданы (dist/ в .gitignore)."
out_of_scope:
  - "Регистрация mention-провайдера трекера (registerMentions): код и mentions.test.ts переносятся, но в рантайме не подключаются, иначе в композере будет два провайдера задач."
  - "Thread-таб `task` и message directive `task` (views/embed): код и embed.test.tsx переносятся, но в корневом app.tsx не регистрируются, чтобы не дублировать таб и директиву builtin Tasks."
  - "Skill `tasks`, README.md, PLUGIN_OVERVIEW.md и attachments/README.md апстрима: не копируются, в manifest нет ключа `bb.skills`."
  - "Проект трекера по умолчанию и выбор префикса для боевых задач оркестратора: трекер стартует пустым, проект заводит тикет, которому он нужен (ORCH-3/ORCH-7/ORCH-10)."
  - "Миграция содержимого builtin BB Tasks в трекер (после MVP)."
  - "orch_* tools, run store, Profiles.md."
  - "Слияние или дедупликация 9 разошедшихся файлов shared-ui с components/ форка CC. Файлы nav-badge.ts, card-parts.tsx, CardViewer.tsx, components/**, lib/**, hooks/** в scope только ради совместимости с SDK 0.6.240 (шаг 2), других правок в них нет."
  - "Визуальная доводка UI трекера и скриншоты; установка плагина (её делает Manager после merge)."
  - "Удаление комментариев из перенесённого апстрим-кода."
  - "Поведение notify и голосовая грамматика lib/voice-command.ts."
  - "Изменения в builtin tasks, ~/Desktop/dev/bb-plugin-command-center и установленном command-center."
  - "push, PR, GitHub."
---

# ORCH-2 — Tracker fork from BB Tasks

## Итог spike и решение

Источник: `get-bb/bb@e2445b0` (2026-12-07), `plugins/tasks` версии 0.1.2. Установленный builtin `tasks@0.1.2` той же версии.

| Что | Файлы | Строки |
|---|---|---|
| Весь плагин (`.ts/.tsx`) | 109 | 34 970 |
| Замыкание `server.ts` | 24 | 9 287 |
| Shared-ui, которую тянет UI | 30 + 1 icon из `packages/plugin-registry/flavors` | ≈4 670 |
| `@bb/domain`, транзитивно | 2 (`machine-icon.ts`, `machine-kind.ts`) | — |
| Апстрим-тесты | 30 (12 серверных, 18 UI) | — |

Сервер от shared-ui не зависит. Порог «~15 файлов» превышен, поэтому решение принимал пользователь. Он выбрал (комментарий Manager'а в ORCH-2):

1. **Вариант A:** переносим апстрим целиком (сервер, UI, все 30 тестов как есть), а shared-ui, domain и icon кладём vendored-копией.
2. **SDK:** поднимаем `@get-bb/plugin-sdk` с 0.4.34 до 0.6.240. В 0.4.34 нет `testing/vitest-global-setup`, а апстрим требует `bbPluginSdk >=0.6.160`.

## Контекст (проверено planner'ом)

- **RPC.** В RPC-контрактах апстрима ≈44 метода, у доски оркестратора 33. Пересечений нет. `bb.rpc.register` вызывается по одному разу на контракт.
- **Agent tools и skills.** Agent tools и `agentConfigurationProvider` апстрим не регистрирует. Skill подключается только ключом manifest `bb.skills`.
- **CLI.** SDK держит один CLI на плагин: `PluginCliRegistration { name, summary, commands, run(argv, ctx) }`. `defineCli` требует `name` вида `[a-z0-9-]+` и сам пишет help как `bb <name> …`. Апстрим регистрирует `name: "tasks"`, у оркестратора CLI `orchestrator`, команды `task` в нём нет.
- **Хардкод `bb tasks` в апстриме.**
  - Строки встречаются в `cli/index.ts` (11 мест), `delegate/index.ts` (2), `mentions/index.ts` (2), `steer/index.ts` (1), `views/detail/threads.tsx` (1).
  - Тесты проверяют эти строки дословно: `cli.test.ts` (18 мест), `delegate.test.ts` (2), `mentions.test.ts` (5), `steer.test.ts` (1). Строку из `threads.tsx` ни один тест не проверяет.
- **БД.** И доска, и трекер пишут в одну `bb.storage.database()`. Таблицы не пересекаются:
  - доска: `items`, `requests`, `request_comments`, `card_workers`, `archived_cards`, `notify_state`;
  - трекер: `tasks`, `projects`, `folders`, `labels`, `task_labels`, `task_threads`, `comments`, `attachments`, `presets`, `task_key_aliases`, `task_list_revision`, `schema_version`.
  
  Механизмы миграций тоже разные: у SDK `bb.storage.migrate` пишет в `_bb_migrations`, у трекера своя таблица `schema_version`. Трекер включает `PRAGMA foreign_keys = ON` на общем соединении; у таблиц доски внешних ключей нет.
- **Доска читает задачи** через `tasksCall` (`server.ts` ~1531) → `bb.sdk.plugins.callRpc({ pluginId: "tasks" })`. Используются методы `listTasks`, `listTaskThreads`, `listTaskPullRequests`, `listComments`, `getTaskByKey`, `getTask`, `boardMove`, `createComment`, `taskThreadsAttach`. Все они есть в `tasksRpcContract` трекера, а `api/index.ts` экспортирует `registerHandlers(bb, store)`, который возвращает эти обработчики.
- **Брифы доски** велят воркерам `bb tasks create/attach/update/comment`: `server.ts` ~1405, ~1421, ~1424, ~2825. Кроме того, есть RPC `installTasksPlugin` и баннер `tasksMissing` в `app.tsx` ~1113.
- **Алиасы.** В корневом tsconfig `"@/*": ["./*"]` (компоненты форка CC), а у апстрима `@/*` указывает на `packages/shared-ui/src/*`, и `@/components/ui/icon` — на icon из flavors.
  - В апстрим-исходниках 104 импорта через `@/` в 28 нетестовых файлах.
  - Vendored-файлы shared-ui между собой импортируются относительно, кроме `@bb/domain` (только типы `MachineOsMark`, `MachineKind`) и `@bb/domain/machine-icon` (значения).
  - Апстрим-тесты используют `@/` в четырёх импортах. Это только строковые константы `COMPACT_VIEWPORT_QUERY` (`row`, `list-preference.persistence`, `sorting`) и `POINTER_COARSE_QUERY` (`editor`). В `components/` форка CC они равны апстримным: `use-compact-viewport.tsx` совпадает байт в байт, `POINTER_COARSE_QUERY = "(pointer: coarse)"`.
- **9 из 30 файлов shared-ui есть в форке CC, но разошлись:** button, coarse-pointer-sizing, dialog (269 строк diff), use-pointer-coarse, icon (616), input, useBrowserDimmingModal, portal-scope, utils. Десятый, use-compact-viewport, совпадает.
- **Тесты ORCH-12.**
  - `no-graph-studio` сканирует все `*.ts/*.tsx` вне `.git`, `node_modules`, `dist`, `docs`, `test`, то есть и `tracker/`. В апстриме и во vendored-файлах совпадений с его регулярным выражением нет (проверено).
  - `manifest.test.ts` требует, чтобы `scripts.typecheck` был `tsc -p .` и в manifest не было `bb.skills`.
  - `plugin-activation.test.ts` › `dispatchedCard` подменяет задачи стабом `plugins.callRpc`.
- **Тестовое окружение.** UI-тесты апстрима сами объявляют `// @vitest-environment jsdom`. Апстримный `vitest.config.ts` окружение не задаёт, а задаёт `resolve.tsconfigPaths: true`, globalSetup SDK, `setupFiles: ./vitest.setup.ts` (с проверкой `typeof window`) и `testTimeout: 20_000`.
- **Подзадачи.** В CLI `create` есть `--parent`, а `show --json` отдаёт `subtasks`, которые собирает `listTasks({ parentTaskId })` в ручной сортировке трекера (project, status, position). RPC `boardMove { taskId, status, beforeTaskId?, afterTaskId? }` меняет `position`.
- **Лицензия.** У апстрима корневой `LICENSE` — MIT, `Copyright (c) 2026 Michael Yong`. У `packages/shared-ui`, `domain` и `plugin-registry` своих лицензий нет, на них распространяется корневая.

## Решения

1. **Раскладка.** Всё, что пришло из апстрима, лежит в `tracker/`, отдельно от кода форка CC.

   | Путь | Содержимое |
   |---|---|
   | `tracker/<as upstream>` | 108 `.ts/.tsx` из `plugins/tasks`: всё, кроме `vitest.config.ts`. Внутри и `server.ts`, и `app.tsx` апстрима: на них ссылаются тесты (`server.test.ts`, `cli.test.ts`, `app.test.tsx`) |
   | `tracker/vendor/shared-ui/src/…` | 30 файлов shared-ui по путям апстрима, байт в байт: `components/ui/{archive-icon.ts,button.tsx,coarse-pointer-sizing.ts,command.tsx,confirm-delete-dialog.tsx,context-menu.tsx,delayed-loading.tsx,dialog.tsx,dropdown-menu.tsx,hover-reveal.ts,icon-extended.tsx,icon-registry.ts,icon.tsx,input.tsx,machine-icon.tsx,machine-os-mark-paths.ts,machine-os-marks.ts,popover.tsx,select.tsx,skeleton.tsx,tabs.tsx,textarea.tsx,tooltip.tsx}`, `components/ui/hooks/{use-compact-viewport.tsx,use-pointer-coarse.ts}`, `hooks/useBrowserDimmingModal.ts`, `lib/{ime-keyboard.ts,portal-scope.ts,shared-resize-observer.ts,utils.ts}` |
   | `tracker/vendor/plugin-registry/flavors/components/ui/icon.tsx` | icon из flavors, байт в байт |
   | `tracker/vendor/domain/src/{machine-icon.ts,machine-kind.ts}` | байт в байт |
   | `tracker/vendor/domain/src/index.ts` | **новый** файл в две строки: `export * from "./machine-icon";` и `export * from "./machine-kind";`. Он заменяет корневой `@bb/domain`, где 84 реэкспорта |
   | `tracker/LICENSE` | корневой LICENSE апстрима, байт в байт |
   | `tracker/UPSTREAM.md` | репозиторий, коммит, скопированные пути, список патчей P1–P4, команды проверки из шага 7 |
   | `tracker/register.ts`, `tracker/shared/cli-name.ts` | новый код оркестратора, без комментариев |

   Если tsc или vitest потребуют ещё файл апстрима, его разрешено докопировать с того же коммита в `tracker/vendor/` по тому же пути и записать в UPSTREAM.md. Ради трекера файлы в `components/`, `lib/`, `hooks/` форка CC не меняются; допустимы только правки совместимости с SDK 0.6.240 (шаг 2). 9 разошедшихся файлов просто существуют в двух копиях: UI трекера берёт vendored, доска — свои.

2. **Алиасы — одна TS-программа, `tsc -p .` остаётся.** Отдельный tsconfig для `tracker/` не подходит: корневая программа идёт по импортам в `tracker/`, разрешила бы `@/` корневыми paths и подсунула трекеру компоненты CC; кроме того, `manifest.test.ts` фиксирует `typecheck: "tsc -p ."`. Поэтому:
   - в корневой `tsconfig.json` к существующему `"@/*": ["./*"]` добавляются:
     - `"@tracker-ui/components/ui/icon": ["./tracker/vendor/plugin-registry/flavors/components/ui/icon.tsx"]`
     - `"@tracker-ui/*": ["./tracker/vendor/shared-ui/src/*"]`
     - `"@bb/domain": ["./tracker/vendor/domain/src/index.ts"]`
     - `"@bb/domain/machine-icon": ["./tracker/vendor/domain/src/machine-icon.ts"]`
   - `include` дополняется `"tracker"`;
   - **патч P1:** в нетестовых файлах `tracker/` (кроме `vendor/`) спецификаторы `"@/…"` механически меняются на `"@tracker-ui/…"`, остальной текст строки не трогается;
   - тестовые файлы не меняются. Четыре их импорта `@/components/ui/hooks/…` разрешаются в `components/ui/hooks/…` форка CC, где те же значения констант (см. контекст). Ассертам нужна только строка media query.

3. **Остальные локальные патчи апстрима** (тесты не меняются):
   - **P2.** Новый `tracker/shared/cli-name.ts`: `tasksCliCommand()` возвращает текущий префикс команды (по умолчанию `"bb tasks"`), `configureTasksCliCommand(next)` его меняет. Литерал `bb tasks` заменяется на `tasksCliCommand()` во всех местах `cli/index.ts`, `delegate/index.ts` и `steer/index.ts`. `mentions/index.ts` не патчится, потому что в рантайме не подключается (решение 4). В тестах конфигурацию никто не меняет, значит, они видят `bb tasks`, как в апстриме.
   - **P3.** `cli/index.ts` дополнительно экспортирует `tasksCliSpec(bb, store, status): PluginCliSpec`, то есть объект, который сейчас передаётся в `defineCli`. `registerTasksCli` превращается в `bb.cli.register(defineCli(tasksCliSpec(bb, store, status)))`, поведение не меняется.
   - **P4.** В `views/detail/threads.tsx` текст «re-attach it with bb tasks attach» меняется на `bb orchestrator task attach`. UI живёт только в этом плагине, а тестами строка не проверяется.

4. **Сборка сервера — `tracker/register.ts`.** Экспортирует `registerTracker(bb)` (async). Функция:
   - вызывает `configureTasksCliCommand("bb orchestrator task")`;
   - регистрирует `createStore`, `registerTasksApi`, `registerAttachments(bb, store.tasks)`, `registerDelegation` и `registerLifecycle`;
   - **не** регистрирует `registerMentions` (дубль провайдера задач в композере) и апстримный `ping`;
   - возвращает:
     - `cli` — результат `defineCli` из `tasksCliSpec(...)` с `name: "orchestrator"`, где ключи `commands` получают префикс `"task "`, и `status` = `{ name: "Tracker", version: TASKS_PLUGIN_VERSION }`;
     - `call(method, input)` — внутрипроцессный вызов `registerHandlers(bb, store)[method]`: вход парсится через `tasksRpcContract[method].input`, выход через `.output`.

   Корневой `server.ts` вызывает `registerTracker(bb)` до регистрации своих RPC и CLI. Апстримная функция `plugin` из `tracker/server.ts` в рантайме не используется.

5. **CLI — `bb orchestrator task …`.** Отдельного CLI `tasks` нет. В `run(argv, ctx)` CLI `orchestrator` вызовы с `argv[0] === "task"` целиком уходят в `tracker.cli.run(argv, ctx)`, а `tracker.cli.commands` дописывается в список `commands` оркестратора. `bb orchestrator task --help` печатает команды трекера и завершается с exit 0. Если `defineCli` сам так не умеет, worker добавляет запись `"task"` с перечнем подкоманд по образцу апстримного `groupCommand`. Нигде в выводе трекерного CLI нет `bb tasks`.

6. **Доска читает задачи из своего трекера, внутри процесса.**
   - Тело `tasksCall` становится `tracker.call(method, input)` с прежним `outputSchema.parse`, без `bb.sdk.plugins.callRpc`. Самовызов RPC через хост не проверен, а внутрипроцессный вызов детерминирован и тестируется в seam 1.
   - Удаляются RPC `installTasksPlugin`, поле `tasksMissing` (server и app) и `isPluginInstalled`, если он становится сиротой: трекер всегда в процессе, а установка builtin tasks с этой доски была бы ошибкой.
   - В брифах `server.ts` (~1405, ~1421, ~1424, ~2825) `bb tasks <cmd>` заменяется на `bb orchestrator task <cmd>`.
   - `tasksError` остаётся.

7. **UI трекера — отдельная nav-панель рядом с доской.** В корневом `app.tsx`, после существующего `navPanel "inbox"`, регистрируются:
   - `app.slots.navPanel({ id: "tasks", title: "Tracker", icon: "ListTodo", path: "tasks", component: TasksAppShell, experimental_useBadge: useTasksBadge })`. Id и path `tasks` нужны, потому что `shell/routes.ts` (`PANEL_PATH`) и `new-task-requests.ts` ведут на панель `"tasks"` (id в пределах плагина);
   - `app.slots.experimental_tab({ context: { kind: "nav-panel", panelId: "tasks" }, availability: "fixed", id: "navigation", title: "Navigation", icon: "ListTodo", component: TasksNavigationPanel, layout: "flush" })`;
   - `app.commands.register({ id: "new-task", … run: requestNewTask })`, как в апстриме (scope `pluginPage`).

   Компоненты импортируются из `./tracker/shell/*`. Thread-таб `task` и `messageDirective` не регистрируются. Доска (`inbox`) не меняется, кроме удаления баннера `tasksMissing`.

8. **Хранилище.** Отдельной базы и префиксов таблиц нет: трекер пишет в ту же `bb.storage.database()`, что и доска. Так требует спека («Everything sits in one database»), а коллизий нет (см. контекст).

9. **Префикс ORCH.** Технического конфликта нет: у трекера своя база, и уникальность префикса проверяется внутри неё. Но ключ ORCH-n в двух трекерах означал бы разные задачи, и агент с `bb tasks comment ORCH-3` молча изменил бы чужую. Поэтому проект по умолчанию не создаётся. Тесты используют свои префиксы (`T`, `OT`). Для боевого проекта оркестратора рекомендуется префикс, отличный от `ORCH` (открытый вопрос к Manager'у).

10. **SDK и зависимости.**
    - `@get-bb/plugin-sdk` фиксируется на `0.6.240`, `engines.bbPluginSdk` становится `>=0.6.160` (порог апстрима; builtin tasks с таким порогом уже работает на хосте).
    - В `dependencies` добавляются из апстрима: `@tiptap/{core,extension-bubble-menu,extension-image,extension-link,extension-list,extension-table,extensions,pm,starter-kit,suggestion}`, `prosemirror-markdown`, `tiptap-markdown`. Обновляются `@hugeicons/core-free-icons` (`~4.4.0`), `@hugeicons/react` (`^1.1.10`) и `zod` (`^4.6.7`).
    - Для shared-ui добавляются `@radix-ui/react-{context-menu,dropdown-menu,popover,select,tabs,tooltip}` и `cmdk`.
    - В `devDependencies`: `@testing-library/react`, `@testing-library/dom`, `jsdom`, `react`, `react-dom`, `@types/react-dom`.
    - Для пакетов, которые есть в апстримном `package.json` (включая `better-sqlite3` и `@types/better-sqlite3`), берутся диапазоны апстрима.
    - Если upstream-код не проходит `tsc` из-за ошибок в сторонних `.d.ts`, ставится `skipLibCheck: true` (как в апстриме). Если ошибки вызваны версией TypeScript, `typescript` поднимается до версии апстрима. Ошибки в коде трекера чинить правкой апстрима нельзя: это `plan_invalid`.
    - Установка — `npm install`, коммитится `package-lock.json`.

11. **`vitest.config.ts` (новый, в корне).**
    - `resolve.tsconfigPaths: true`;
    - `test.globalSetup: ["@get-bb/plugin-sdk/testing/vitest-global-setup"]`;
    - `test.setupFiles: ["./tracker/vitest.setup.ts"]`;
    - `test.include: ["test/**/*.test.ts", "tracker/**/*.test.{ts,tsx}"]`;
    - `test.exclude: ["node_modules/**", "dist/**"]`;
    - `testTimeout: 20_000`.

    Окружение по умолчанию — node, jsdom включают прагмы в файлах. Скрипты в `package.json` не меняются (`vitest run`, `tsc -p .`).

12. **Лицензия.** `tracker/LICENSE` — копия апстрима байт в байт, она покрывает весь `tracker/**`, включая vendor. В README.md раздел «Tracker» сообщает, что код форкнут из get-bb/bb под MIT, и ссылается на `tracker/LICENSE` и `tracker/UPSTREAM.md`. Копирайт в файлах апстрима не трогается.

13. **Комментарии.** Правило «без комментариев в коде» относится к коду оркестратора: `tracker/register.ts`, `tracker/shared/cli-name.ts`, `tracker/vendor/domain/src/index.ts`, правкам в `server.ts`, `app.tsx`, `test/**`. Перенесённый апстрим-код сохраняет свои комментарии ради верности апстриму.

## Конфликты с рабочими `tasks` и `command-center`

| Поверхность | builtin tasks | orchestrator после ORCH-2 |
|---|---|---|
| CLI | `bb tasks …` | `bb orchestrator task …` (тот же CLI `orchestrator`) |
| Agent tools | нет | нет (тест «no agent tools») |
| Skills | `tasks` | нет (`bb.skills` отсутствует, manifest.test) |
| Mention provider | есть | не регистрируется |
| Thread-таб `task`, directive `task` | есть | не регистрируются |
| Nav-панель | «Tasks» | «Tracker» (id `tasks` внутри плагина) + «Orchestrator» |
| RPC | namespace `tasks` | namespace `orchestrator`, имена не пересекаются с доской |
| Данные | своя БД | своя БД плагина `orchestrator` |
| Тексты для агентов | `bb tasks` | `bb orchestrator task` (брифы доски, delegate, steer, CLI-хинты) |

Command-center не затрагивается.

## Шаги для worker'а (TDD)

Все команды выполняются из корня checkout'а. Тесты, typecheck и lint запускаются только через `~/.codex/shared/bin/heavy`. Клон апстрима: `U_ROOT=$TMPDIR/orch-2-bb`, `U=$U_ROOT/plugins/tasks`, `S=$U_ROOT/packages`. Если клона нет:

```sh
git clone --filter=blob:none --sparse https://github.com/get-bb/bb.git "$TMPDIR/orch-2-bb"
git -C "$TMPDIR/orch-2-bb" sparse-checkout set plugins/tasks packages/shared-ui packages/domain packages/plugin-registry/flavors
git -C "$TMPDIR/orch-2-bb" checkout e2445b06cf7e37a233c074d3c9abfc65d5497684
```

Убедиться, что `git -C "$U_ROOT" rev-parse HEAD` даёт `e2445b06cf7e37a233c074d3c9abfc65d5497684`.

### Шаг 1 — RED: seam 1

Создать `test/tracker.test.ts`. Хост активируется так же, как в `test/plugin-activation.test.ts`: `createFakePluginHost({ pluginId: "orchestrator", settings: { directWorktree: false } })`, затем `await plugin(host.bb)`, в `afterEach` — dispose. Тесты:

- **`task created through the plugin CLI shows on the plugin board`**:
  1. `runCli(["task", "project", "create", "--name", "Board check", "--prefix", "OT"])` → exit 0;
  2. `runCli(["task", "create", "--project", "OT", "--title", "Visible on board"])` → exit 0;
  3. `callRpc("board")` содержит карточку `{ kind: "task", title: "Visible on board" }`.

  Стабов `plugins.callRpc` нет.
- **`epic subtasks come back in sort order`**:
  1. проект `OT`, эпик `E`, подзадачи S1, S2, S3 через `task create --parent <E>` (все в одном статусе);
  2. `callRpc("boardMove", { taskId: S3.id, status: <тот же>, beforeTaskId: S1.id })`;
  3. `runCli(["task", "show", <E key>, "--json"])` → ключи `subtasks` идут как `[S3, S1, S2]`.
- **`tracker CLI lives under bb orchestrator task`**:
  - `inspection.registrations.cli.name === "orchestrator"`, в его `commands` есть записи трекера с префиксом `task `;
  - `runCli(["task", "--help"])` даёт exit 0 и вывод с `bb orchestrator task`;
  - `runCli(["task", "project"])` (группа без подкоманды) печатает `bb orchestrator task project …`;
  - `runCli(["task", "project", "nope"])` даёт exit ≠ 0 с хинтом `bb orchestrator task project --help`;
  - ни в одном stdout/stderr нет подстроки `bb tasks`.
- **`registers no agent tools and no mention provider; tracker RPC sits next to the board RPC`**:
  - `agentTools` пусто, `agentConfigurationProvider === null`;
  - в `rpcMethods` есть и `board`, и `listTasks`, `createTask`, `boardMove`;
  - нет `installTasksPlugin`;
  - если inspection хоста показывает mention-провайдеры, их нет.
- **`dispatch and wake briefs point at bb orchestrator task`**: сценарии dispatch и wake из plugin-activation (стабы `projects.list`, `threads.spawn`, `threads.archive`). В каждом промпте `threads.spawn` есть `bb orchestrator task` и нет `bb tasks`.

Запустить `~/.codex/shared/bin/heavy npm test`: новые тесты красные (команды `task` нет, `listTasks` не зарегистрирован), тесты ORCH-12 зелёные. Сохранить вывод для отчёта.

### Шаг 2 — SDK 0.6.240 и зависимости

Обновить `package.json` по решению 10 и выполнить `npm install`. Добавить `vitest.config.ts` по решению 11; пока в нём нет `tracker/vitest.setup.ts`, его добавить на шаге 3 вместе с файлом.

Проверка: `heavy npm test` (ORCH-12 зелёные, seam 1 по-прежнему красный) и `heavy npm run typecheck` (зелёный). Если ORCH-12 или typecheck ломаются из-за API SDK 0.6, чинить вызовы минимально и без изменения поведения: в `server.ts`, `app.tsx`, `nav-badge.ts`, `card-parts.tsx`, `CardViewer.tsx`, `components/**`, `lib/**`, `hooks/**`. Ассерты тестов ORCH-12 не трогать.

Коммит: `chore: bump plugin sdk to 0.6.240 for tracker fork`.

### Шаг 3 — перенос апстрима и vendor (seam 2)

1. Скопировать файлы по решению 1:
   ```sh
   (cd "$U" && find . \( -name '*.ts' -o -name '*.tsx' \) ! -path './node_modules/*' ! -name 'vitest.config.ts')
   ```
   Это 108 файлов в `tracker/`. Плюс 30 файлов shared-ui, icon из flavors и 2 файла domain в `tracker/vendor/…`, `tracker/LICENSE` (из `$U_ROOT/LICENSE`) и `tracker/vendor/domain/src/index.ts`.
2. Применить P1 (решение 2) и добавить paths и include в `tsconfig.json`.
3. Добавить `"./tracker/vitest.setup.ts"` в `setupFiles`.
4. Написать `tracker/UPSTREAM.md`.
5. Запустить `heavy npm test`: все 30 апстрим-тестов зелёные, seam 1 всё ещё красный. Затем `heavy npm run typecheck` — зелёный.

Падение апстрим-теста не чинить правкой теста. Сначала проверить алиасы и версии зависимостей. Если без правки апстрим-кода вне P1–P4 не обойтись, вернуть `plan_invalid` с доказательством.

Коммит: `feat: vendor BB Tasks tracker from get-bb/bb`.

### Шаг 4 — CLI-префикс и сборка сервера

1. Патчи P2, P3 и P4.
2. `tracker/register.ts` по решению 4.
3. В корневом `server.ts`: `const tracker = await registerTracker(bb)`, маршрутизация `task` в CLI и дописывание `tracker.cli.commands` в список команд (решение 5).

Проверка: `heavy npm test` — зелёные тесты seam 1 про CLI, RPC и registrations, а также все апстрим-тесты (P2 не меняет вывод по умолчанию). Тесты «board» и «briefs» пока могут быть красными.

Коммит: `feat: expose tracker under bb orchestrator task`.

### Шаг 5 — доска на своём трекере

1. Решение 6: `tasksCall` через `tracker.call`, удалить `installTasksPlugin`, `tasksMissing` и сироты, переписать брифы.
2. В `test/plugin-activation.test.ts` › `dispatchedCard` заменить стаб `plugins.callRpc` на настоящие данные трекера: `task project create --prefix T`, `task create` с title «Do X» и статусом `in_progress`, привязку `thr-original` через CLI трекера (застабить SDK-вызовы тредов, которые потребуются).
3. Значение `taskThreads`, которое возвращает хелпер, брать из трекера (`task show T-1 --json`). Ассерты тестов не менять.

Проверка: `heavy npm test` полностью зелёный.

Коммит: `feat: read the board from the plugin's own tracker`.

### Шаг 6 — UI трекера

1. Решение 7 в `app.tsx`.
2. Убрать баннер `tasksMissing`.
3. README: раздел «Tracker» (`bb orchestrator task …`, панель «Tracker», лицензия) и замена упоминаний «BB's own Tasks plugin» как источника задач доски.

Проверка: `heavy npm run typecheck` и `bb plugin build .` — оба exit 0.

Коммит: `feat: add tracker panel next to the board`.

### Шаг 7 — финальная проверка (вывод приложить к отчёту)

1. **Тесты байт в байт** — пустой вывод:
   ```sh
   (cd "$U" && find . -name '*.test.ts' -o -name '*.test.tsx') | while read -r f; do cmp -s "$U/$f" "tracker/$f" || echo "DIFF $f"; done
   ```
   Количество тестов: `find tracker -name '*.test.ts' -o -name '*.test.tsx' | grep -v /vendor/ | wc -l` → 30.
2. **Vendor байт в байт** — пустой вывод:
   ```sh
   (cd tracker/vendor/shared-ui/src && find . -type f) | while read -r f; do cmp -s "$S/shared-ui/src/$f" "tracker/vendor/shared-ui/src/$f" || echo "DIFF $f"; done
   ```
   Плюс `cmp` для icon из flavors, `machine-icon.ts`, `machine-kind.ts` и `tracker/LICENSE` с `$U_ROOT/LICENSE`.
3. **Патчи только из списка.** Для каждого нетестового `tracker/X` из апстрима:
   ```sh
   diff <(sed 's#"@tracker-ui/#"@/#g' "tracker/X") "$U/X"
   ```
   Непустой вывод допустим только для `cli/index.ts` (P2 и P3), `delegate/index.ts`, `steer/index.ts` (P2) и `views/detail/threads.tsx` (P4). Новые файлы: `register.ts`, `shared/cli-name.ts`, `UPSTREAM.md`, `LICENSE`, `vendor/domain/src/index.ts`.
4. **Корневой код не шлёт агентов в builtin-трекер:** `grep -n "bb tasks" server.ts app.tsx tracker/register.ts` → пусто; `grep -n 'pluginId: "tasks"\|builtin:tasks' server.ts app.tsx` → пусто.
5. **Регрессии ORCH-12:** `test/no-graph-studio.test.ts` и `test/manifest.test.ts` входят в зелёный прогон.
6. **Сборка:** `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck` и `bb plugin build .` — все exit 0.

Проверки 1–3 — это ручная seam 4. Отдельным тестом в репо они не оформляются, потому что требуют клона апстрима.

## Риски

- Разрешение алиасов в bundler'е `bb plugin build` проверяется только на шаге 6. Корневые paths `@/` форк CC уже бандлит, новые алиасы используют тот же механизм.
- Хост bb 0.50.1 и `engines.bbPluginSdk >=0.6.160`: builtin tasks с тем же порогом на хосте работает, но установка orchestrator — дело Manager'а после merge.
- Tailwind-классы vendored UI попадают в `app.css`, только если сборка сканирует импортированные модули. Визуальная проверка — вне scope (Manager, после установки).
