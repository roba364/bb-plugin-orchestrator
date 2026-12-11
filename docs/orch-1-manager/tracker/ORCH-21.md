Task      ORCH-21 — Retro part B: ORCH-RETRO cards, retro flow and skill, story 47
ID        01M9G3V793XN82RC437EDDFX1P
Project   ORCH — Orchestrator
Status    done
Priority  high
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-10T13:56:20.388Z
Updated   2026-12-10T14:51:13.602Z

Description
## Parent
ORCH-1

## What to build
Часть B тикета ORCH-10 (разбит решением пользователя 2026-12-10). План-контракт общий: `docs/orch/ORCH-10/plan.md` (68cef08), разделы 6–8 и шаги 7–12 TDD-плана. Часть A (ORCH-10): метрики, захват начала запроса, CI/push, `orch_metrics`, `orch_run_case`, `mark`.

В этой части: `orch_retro_file` (эпик ORCH-RETRO найти или создать, карточка, dedup, гонка), `orch_retro_verify`, retro-поток `bb orchestrator retro` с ролью `roles/retro.md` и skill `/orchestrator-retro`, story 47 (`/orchestrator ORCH-RETRO`).

## Acceptance criteria
- [ ] AC1. Тот же dedup-ключ добавляет комментарий, новая задача не создаётся.
- [ ] AC2. Эпик ORCH-RETRO создаётся, если его нет.
- [ ] AC4. Скилл явно запрещает мерджить собственные PR.
- [ ] AC6 (часть). Два одновременных `orch_retro_file` с одним ключом оставляют один эпик и одну открытую задачу (через трекер, включая первый эпик).
- [ ] AC9. Ретро заполняет карточку полями из ORCH-10; без находки допустим итог без новой задачи; повторный анализ того же run не дублирует вхождение; другой run с тем же механизмом дополняет карточку.
- [ ] AC10. ORCH-RETRO пишется в связанный проект оркестратора даже при разборе задач приложений; OR-7 (01M9FNBWD6QH95YGX82FHZVZSZ) переиспользуется по устойчивой ссылке; в чистой установке создаётся один раз (найти существующий, иначе создать в проекте, связанном с bb-проектом retro-потока); OR-8 не засчитывается как автоматическая запись.
- [ ] AC11. Проверка внедрённых изменений: исход «подтвердилось / ухудшилось / недостаточно данных», ссылки, решение по версии; merge сам по себе эффект не подтверждает.
- [ ] AC12. Story 47: `/orchestrator ORCH-RETRO` ведёт к каноническому эпику; два последовательных запуска не создают одноимённых задач; запуск по OR-ключу работает.

Решения пользователя по плану — в комментарии ORCH-MANAGER к ORCH-10.

## Blocked by
- ORCH-10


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
2026-12-10T14:22:09.364Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T14:51:13.439Z  agent   ORCH-MANAGER            Claude Code  Закрыт Manager'ом. Merge `23ec940` в epic/orch-1 (ticket head `83ec89a`, план ORCH-10 68cef08 шаги 7–12). Проверки в main checkout после merge: `npm ci`, `heavy npm test` 932/932, `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok. Живая проверка: `bb orchestrator retro --period 1 "…"` из проекта оркестратора запустил retro-поток (thr_nyumrue6jh), запись в orch_retro_threads появилась. Поток вызвал orch_metrics и orch_run_case, разобрал ORT-2/3/4/8; run'ы ORT-5 и ORT-6, помеченные `mark --stand`, в выборку не попали. Находок нет → записан `no_finding` на ORT-8, новых задач в OR-7 не создано (по AC9 допустимо). pendingChecks/cards пусты. Пропуски старых данных (path_only, unknown usage, нет requested_at) названы. Не проверено вживую: создание карточки и dedup в OR-7, orch_retro_verify, `/orchestrator ORCH-RETRO` (запуск по OR-7 запустил бы пилот OR-8 как работу) — покрыто тестами retro-file/race/verify/start. Ревью: OK + 3 minor → доработка 1/3 (recoverClaim не берёт закрытые/учтённые карточки; ограничение comparable runs в README; тест «подзадача ORCH-RETRO не эпик»).
2026-12-10T14:51:13.602Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
