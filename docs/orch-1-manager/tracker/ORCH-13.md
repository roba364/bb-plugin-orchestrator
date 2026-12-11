Task      ORCH-13 — Role profiles and per-role models chosen by A/B tests
ID        01M9BFNTVP1WY7WYHHW6DWJ7EF
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    -
Created   2026-12-08T18:46:54.583Z
Updated   2026-12-10T16:50:55.113Z

Description
## Parent

ORCH-1

## What to build

У каждой роли оркестратора (manager, scout, planner, worker, reviewer, shipper, watcher) и у каждого её саб-агента есть описанный профиль: как роль выглядит и что использует — provider, model, reasoning level, skills, tools, право записи, бриф. Модель и reasoning для каждой роли выбираются по результатам A/B-тестов на эталонных задачах, а не назначаются заранее. Стартовая матрица из спеки ORCH-1 решением не считается (решение пользователя 2026-12-08).

Перед planner'ом — обсуждение с пользователем (grill): формат профиля, набор эталонных задач, метрики A/B (качество, доработки, время, токены, стоимость), кандидаты моделей на роль.

## Acceptance criteria

- [ ] Формат профиля роли/саб-агента согласован с пользователем и описан в репо плагина.
- [ ] Набор эталонных задач и метрики A/B согласованы с пользователем.
- [ ] A/B прогнаны для каждой роли; результаты (таблица по ролям и кандидатам) приложены к задаче.
- [ ] Профиль каждой роли в репо плагина использует модель и reasoning, выбранные по A/B, с ссылкой на результаты.
- [ ] Загрузчик профилей проверяет, что у каждой роли заданы все поля профиля.
- [ ] На grill согласовать способ сравнения кандидатов на одинаковом исходном состоянии задачи и критерий выбора до начала измерений. Для каждого результата сохранить версию/отпечаток фактического снимка ролей, входную ревизию, provider/model/reasoning, критерий качества, доработки и источник usage/стоимости. Стоимость при неизвестном тарифе отмечать как неизвестную.
- [ ] Проверить результат применения профиля через testing host: у реального запуска роли запрошены выбранные model/reasoning, объявленный тестовый skill доступен там, где указан; для tools и writes указано, чем обеспечивается каждое ограничение. Сегодня skills загружаются из YAML, а engine/tools.ts возвращает skills: []. Проверка наличия полей в файле сама по себе не покрывает этот сценарий.
- [ ] Для калибровки отделить примеры, по которым разрабатывается вариант, от контрольного примера. Исходный prompt, base SHA, права, harness, способ измерения и заранее согласованная рубрика одинаковы. Ответник независим от worker. Повторять близкие/нестабильные результаты с учётом бюджета grill; показывать число прогонов, не объявлять победителя по единичному небольшому выигрышу.
- [ ] При выборе между кандидатами сначала проверить поведенческую приёмку и отсутствие новых технических вмешательств, затем время и стоимость. Изменение модели и изменение маршрута проверяются раздельно. Методологический референс — https://github.com/AlexGladkov/evals/blob/main/MANIFEST.md

## Blocked by

- ORCH-4


Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-10T08:13:43.425Z  system  agent (thr_jbgp2xtxg6)  -            Status changed to Todo by agent (thr_jbgp2xtxg6)
2026-12-10T14:52:12.804Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T15:32:10.309Z  agent   ORCH-MANAGER            Claude Code  Grill с пользователем (2026-12-10), решения: 1. Формат профиля: отдельные `profiles/<role>.yaml` (provider, model, reasoning, service_tier при необходимости, skills, tools, writes, ссылка на результаты A/B; сабагенты — тот же набор полей). Бриф остаётся в `roles/<id>.md`. Загрузчик требует все поля. 2. Эталонные задачи: песочница ORT, фиксированный base SHA; 2 калибровочные + 1 контрольная. 3. Кандидаты (reasoning как указано): - manager: Opus 5.5 medium · gpt-6.2-sol medium · Sonnet 5.5 medium - scout: Sonnet 5.5 medium · gpt-6-luna high fast · gpt-6.2-sol medium - planner: Opus 5.5 medium · gpt-6.2-sol medium - worker: Sonnet 5.5 medium · gpt-6-luna high fast · gpt-6.2-sol medium - reviewer: Opus 5.5 high · gpt-6.2-sol medium - shipper: Haiku 5.5 medium · gpt-6-luna medium - watcher: Sonnet 5.5 medium · gpt-6.2-sol medium - retro: Opus 5.5 medium · gpt-6.2-sol medium (19 кандидатов) 4. Повторы: 2 прогона на кандидата. 5. Оценщик: скрипт (скрытые от worker тесты контрольной задачи, scope, доработки, время, usage) + независимый грейдер gpt-6.2-sol по рубрике, зафиксированной до замеров (качество плана/ревью). 6. Критерий: приёмка во всех прогонах и без ручного вмешательства → меньше доработок → время → стоимость (unknown помечается). При равенстве 1–2 и разнице <20% по 3–4 — берём дешевле, победителя не объявляем. 7. Изоляция: роль стартует со снимка (замороженные артефакты предыдущих шагов, один base SHA); manager — целым run'ом, остальные роли на базовой модели. 8. Shipper/watcher: приватный scratch-репо GitHub с простым CI, после A/B удалить; создание — с отдельным подтверждением пользователя.
2026-12-10T16:22:45.299Z  agent   ORCH-MANAGER            Claude Code  Решения по открытым вопросам плана `docs/orch/ORCH-13/plan.md` (0ead9df), пользователь 2026-12-10: 1. Разбиение: ORCH-13 = часть A (профили, загрузчик, применение; шаги A1–A9; AC1, AC5, AC7 и формат поля `selection` из AC4). Часть B (стенд, 38 замеров, выбор; шаги B1–B12 и L0–L7; AC2, AC3, AC4-выбор, AC6, AC8–AC10) — новый тикет ORCH-22, после ORCH-13. 2. Калибровка: базовый кандидат на роль × 2 калибровочные задачи (~16 прогонов); 38 замеров только на контрольной. 3. Цены: Manager нашёл сам (ниже, в ORCH-22). 4. Manager A/B: цепочка без shipper/watcher, остальные роли Sonnet 5.5 medium. 5. `writes: false`: бриф + замер нарушения на стенде, без runtime-запрета. 6. `artifact`/`verdict`/`long_lived` остаются во frontmatter `roles/*.md` (решение Manager'а, рутинное). 7. Саб-агенты: только формат и загрузчик, профилей и A/B нет (решение Manager'а, рутинное). 8. Доп. прогоны: ≤1 на кандидата, ≤8 всего, каждый с одобрения пользователя. 9. Retro A/B на засеянных стендовых run'ах с урезанными tools; перенос на настоящий retro с оговоркой.
2026-12-10T16:50:54.937Z  agent   ORCH-MANAGER            Claude Code  Часть A закрыта Manager'ом. Merge `92f36a6` в epic/orch-1 (ticket head `f3ec287`: 93e46aa, b02e294, feca7b6, f3ec287; план 0ead9df, шаги A1–A9). Проверки в main checkout после merge: `npm ci`, `heavy npm test` 967/967, `typecheck`, `bb plugin build .`, `npm run check:bundle` — ok; reload ok. Живая проверка (ORT-9, research, run d31af5b7): Manager-тред claude-code / claude-opus-5-5 / medium = `profiles/manager.yaml`; scout-тред claude-sonnet-5-5 / medium = `profiles/scout.yaml`; снимок run'а содержит `roleProfiles` всех 8 ролей, profile_version = 92f36a6; run дошёл до done, Manager вызвал orch_* (tools из профиля работают). Не проверено вживую: service_tier fast в реальном спавне, skills из профиля (у всех ролей `skills: []`) — покрыто тестами profile-apply через testing host. Ревью: 1 major (tools Manager'а при битом профиле) + 3 minor + 2 nit → доработка 1/3; повторное ревью: major (Manager на legacy-run'е без tools) → доработка 2/3 (fix ровно по предложению reviewer'а, проверен Manager'ом по diff). Scope расширен решением пользователя: components/runs/RunCard.tsx (tier в карточке шага). Ограничение: после рестарта плагина с битыми профилями retro стартует без tools (Profiles.md). Часть B — ORCH-22.
2026-12-10T16:50:55.113Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
