Task      ORCH-14 — Recover Manager handoffs after an accepted role report
ID        01M9FG6E1PWT4X96BZE9TQHRVJ
Project   ORCH — Orchestrator
Status    done
Priority  high
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-10T08:12:56.246Z
Updated   2026-12-10T10:31:00.835Z

Description
## Parent
ORCH-1

## What to build
После принятого отчёта пережить временную недоступность Manager и перезапуск плагина. На 3174bbf SDK host сохранил report, threads.send вернул ошибку, а после reload у run остался status active и ни одной попытки доставки. Manager ждёт сообщения, роль уже закончила. См. engine/tools.ts (finishStep и notifyManager), engine/notify.ts, engine/reconcile.ts.

## Acceptance criteria
- [ ] В тесте вызывается orch_report, доставка временно падает. После восстановления связи Manager получает контекст принятого отчёта и может продолжить тот же run без ручного поиска.
- [ ] То же после reload между фиксацией отчёта и отправкой. Если Manager уже перешёл к следующему шагу, повторная доставка не запускает его второй раз и не создаёт повторный комментарий задачи.
- [ ] При невозможности доставить сообщение видны причина и действие владельца. Тест проверяет результат через RPC, сообщения и карточку.
- [ ] Покрыть потерю самого Manager в промежутке без запущенной роли. На ff63594 после старта run, события failed от Manager и orch-reconcile run остаётся active, без шагов и попытки продолжения. Проверить также паузу между переходом и spawn следующей роли.
- [ ] При подтверждённом временном сбое восстановить выполнение того же run с его последнего сохранённого шага, с ограничением повторов и единственным действующим Manager. Если безопасное восстановление невозможно, дать владельцу одно конкретное действие с причиной. Явная остановка пользователем, ожидание ответа на grill, работающая роль и ожидание merge не запускают автоматическое восстановление.

## Blocked by
- ORCH-4


Sub-tasks
(none)

Attachments
ID                          NAME                           SIZE
01M9FG6E1TVWJSDHJZC4WBWX6E  audit-observations.test.ts     1.6 KB
01M9FJ23S91BPE3KEFK3NVK9T2  autonomy-observations.test.ts  2.6 KB

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-10T08:12:56.588Z  system  agent (thr_jbgp2xtxg6)  -            Status changed to Todo by agent (thr_jbgp2xtxg6)
2026-12-10T09:27:55.173Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T09:53:22.905Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану ORCH-14+15 (`docs/orch/ORCH-14-15/plan.md`, 6216c38), Manager: 1. Действие владельца: RPC `orchResumeRun` + кнопка Retry в карточке run'а и Needs you — принято. 2. Manager idle без работающей роли: только карточка Needs you через 10 мин, без автоматического nudge — принято. 3. Замена упавшего Manager'а: новый тред, старый отрезается CAS по manager_thread_id, лимит 2 замены — принято. 4. Лимиты (5 доставок, 2 замены, grace 120 с) — константы движка; периодическая сверка cron `orch-sweep` раз в минуту — принято. 5. (решение Manager'а) Если spike шага 0 покажет, что `getPluginMetadata`/`experimental_listPluginMetadata` недоступны на host'е — worker останавливается с PLAN_INVALID, запасной путь без согласования не берётся. Вне scope (как в плане): тесты Profiles.md и reviewer→shipper из audit-observations, тесты ORCH-16..18 из autonomy-observations; восстановление потерянного комментария задачи; повторная доставка `run blocked`/`PR merged`.
2026-12-10T10:21:17.410Z  agent   ORCH-MANAGER            Claude Code  Ревью: 2 major (пагинация findCreated; старый Manager после замены проходит orch_start_run/orch_next_task/orch_record_decisions), 3 minor. Решение пользователя: scope расширен на engine/epic.ts для фикса единственного действующего Manager'а. Доработка 1/3 отправлена worker'у.
2026-12-10T10:31:00.629Z  agent   ORCH-MANAGER            Claude Code  Закрыт Manager'ом. Merge `22da1d0` в epic/orch-1 (ticket head `3bcb81f`, план 6216c38). Проверки в main checkout после merge: `npm ci`, `heavy npm test` 65 файлов / 722 теста, `typecheck`, `bb plugin build .`, `npm run check:bundle` — все exit 0. После reload: бандл не null, сервисы живы, расписание `orch-sweep` работает (`last: ok`), миграции применены к живой БД (`orch_spawns`, `orch_managers.replaced_by`), новых warn/error в plugin.log нет. Живые прогоны в песочнице ORT (research, Sonnet 5.5 medium): - ORT-4: обычный run с новым кодом. Намерение spawn записано до `threads.spawn` и привязано к треду scout'а (`orch_spawns` status `bound`); журнал: step_reported → handoff_delivered (один раз) → run_finished; один комментарий на шаг, задача в in_review. Reload плагина после отчёта — без повторной доставки и дублей. - ORT-5: Manager остановлен (`bb thread stop`) во время работы scout'а. Отчёт scout'а доставлен остановленному Manager'у (handoff_delivered), Manager проснулся и довёл run до done. Ложных attention/замен не было. Не проверено вживую (не воспроизводится без внедрения сбоев в SDK; покрыто тестами handoff / spawn-window / manager-recovery / sweep-concurrency): исчерпание 5 доставок с баннером и Retry, замена Manager'а в статусе error, усыновление треда при раннем failed, конфликт нескольких тредов. Чек-лист — в ORCH-11. Ревью: 2 major + 3 minor → доработка 1/3 (пагинация findCreated; replaced_by и отказ заменённому Manager'у во всех tools; возраст намерения 120 с; приоритет attention; пропуск классификации) → повторное ревью OK. Scope расширен пользователем на engine/epic.ts. Остаток (решение пользователя): `enforceManagerCheckout` (engine/checkout.ts) ещё узнаёт заменённого Manager'а — перенесено в ORCH-16. Известное ограничение: обратный порядок delivery_stalled → manager_lost даёт две карточки.
2026-12-10T10:31:00.835Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
