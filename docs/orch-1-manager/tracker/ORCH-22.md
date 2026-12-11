Task      ORCH-22 — Role model A/B stand, runs and selection (ORCH-13 part B)
ID        01M9GC7AH6MPWZWSY6EKBWWMHH
Project   ORCH — Orchestrator
Status    in_progress
Priority  high
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-10T16:22:45.542Z
Updated   2026-12-10T16:51:07.999Z

Description
## Parent

ORCH-1

## What to build

Часть B ORCH-13: A/B-стенд, прогоны и выбор моделей ролей. План — `docs/orch/ORCH-13/plan.md` (часть B, шаги B1–B12, живые шаги Manager'а L0–L7). Решения grill и открытых вопросов — комментарии ORCH-MANAGER в ORCH-13.

## Acceptance criteria

- [ ] AC2: эталоны ORT (2 калибровочные + 1 контрольная, base SHA, скрытые проверки) и метрики зафиксированы в репо (`eval/`).
- [ ] AC3: A/B прогнаны для каждой роли (19 кандидатов × 2 на контрольной + ~16 калибровочных, доп. ≤1 на кандидата и ≤8 всего с одобрения пользователя); таблица по ролям и кандидатам приложена к ORCH-13/ORCH-22.
- [ ] AC4: `bb orchestrator ab select --apply` пишет выбор в `profiles/<role>.yaml` со ссылкой на результаты; тест shipped-profiles.
- [ ] AC6: запись результата — отпечаток снимка ролей, входная ревизия, provider/model/reasoning/tier, критерий качества, доработки, usage и источник стоимости; неизвестный тариф = unknown.
- [ ] AC8: одинаковое исходное состояние; рубрика/кейсы/кандидаты/правило заморожены коммитом до замеров.
- [ ] AC9: калибровка отделена от контроля; грейдер gpt-6.2-sol независим; число прогонов показано; нет победителя по малому выигрышу (<20%).
- [ ] AC10: приёмка и отсутствие вмешательств → доработки → время → стоимость; изменение модели и маршрута раздельно.
- [ ] Shipper/watcher на приватном scratch-репо GitHub (создание и удаление — с отдельным подтверждением пользователя); Manager A/B на цепочке без shipper/watcher; retro на засеянных run'ах.

## Тарифы (найдены Manager'ом 2026-12-10, сторонние агрегаторы; $/1M input/output)

- claude-opus-5-5: 4 / 20; claude-sonnet-5-5: 2 / 10; claude-haiku-5-5: 0.10 / 0.50 (≤100K prompt; выше 0.50 / 2.50)
- gpt-6.2-sol: 2 / 10 (prompt >272K: 4 / 15); gpt-6-luna: 0.10 / 0.50
- Надбавка service tier `fast` у gpt-6-luna не найдена → стоимость fast-прогонов unknown, если не уточним.

## Blocked by

- ORCH-13


Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER  BODY
2026-12-10T16:51:07.999Z  system  agent (thr_gxp5x94nbz)  -         Status changed to In Progress by agent (thr_gxp5x94nbz)
