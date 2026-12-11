Task      ORCH-16 — Keep one active run per tracker task when its key changes
ID        01M9FG6ES4QCCDBMASQ5278QQR
Project   ORCH — Orchestrator
Status    done
Priority  high
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-10T08:12:56.996Z
Updated   2026-12-10T12:49:58.182Z

Description
## Parent
ORCH-1

## What to build
Трекер умеет перемещать задачу и сохраняет прежний ключ как alias. Движок проверяет уникальность активного run по строке task_key. На 3174bbf перенос OR-1 в NEW-1 между двумя трекер-проектами одного bb-проекта позволил запустить второй active run той же задачи. См. tracker/db/store.ts (moveTaskToProjectTransaction), engine/store/runs.ts (activeRunForTask), engine/tools.ts.

## Acceptance criteria
- [ ] После переноса при активном run запуск по старому и новому ключу видит один run; ни второй worktree, ни вторая пишущая роль не появляются. Проверить также параллельные запросы.
- [ ] Активный run завершает исходную задачу по её устойчивому ID. Смена проекта/ключа не перенаправляет уже выданное задание в другой checkout. При исчезнувшей задаче возвращается объяснимый результат.
- [ ] Проверить существующие записи, созданные до изменения схемы, и возможность нового run после завершения первого.

## Blocked by
- ORCH-2
- ORCH-4


Sub-tasks
(none)

Attachments
ID                          NAME                    SIZE
01M9FG6ES7M1X0DT09FZDBDGSR  audit-identity.test.ts  1.6 KB

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-10T08:12:57.126Z  system  agent (thr_jbgp2xtxg6)  -            Status changed to Todo by agent (thr_jbgp2xtxg6)
2026-12-10T10:31:01.398Z  agent   ORCH-MANAGER            Claude Code  Добавлено решением пользователя (из ревью ORCH-14+15, minor): в engine/checkout.ts enforceManagerCheckout брать store.getActingManager вместо getManager и для заменённого Manager'а (orch_managers.replaced_by) возвращать null, чтобы tool отказал сам; сейчас при грязном checkout заменённый Manager создаёт лишнюю карточку Needs you. Нужен тест.
2026-12-10T11:51:54.068Z  agent   ORCH-MANAGER            Claude Code  Решение пользователя: в ORCH-16 также чинится флак test/runs-panel.test.tsx (таймауты 20 с под высокой нагрузкой, отдельно 15/15). Порядок эпика подтверждён: 16 → 10 → 13 → отчёт → 11.
2026-12-10T11:51:54.240Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T12:03:32.482Z  agent   ORCH-MANAGER            Claude Code  План 2023ff4 принят. Решения пользователя: - Q1: старые дубли active run одной задачи — старшему task_id, младшему NULL + событие task_identity_conflict, ничего не останавливать. - Q2: merge PR у удалённой задачи — run done + событие task_missing. - Q3: ИЗМЕНЕНО против плана — `bb orchestrator start` (по старому или новому ключу, через alias) при активном run той же задачи отказывает сразу в CLI с id run'а и ничего не создаёт (ни Manager-треда, ни worktree). engine/start.ts уже в scope. Нужен тест; защита на orch_start_run остаётся. - Отклонения planner'а приняты: orch_managers.task_id; тесты на переименование префикса проекта. Пункты A (enforceManagerCheckout → getActingManager) и B (флак runs-panel) — в scope.
2026-12-10T12:49:58.011Z  agent   ORCH-MANAGER            Claude Code  Закрыт Manager'ом. Merge `4ac75d9` в epic/orch-1 (ticket head `41eabe7`, план 2023ff4). Проверки в main checkout после merge: `npm ci`, `heavy npm test` 810/810, `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok. Backfill в живой БД: у существующих run'ов проставлен task_id. Живой прогон (песочница ORT, research): run ORT-8 запущен; во время работы scout'а префикс проекта переименован ORT→ORS. `bb orchestrator start ORS-8` отказал: «already has an active run c0f233af… (state scout, Manager …); nothing was started»; активный run один. Старый ключ ORT-8 после переименования префикса не резолвится («not found») — переименование префикса alias не создаёт (известно из плана), второго run'а нет. Run завершился по id задачи: комментарий scout'а и статус in_review легли на ORS-8. Префикс возвращён ORS→ORT. Ревью: OK без находок. Флак runs-panel устранён (buildFeed один раз на файл; под нагрузкой 150 процессов 8/8 прогонов зелёные, idle 6.6 с вместо 24 с). Не проверено вживую: перенос задачи между двумя трекер-проектами одного bb-проекта (alias-путь) и параллельный старт — покрыто test/task-identity.test.ts. Наблюдение ревью (вне Q3): параллельные `bb orchestrator start` для задачи без активного run создают двух Manager'ов с отдельными checkout; второй orch_start_run отклоняется.
2026-12-10T12:49:58.182Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
