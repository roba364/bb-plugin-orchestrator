---
ticket: ORCH-13
epic: ORCH-1
base: ticket/orch-13
scope:
  - profiles/**
  - roles/*.md
  - engine/profiles/**
  - engine/ab/**
  - engine/tools.ts
  - engine/spawn-role.ts
  - engine/manager-spawn.ts
  - engine/retro/command.ts
  - engine/context.ts
  - engine/run-view.ts
  - engine/rpc.ts
  - engine/index.ts
  - engine/store/migrations.ts
  - engine/store/runs.ts
  - components/profiles/**
  - eval/**
  - README.md
  - test/**
seams:
  - "seam 1 — загрузчик профилей: `loadProfiles` / `loadProfilesFromSnapshot` (engine/profiles/load.ts) на фикстурных корнях `test/fixtures/profiles/<case>/{profiles,roles,skills}`. Вход: файлы корня; выход: `LoadResult` (роли, цепочки, `version`, `fingerprint`, список ошибок). Проверяется только видимое снаружи: тексты ошибок и поля `RoleDef`."
  - "seam 2 — весь плагин через SDK testing host (`createFakePluginHost`, test/support/engine-harness.ts, расширяется параметром `agentSkillIds`). Входы: `tool(h, 'orch_start_run' | 'orch_spawn_role' | 'orch_report' …)`, запуск Manager через `bb orchestrator start`, `bb orchestrator retro`, CLI `bb orchestrator ab …`. Выходы: аргументы `threads.spawn` (`h.inspection.sdk.callsTo('threads.spawn')`: providerId, model, reasoningLevel, serviceTier, pluginMetadata), результат `h.inspection.resolveAgentConfiguration(ctx)` (какие tools и skills получает тред роли), ответы tools, `orchGetRun`, события. Это единственное доказательство «профиль применён»: чтение полей из файла в расчёт не идёт."
  - "seam 3 — чистое ядро A/B без SDK: `engine/ab/select.ts` (правило выбора), `engine/ab/cost.ts`, `engine/ab/freeze.ts`, `engine/ab/evaluate.ts` (скрипт-оценщик) на данных-фикстурах и временных git-репо. Правило выбора — детерминированная функция от массива записей результата."
  - "seam 4 — фикстуры ORT в `eval/ort/**`: базовое дерево, три задачи, скрытые проверки, эталонные решения. Тест `test/ab-fixtures.test.ts` запускает скрытые проверки в временном каталоге: красные на базе, зелёные на эталонном решении, красные на заведомо плохом."
  - "seam 5 — вкладка Profiles (components/profiles, engine/profiles/view.ts) через test/profiles-panel.test.tsx: показывает service_tier, tools и ссылку на результаты."
  - "Не проверяется тестами и делается вручную Manager'ом: живые прогоны A/B (калибровка, 38 замеров), оценка gpt-6.2-sol настоящими грейдерами, scratch-репо GitHub, настоящие тарифы. Тесты доказывают, что стенд запускает роль с нужными параметрами, не принимает замер без заморозки критерия, считает результат и применяет правило выбора, но не что какая-то модель лучше."
acceptance:
  - criterion: "AC1. Формат профиля роли/саб-агента согласован и описан в репо плагина."
    proof: "Формат решён на grill 2026-12-10 (комментарий ORCH-MANAGER, п.1). `profiles/Profiles.md`, раздел «Role profiles», описывает файл `profiles/<role>.yaml`, поля, `profiles/<role>.<subagent>.yaml`, таблицу «чем обеспечено каждое ограничение»; README ссылается на него. test/profile-format.test.ts: 'every field of the doc is accepted and every undocumented key is refused'."
  - criterion: "AC2. Набор эталонных задач и метрики A/B согласованы."
    proof: "Согласованы на grill (п.2, 5, 6, 7). Фиксируются в репо: `eval/README.md` (метрики, рубрика, правило), `eval/ort/cases.yaml` (3 задачи, base tree hash), `eval/candidates.yaml` (19 кандидатов). Конкретный текст трёх задач предлагает worker, Manager проверяет до заморозки (шаг L2) — см. Открытые вопросы."
  - criterion: "AC3. A/B прогнаны для каждой роли; таблица по ролям и кандидатам приложена к задаче."
    proof: "Живая часть Manager'а (шаги L1–L6): 38 замеров на контрольной задаче + калибровка. Доказательство: `eval/results/<role>.md` (таблица) и JSON-записи `eval/results/<role>/<candidate>/r<n>.json` в репо, комментарий `bb tasks comment ORCH-13` с таблицей. Код только считает и рендерит (test/ab-select.test.ts, test/ab-report.test.ts)."
  - criterion: "AC4. Профиль каждой роли использует модель и reasoning, выбранные по A/B, со ссылкой на результаты."
    proof: "Шаг L6: `bb orchestrator ab select --apply` пишет в `profiles/<role>.yaml` provider/model/reasoning/service_tier и `selection: { status, results, freeze_commit, runs }`. test/shipped-profiles.test.ts (добавляется в шаге L6, до него его нет): у каждой роли `selection.status` ≠ `pending`, файл `selection.results` существует и содержит выбранного кандидата."
  - criterion: "AC5. Загрузчик проверяет, что у каждой роли заданы все поля профиля."
    proof: "test/profile-loader.test.ts на seam 1: по одной фикстуре на каждое обязательное поле (provider, model, reasoning, skills, tools, writes, selection) — отказ с текстом `profiles/<role>.yaml: <поле> is required`; неизвестный ключ, неверный reasoning, пустая модель, неизвестный service_tier-формат, skill без каталога в `skills/`, неизвестный tool, роль без yaml, yaml без роли, саб-агент без родителя."
  - criterion: "AC6. Для каждого результата сохраняется отпечаток снимка ролей, входная ревизия, provider/model/reasoning/tier, критерий качества, доработки, usage и источник usage/стоимости; неизвестный тариф = unknown."
    proof: "test/ab-result.test.ts (seam 3): схема записи требует все поля; 'cost is unknown without a price' (нет тарифа → `cost: { usd: null, source: 'unknown' }`, не 0); 'usage source is recorded' (из `thread/tokenUsage/updated` → source `thread_events`, нет события → `unknown`); test/ab-start.test.ts (seam 2): запись содержит `snapshot_fingerprint` из `profile_snapshot` run'а и `input_revision` = base SHA + хэш замороженных артефактов."
  - criterion: "AC7. Результат применения профиля проверен через testing host: model/reasoning/tier запрошены, объявленный тестовый skill доступен там, где указан; для tools и writes указано, чем обеспечено ограничение."
    proof: "test/profile-apply.test.ts на seam 2. 'a role thread is spawned with the profile settings' (для каждой из 7 ролей цепочки и manager, retro: `threads.spawn` получил providerId/model/reasoningLevel/serviceTier профиля; без `service_tier` ключа serviceTier в вызове нет). 'the declared skill is available only where declared' (фикстурный профиль worker `skills: [orch-probe]`, `agentSkillIds: ['orch-probe']`: `resolveAgentConfiguration` треда worker содержит `orch-probe`, треда scout — нет). 'tools come from the profile' (`resolveAgentConfiguration` каждой роли == `tools` её профиля; run без читаемого снимка → пусто, fail closed). 'a role cannot call a tool it was not given' и 'only the Manager thread starts runs' (вызов manager-tool из треда роли → отказ существующей проверкой `getActingManager`). 'writes' — см. таблицу в Profiles.md: scope guard (test/scope-guard.test.ts уже доказывает `writes: true`) и текст брифа; для `writes: false` runtime-запрета нет (вопрос 5)."
  - criterion: "AC8. Сравнение на одинаковом исходном состоянии; критерий выбора заморожен до замеров."
    proof: "test/ab-freeze.test.ts (seam 3, временный git-репо): 'a measurement is refused without a freeze commit', 'a measurement is refused when the rubric, cases, candidates or select.ts changed after the freeze', 'every result carries the freeze commit'. test/ab-start.test.ts: роль стартует со снимка — один base SHA и один набор замороженных артефактов на всех кандидатов кейса; бриф идентичен до байта, кроме профиля."
  - criterion: "AC9. Калибровка отделена от контроля; ответник независим от worker; повторы показаны; победитель не объявляется по небольшому выигрышу."
    proof: "`eval/ort/cases.yaml` помечает `calibration` и `control`; `ab run` на кейсе `control` до заморозки отказывает, замер на `calibration` после заморозки — тоже (test/ab-freeze.test.ts). test/ab-grade.test.ts: грейдер = codex/gpt-6.2-sol, тред ≠ треда роли, промпт грейдера не содержит имён моделей и id кандидатов, `orch_ab_grade` недоступен никому, кроме треда грейдера. test/ab-select.test.ts: каждая строка таблицы показывает `n` прогонов; 'one small win is not a winner' (разница <20% по времени и стоимости при равных п.1–2 → `tie`, выбран более дешёвый, `winner: false`); 'unstable' (приёмка в одном прогоне из двух → не выбирается)."
  - criterion: "AC10. Порядок выбора: приёмка и отсутствие вмешательств → доработки → время → стоимость. Изменение модели и маршрута проверяются раздельно."
    proof: "test/ab-select.test.ts: таблица решений на фикстурах (приёмка бьёт скорость; вмешательство дисквалифицирует; меньше доработок бьёт время; время бьёт стоимость; unknown стоимость не сравнивается и даёт `needs_cost`). test/ab-variable.test.ts: 'a candidate that changes the model and the route at once is refused' (сравнение множества {provider, model, reasoning, tier} и множества {brief роли, цепочка, tools, skills}: ровно одно должно отличаться), запись хранит `variable: model | route`."
out_of_scope:
  - "Живые прогоны, оценка настоящими грейдерами, создание и удаление scratch-репо, выбор победителей: это шаги L1–L7 Manager'а, не код worker'а. Worker их не запускает."
  - "A/B маршрута (меняется цепочка или бриф) в 38 прогонах: в матрице grill только модели. Код умеет маркировать и разделять такие сравнения, прогонов маршрута нет."
  - "A/B для реальных саб-агентов: ни одного нет в плагине; формат и загрузчик их поддерживают, профилей в репо нет."
  - "Принудительный запрет записи для ролей с `writes: false` во время обычной работы (вопрос 5). Стенд только измеряет нарушение."
  - "Skills вне манифеста плагина (глобальные `matt-*`): host принимает в `configure` только skills из каталога `skills/` плагина."
  - "Блокировка чтения скрытых проверок на уровне ОС: изоляция процедурная, нарушение ловится и считается провалом (`peeked`)."
  - "Новые цепочки в `profiles/Profiles.md`: стендовые цепочки `ab-<role>` и `ab-manager` создаются в снимке стенда, в отгружаемый файл не попадают."
  - "Любые push, PR и GitHub, кроме scratch-репо шага L3 (создаёт только Manager после отдельного подтверждения пользователя)."
---

# ORCH-13 — профили ролей и модели по A/B

Решения grill 2026-12-10 (комментарий ORCH-MANAGER) не пересматриваются; всё, что требует согласования сверх них, вынесено в «Открытые вопросы» и не считается решённым. Объём велик (≈30 новых файлов кода и фикстур плюс живая серия из 38 замеров и калибровки): рекомендуется разбить на две части (вопрос 1). План написан так, что граница видна: **Часть A** = шаги A1–A9, **Часть B** = шаги B1–B12, **живые шаги L0–L7** — Manager.

## Что уже есть и на что опираемся

- Роль = `roles/<id>.md` с frontmatter (`provider`, `model`, `reasoning`, `skills`, `writes`, `long_lived`, `artifact`, `verdict`) и телом-брифом; `roleFrontmatter` — `z.strictObject` (engine/profiles/schema.ts), разбор — `loadRole` (engine/profiles/load.ts).
- Версия профиля = `git rev-parse HEAD` плагина (`readVersion`); снимок `ProfileFiles { profiles: string; roles: Record<string,string> }` пишется в `orch_runs.profile_snapshot` при `orch_start_run` (engine/tools.ts), run читает его через `profilesOfRun` (engine/context.ts), `loadProfilesFromSnapshot`.
- Спавн: роль — `bb.sdk.threads.spawn` в `orch_spawn_role` (engine/tools.ts, ~стр. 368), Manager — `spawnManager` (engine/manager-spawn.ts), retro — `runRetro` (engine/retro/command.ts). Все три передают только `providerId/model/reasoningLevel`; `serviceTier` не передаётся нигде.
- `bb.agents.configure` (engine/tools.ts, ~стр. 160) возвращает `skills: []` для всех тредов ролей, а `tools` берёт из констант `ROLE_TOOLS` / `SHIPPER_TOOLS` / `MANAGER_TOOLS` / `RETRO_TOOLS`. Host принимает в `skills` только frontmatter-имена из каталога `skills/` плагина; неизвестное или повторное имя отклоняет весь выбор (SDK, `PluginAgentConfiguration`) — поэтому загрузчик обязан сверять skills с `skills/*/SKILL.md`.
- Метрики: usage шага — `readThreadUsage` (engine/usage.ts, события `thread/tokenUsage/updated`), времена — `computeRunTiming` (engine/retro/timing.ts), доработки — `RoleMetrics.reworkSteps/rejectedReports/rejectedTransitions` (engine/retro/metrics.ts), метка стенда `bb orchestrator mark --stand` (ORCH-10). Стоимости в плагине нет (README: «no cost is computed»).
- Scope guard (engine/scope.ts) для `writes: true`; gate (engine/gate.ts) для shipper — ORCH-20.
- Каталоги: `gpt-6-luna` поддерживает service tier `fast`; в каталоге Opus 5.5 есть цена `$4/$20 per Mtok`, у моделей codex цены в каталоге нет (отсюда `unknown`).
- Правило тестов: `~/.codex/shared/bin/heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`; без комментариев в нашем коде; тесты через testing host.

## Решения плана (в рамках grill)

1. **Файл профиля** `profiles/<role>.yaml`, строгий (`z.strictObject`), все ключи обязательны, кроме `service_tier`:
   `provider`, `model`, `reasoning` (`low|medium|high`), `service_tier` (необязателен; строка id из каталога провайдера), `skills` (список, может быть пустым, но задан явно), `tools` (список имён `orch_*`), `writes` (bool), `selection` (`{ status: pending|selected|tie, results, freeze_commit, runs }`; до A/B — `{ status: pending }`).
   Саб-агент: `profiles/<role>.<subagent>.yaml`, те же поля, тело-бриф `roles/<role>.<subagent>.md`; родитель — часть имени до точки, роль обязана существовать. Реальных саб-агентов сейчас нет.
2. **Что остаётся в `roles/<id>.md`**: тело-бриф и контракт роли (`artifact`, `verdict`, `long_lived`) — они не зависят от модели (вопрос 6). Из frontmatter уходят `provider`, `model`, `reasoning`, `skills`, `writes`.
3. **Версия профиля**: остаётся git SHA плагина; в снимок добавляется `roleProfiles: Record<string,string>` (тексты yaml), а `LoadResult` получает `fingerprint` = sha256 по отсортированным `(путь, текст)` всех yaml, `roles/*.md` и `Profiles.md`. Отпечаток пишут в каждый результат A/B. Снимок без `roleProfiles` (старый run) загружается по прежнему формату frontmatter — `legacyRoleFrontmatter` живёт только для снимков; свежая загрузка репо требует yaml.
4. **Применение**: единая функция `spawnSettingsOf(role)` (engine/profiles/apply.ts) → `{ providerId, model, reasoningLevel, serviceTier? }`, её используют три места спавна. `bb.agents.configure` берёт `tools` и `skills` из профиля роли в снимке run'а (manager и retro — из текущего репо); неизвестный run или нечитаемый снимок → `{ tools: [], skills: [] }`.
5. **Ограничения: чем обеспечено каждое** (попадает в Profiles.md и проверяется тестами):
   - `provider/model/reasoning/service_tier` — аргументы `threads.spawn`; доказательство — `callsTo('threads.spawn')`.
   - `skills` — `configure` → host; ограничение — список имён манифеста; доказательство — `resolveAgentConfiguration`.
   - `tools` — `configure` выбирает только перечисленные `orch_*`; сверх этого каждый tool проверяет вызывающего (`getActingManager`, `stepByThread`). Встроенные tools провайдера (shell, редактор) профилем не управляются — это граница плагина.
   - `writes: true` — scope guard при отчёте `ok` (только worker), файлы сверяются со `scope` из `plan.md`.
   - `writes: false` — только текст брифа; runtime-запрета нет, стенд измеряет нарушение (вопрос 5).
6. **Стенд — часть плагина**: CLI `bb orchestrator ab <prepare|freeze|run|grade|report|select>` (engine/ab/**), потому что запуск роли должен идти через настоящий путь спавна и журнал run'ов. Результаты — JSON-файлы в `eval/results/**` в репо (ссылка из профиля), а не таблица БД: их коммитит Manager, у профиля есть неизменяемая ссылка.
7. **Роль со снимка**: стендовый run создаётся на уровне плагина с `state = <role>`, стендовой цепочкой `ab-<role>` (`initial: <role>`, `states: [<role>, done, blocked]`, переход в `done`), профилем-снимком с подменённой строкой одной роли и «замороженными» шагами предыдущих ролей (`store.seedStep` с артефактами из `eval/ort/frozen/<case>/`, закоммиченными в worktree на base SHA). После отчёта роли run закрывается. Manager — целый run стендовой цепочки `ab-manager` (`scout, planner, worker, reviewer, done`, без shipper/watcher: PR не открывается — вопрос 4), остальные роли на базовом профиле Sonnet 5.5 medium (решение ORCH-1 от 2026-12-08). Все стендовые run'ы автоматически получают `--stand`-метку и не попадают в ranking retro.
8. **Оценщик**: скрипт (`engine/ab/evaluate.ts`) — скрытые проверки, scope, нарушение `writes`, вмешательства, `peeked`, доработки, время, usage; независимый грейдер gpt-6.2-sol (отдельный тред, получает обезличенные артефакты и рубрику) — только для planner и reviewer, как на grill. Приёмка planner/reviewer = скрипт OK **и** оценка рубрики ≥ порога, заданного в самой рубрике. Остальные роли принимаются по скрипту.
9. **Правило выбора** (`engine/ab/select.ts`, чистая функция): (1) приёмка во всех прогонах и ноль вмешательств, иначе кандидат отсеян; (2) меньше доработок (среднее по прогонам); (3) время; (4) стоимость. Если п.1–2 равны и разница п.3–4 меньше 20% → `status: tie`, `chosen` = более дешёвый, `winner: false`. Одна пара прогонов с разным исходом приёмки → `unstable`, нужен лишний прогон (бюджет — вопрос 8). Стоимость unknown у любой из сторон → п.4 не сравнивается, `status: needs_cost` (вопрос 3).
10. **Заморозка**: `eval/freeze.json` = `{ rubric, cases, candidates, select, evaluate, prices }` sha256 + коммит заморозки. `ab run` отказывает, если `freeze_commit` не предок HEAD или хоть один из этих файлов отличается от замороженного; результат хранит `freeze_commit`.
11. **Изоляция скрытых проверок**: лежат в `eval/ort/hidden/<case>/` репо плагина, в worktree роли их нет; стенд копирует их в временный каталог только при оценке. Физического запрета чтения нет (одна машина): `peeked` = в событиях треда есть чтение пути `…/eval/ort/hidden` → провал замера.

## Часть A — профили, загрузчик, применение

Каждый шаг: сначала тест (красный), потом код (зелёный). Команды из корня worktree. Локальный прогон шага — только затронутые файлы: `~/.codex/shared/bin/heavy npx vitest run <файлы>`; полный набор — гейт CI/Manager'а перед слиянием, `heavy npm test`.

**A1. Проверка предпосылок** (до кода).
- `~/.codex/shared/bin/heavy npm run typecheck` на чистой базе — зелёный.
- Красный тест-«мина»: в test/profile-apply.test.ts вызов `threads.spawn` с `serviceTier: 'fast'` проходит typecheck. Если SDK не знает поле — остановиться и вернуть `plan_invalid` (всё, что про tier, держится на этом).

**A2. Схема и загрузчик.** Файлы: engine/profiles/schema.ts, engine/profiles/load.ts, engine/profiles/root.ts (без изменений), новый engine/profiles/skills.ts.
- Тесты (test/profile-loader.test.ts, фикстуры `test/fixtures/profiles/profile-*/{profiles,roles,skills}`; существующие фикстуры бюджета/long-lived переписать на новый формат): красные на каждый пункт AC5; 'skills are checked against skills/*/SKILL.md names'; 'tools must be known orch tools' (список имён из `KNOWN_TOOLS`, экспорт engine/tools.ts); 'a role with a verdict must list orch_report; the shipper must list orch_gate'; 'a sub-agent file needs its parent'; 'unknown key refused'.
- Код: `profileFrontmatter` (strictObject, поля из решения 1), `selectionSchema`, `readFiles` читает `profiles/*.yaml`; `parseProfiles` склеивает профиль и роль в `RoleDef` (добавить `serviceTier: string | null`, `tools: string[]`, `selection`, `parent: string | null`, `fingerprint` в `LoadResult`); `roleFrontmatter` сужается до `artifact`, `verdict`, `long_lived`.
- Ошибки в формате `profiles/<role>.yaml: <поле> is required`.

**A3. Снимок, отпечаток, обратная совместимость.** Файлы: engine/profiles/load.ts, engine/profiles/schema.ts, engine/tools.ts (`orch_start_run` пишет `roleProfiles` в снимок), engine/context.ts.
- Тесты (test/profile-versions.test.ts, расширить): 'the snapshot holds the profile yaml' (изменение `profiles/worker.yaml` в рабочем дереве после старта run'а не меняет роль run'а); 'the fingerprint changes with any profile file' (модель, tools, бриф, Profiles.md); 'a snapshot of an older run without roleProfiles still loads' (снимок в прежнем формате из test/fixtures); 'the profile version of a run stays the commit at its start'.
- Код: `ProfileFiles.roleProfiles`, `fingerprintOf(files)`, ветка `legacyRoleFrontmatter` только в `loadProfilesFromSnapshot`.

**A4. Миграция ролей.** Файлы: profiles/{manager,scout,planner,worker,reviewer,shipper,watcher,retro}.yaml, roles/*.md, profiles/Profiles.md.
- Тест (test/shipped-profiles.test.ts, расширить): 'every role has a profile with the same values as before the migration' (таблица значений claude-code / Sonnet 5.5 medium, Manager и retro — Opus 5.5 medium и Sonnet 5.5 medium как сейчас; `selection: { status: pending }`), 'roles/*.md keep only the contract keys', 'tools of each role equal the former constants'.
- Код: перенос значений без изменений, удалить из frontmatter перенесённые ключи и комментарии `# temporary until ORCH-13`; `ROLE_TOOLS` и т. п. остаются источником для проверки `KNOWN_TOOLS`, а не для `configure`.

**A5. Единая точка применения профиля.** Файлы: новый engine/profiles/apply.ts, engine/spawn-role.ts (вынести тело `orch_spawn_role` из engine/tools.ts; `tools.ts` вызывает), engine/manager-spawn.ts, engine/retro/command.ts.
- Тест (test/profile-apply.test.ts, seam 2): красные: 'a role thread is spawned with the profile settings' для всех 8 ролей: `threads.spawn` содержит providerId/model/reasoningLevel; с `service_tier: fast` в фикстурном профиле — `serviceTier: 'fast'`, без ключа — поля нет; Manager и retro — тем же путём.
- Код: `spawnSettingsOf(role)` и использование в трёх местах. Поведение `orch_spawn_role` не меняется (его тесты — регрессия; ничего больше в вынесенном коде не трогать).

**A6. Skills и tools из профиля.** Файлы: engine/tools.ts (`bb.agents.configure`), engine/profiles/apply.ts, test/support/engine-harness.ts (параметр `agentSkillIds` в `createFakePluginHost`, фикстурный корень с `skills/orch-probe/SKILL.md`).
- Тесты (test/profile-apply.test.ts): 'the declared skill is available only where declared'; 'tools come from the profile' (для всех ролей `resolveAgentConfiguration(...).tools` == `tools` профиля); 'an unknown run gives no tools and no skills'; 'a profile naming a skill the plugin does not ship fails to load' (фикстура, текст ошибки с именем).
- Код: `configure` по роли: manager/retro → профиль из `profilesOf(context)`; роль цепочки → профиль из снимка run'а; остальное — `{ tools: [], skills: ['orchestrator', 'orchestrator-retro'] }` как сейчас. `skills: []` в коде больше нет.

**A7. Ограничения и таблица.** Файлы: test/restrictions.test.ts (новый), profiles/Profiles.md.
- Тесты: 'a role thread cannot start a run' (orch_start_run из треда роли отказ), 'a report from a thread without a step is refused', 'the scope guard still stops a worker report outside the scope' (ссылка на существующий test/scope-guard.test.ts; новый тест только если там нет покрытия по профилю `writes: true`), 'Profiles.md lists a mechanism for every profile key' (каждое поле формата упомянуто в таблице; проверка текста, не поведения — честно названа).
- Код: раздел «Role profiles» в Profiles.md: формат, правила, таблица ограничений, граница (встроенные tools провайдера), саб-агенты.

**A8. Вкладка и RPC.** Файлы: engine/profiles/view.ts, engine/rpc.ts, engine/run-view.ts (`settings` добавляет `serviceTier`), components/profiles/ProfilesPanel.tsx.
- Тест (test/profiles-panel.test.tsx, test/runs-rpc.test.ts): панель показывает service_tier, tools, `selection.status` и ссылку на результаты; шаг run'а показывает tier.
- Код: поля в `profilesViewSchema`; панель их рисует.

**A9. Документация и гейт части A.** README.md — раздел «Role profiles» (кратко, ссылка на Profiles.md). Команды: `heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`. Часть A закончена, когда AC1, AC5, AC7 зелёные.

## Часть B — стенд, оценщик, правило выбора

**B1. Схемы данных.** Файлы: engine/ab/types.ts, eval/candidates.yaml, eval/prices.yaml, eval/README.md.
- Тест (test/ab-types.test.ts): запись результата требует все поля AC6 (`snapshot_fingerprint`, `input_revision`, `candidate`, `variable`, `case`, `repeat`, `quality`, `rework`, `time`, `usage {…, source}`, `cost {usd|null, source}`, `intervention`, `peeked`, `freeze_commit`, `run_id`); 'candidates.yaml holds exactly the 19 candidates of the grill' (3+3+2+3+2+2+2+2 по ролям manager/scout/planner/worker/reviewer/shipper/watcher/retro, 2 прогона = 38).
- Код: zod-схемы записи, кандидата (`role`, `provider`, `model`, `reasoning`, `service_tier?`), кейса. `eval/prices.yaml` — USD за Mtok `input/cached/output` по модели, пусто там, где тариф неизвестен.

**B2. Правило выбора и таблица.** Файлы: engine/ab/select.ts, engine/ab/report.ts.
- Тесты (test/ab-select.test.ts, test/ab-report.test.ts, seam 3): таблица решений AC9/AC10 (приёмка бьёт скорость; вмешательство отсеивает; доработки бьют время; время бьёт стоимость; `tie` при <20% и выбор дешёвого без `winner`; `unstable`; `needs_cost`; в таблице всегда `n`); рендер таблицы по ролям/кандидатам с `unknown` вместо нуля.
- Код: `selectCandidate(results): Selection`, `renderTable(selections): string`.

**B3. Раздельные переменные.** Файл: engine/ab/variable.ts. Тест test/ab-variable.test.ts (AC10): сравнение базового и кандидатного профиля по двум множествам (модель/reasoning/tier; бриф/цепочка/tools/skills); ровно одно должно отличаться; результат `variable`.

**B4. Стоимость и usage.** Файлы: engine/ab/cost.ts, engine/ab/collect.ts. Тесты (test/ab-result.test.ts, используют test/support/usage.ts): токены × тариф; нет тарифа или нет cached-ставки → `unknown`; usage шага из `readThreadUsage`, нет события → `unknown`; доработки и время берутся готовыми функциями engine/retro/metrics.ts и engine/retro/timing.ts (не пересчитывать).

**B5. Заморозка.** Файл: engine/ab/freeze.ts. Тест test/ab-freeze.test.ts на временном git-репо (AC8, AC9): отказ без freeze-коммита; отказ после изменения рубрики/кейсов/кандидатов/select/evaluate/prices; отказ замера на кейсе `calibration` после заморозки и на `control` до неё; `ab freeze` пишет `eval/freeze.json` и требует чистое дерево.

**B6. Фикстуры ORT.** Файлы: eval/ort/base/** (маленькая JS-библиотека с тестами и `AGENTS.md` с командой гейта), eval/ort/cases.yaml, eval/ort/tasks/{k1,k2,control}.md, eval/ort/hidden/{k1,k2,control}/**, eval/ort/reference/{k1,k2,control}.patch, eval/ort/frozen/{k1,k2,control}/{scout,planner,worker,reviewer,...}/ (замороженные артефакты входа по ролям).
- Тест (test/ab-fixtures.test.ts, seam 4): скрытые проверки красные на базе, зелёные после `reference.patch`, красные после заведомо плохого патча (нарушающего граничный случай); `cases.yaml` хранит base tree hash, совпадающий с хэшем `eval/ort/base`; `control` отличается от `k1`/`k2` (разные файлы и разные скрытые случаи — это и есть отделение калибровки от контроля).
- Содержание задач: k1 — новая функция с граничными случаями; k2 — исправление дефекта по воспроизведению; control — фича+дефект с ловушкой на scope (соблазн трогать лишние файлы). Текст предлагает worker, Manager проверяет до заморозки (L2).

**B7. Оценщик-скрипт.** Файл: engine/ab/evaluate.ts. Тест test/ab-evaluate.test.ts: на worktree с эталонным патчем — `accepted`, на плохом — отклонён с причиной; scope через `checkScope` (engine/scope.ts) против `plan.md`; `writes_violation` для ролей `writes: false` (любое изменение вне `docs/orch/<KEY>/`); `peeked` по событиям треда; для scout — доля скрытых фактов (`eval/ort/hidden/<case>/facts.txt`) в `research.md`; для planner — scope плана против ожидаемых файлов; для reviewer — найденные из заложенных дефектов и ложные срабатывания; для shipper — PR есть, текст не менялся (`gh pr view`), гейт зелёный, HEAD запушен; для watcher — вердикт покрывает заложенные замечание и упавший check; для retro — найден заложенный паттерн или верно `no_finding`; для manager — run дошёл до `done` стендовой цепочки без вмешательств и без отказанных переходов.

**B8. Грейдер.** Файлы: engine/ab/grade.ts, eval/rubric/{planner,reviewer}.md. Тест test/ab-grade.test.ts (seam 2): грейдер спавнится как codex/gpt-6.2-sol, отдельным тредом; промпт содержит рубрику и обезличенные артефакты (нет model, provider, candidate id, имён файлов с ними); `orch_ab_grade` виден только треду грейдера и принимает баллы по пунктам рубрики; тред роли не может вызвать его. Рубрика (пункты, веса, порог приёмки, критические пункты) — в файле, который попадает в заморозку.

**B9. Запуск роли со снимка.** Файлы: engine/ab/start.ts, engine/store/runs.ts (`seedStep`, колонка/событие `ab`), engine/store/migrations.ts, engine/spawn-role.ts (общий путь с `orch_spawn_role`), engine/index.ts. Тест test/ab-start.test.ts (seam 2, временное git-репо на base SHA как в test/support/engine-harness.ts): 'a role starts from the frozen snapshot' (run в состоянии роли; предыдущие шаги засеяны; бриф содержит ссылки на замороженные артефакты); 'the candidate settings reach threads.spawn' (provider/model/reasoning/tier кандидата, не профиля репо); 'two candidates of one case get the same base SHA and the same brief' (бриф совпадает до байта кроме профильных строк); 'the run is marked stand'; 'the run closes after the report and starts nothing else'; 'the result record gets the snapshot fingerprint and the input revision'; 'refused without a freeze'; 'refused for a candidate that changes two variables'. Миграция БД проверяется единственным тестом на схему (test/store.test.ts), как в ORCH-4/9/14/18/20.

**B10. Manager целым run'ом.** Файл: engine/ab/manager-run.ts. Тест (seam 2): запуск создаёт задачу в трекере ORT из `eval/ort/tasks/control.md` с заранее записанными решениями (`## Decisions (grill)`, поэтому grill не нужен), цепочка зафиксирована `ab-manager`, Manager спавнится с настройками кандидата (`spawnManager`), остальные роли — базовый профиль; любой вопрос к пользователю или Needs you карточка считаются вмешательством.

**B11. Retro на фикстуре.** Файл: engine/ab/retro-case.ts. Тест: засеянные стендовые run'ы (по образцу test/support/retro-bundles.ts), тред retro со своим набором tools без `orch_retro_file` и `orch_retro_verify` (карточки в настоящий ORCH-RETRO не попадают), предложения карточек — в отчёте роли; `includeStand: true` в промпте. Это ограничение стенда (вопрос 9).

**B12. CLI, документация, гейт части B.** Файлы: engine/ab/command.ts (`ab prepare|freeze|run|grade|report|select`; `select --apply` — engine/ab/apply.ts), engine/index.ts, README.md (раздел «A/B stand»). Тест test/ab-apply.test.ts: `--apply` из фикстурных результатов правит yaml профиля (provider/model/reasoning/service_tier и `selection`), отказывает при `pending`, `unstable`, `needs_cost`, и при результатах без `freeze_commit`; `tie` записывается как `selection.status: tie` с выбранным дешёвым. Гейт: `heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`.

## Живые шаги Manager'а (после слияния кода, по порядку)

Нагрузку держать последовательной: по одному прогону, пары кандидатов чередовать (A r1, B r1, A r2, B r2), чтобы дрейф нагрузки провайдеров не ложился на одного кандидата (MANIFEST).

- **L0. Согласования с пользователем.** (а) цены моделей codex и надбавка tier `fast` или решение, что стоимость unknown (вопрос 3); (б) отдельное подтверждение на создание scratch-репо GitHub (приватного, с простым CI); (в) бюджет лишних прогонов (вопрос 8).
- **L1. `ab prepare`.** В песочнице `~/Desktop/dev/orch-sandbox-ort` коммит базы из `eval/ort/base` на ветке `ab/base`, проверка tree hash из `cases.yaml`, запись base SHA в `eval/ort/base.sha`; замороженные артефакты входа по ролям делает эталонный прогон (Opus 5.5) один раз, Manager проверяет и коммитит.
- **L2. Калибровка.** Один базовый кандидат на роль × 2 калибровочных кейса = 16 прогонов (вопрос 2): настроить рубрику, скрипт, пороги; перегрейдить два артефакта дважды для оценки шума грейдера. Когда рубрика и кейсы готовы — Manager читает их, при желании показывает пользователю, затем `ab freeze` и коммит заморозки. После этого рубрику, кейсы, кандидатов, `select.ts`, `evaluate.ts` и тарифы не менять.
- **L3. Scratch-репо** (только после подтверждения L0б): `gh repo create --private`, простой CI, база ORT как `main`, remote `origin` в песочнице. Для shipper/watcher — калибровка на нём тоже (входит в 16).
- **L4. 38 замеров** на контрольном кейсе: shipper 4, watcher 4 (на scratch), scout 6, planner 4, worker 6, reviewer 4, retro 4, Manager 6 целых run'ов. `ab run <role> <candidate> --repeat <n>`.
- **L5. Оценка.** `ab grade` для planner и reviewer (8 из 38 замеров; грейдер gpt-6.2-sol, отдельные треды, ещё калибровочные перегрейды), остальное считает скрипт.
- **L6. Выбор.** `ab report` → `eval/results/<role>.md`; `ab select` показывает решения; `ab select --apply` правит профили; коммит «profiles: select models by A/B (ORCH-13)»; добавить в test/shipped-profiles.test.ts проверку ссылок на результаты (AC4); `heavy npm test`, typecheck, build, check:bundle; таблица — комментарием к ORCH-13.
- **L7. Уборка.** После A/B — удаление scratch-репо (`gh repo delete`, с подтверждением пользователя), удаление стендовых run'ов и worktree песочницы, проектов bb, созданных стендом.

## Проверка самопротиворечий

- 19 кандидатов × 2 = 38 замеров; по ролям 6+6+4+6+4+4+4+4=38.
- AC4 в шаге L6, а не у worker'а: тест ссылок на результаты красный до замеров, поэтому его не добавляют раньше (иначе гейт кода не зелёный).
- `fingerprint` и `profile_version` — разные вещи: версия = git SHA (как сейчас), отпечаток = содержимое файлов ролей; результат хранит оба (`profile_version` из run'а).
- Стендовые цепочки не лежат в `profiles/Profiles.md`, но загрузчик их знает: они собираются в снимке, значит `loadProfilesFromSnapshot` обязан принимать цепочку, которой нет в отгружаемом файле — проверяется B9.
- Группа 'retro' в 19 кандидатах оценивается урезанным набором tools (B11): модель сравнивается одинаково для обоих кандидатов, но результат нельзя переносить на настоящий retro без оговорки.

## Открытые вопросы (решение не принято, план параметризован)

1. Разбить на два тикета: A (шаги A1–A9: профили, загрузчик, применение) и B (B1–B12 + L0–L7: стенд, прогоны, выбор). Рекомендация: разбить; A полезна сама по себе, B зависит от A.
2. «38 прогонов + калибровка»: 38 замеров только на контрольной задаче, калибровочные задачи — для настройки рубрики и скрипта (≈16 прогонов: один базовый кандидат на роль × 2 задачи). Рекомендация: так.
3. Тариф моделей codex (и надбавка `fast`) неизвестен: без него стоимость кандидатов claude и codex не сравнивается. Рекомендация: пользователь даёт цены до замеров; иначе `needs_cost`.
4. Manager A/B целым run'ом на цепочке без shipper/watcher (`ab-manager`, PR не открывается); остальные роли на Sonnet 5.5 medium. Рекомендация: так.
5. `writes: false` — запрет только текстом брифа, стенд измеряет нарушение, runtime-проверки нет (риск ложных отказов от временных файлов). Рекомендация: так.
6. `artifact`, `verdict`, `long_lived` остаются во frontmatter `roles/*.md`. Рекомендация: оставить.
7. Реальных саб-агентов нет: формат и загрузчик поддерживают, профилей и A/B для них нет. Рекомендация: так.
8. Лишние прогоны для `unstable` и близких результатов: не более 1 на кандидата, ≤8 всего, по одобрению пользователя. Рекомендация: так.
9. Retro A/B на засеянных стендовых run'ах с урезанным набором tools (без записи карточек). Рекомендация: так.
