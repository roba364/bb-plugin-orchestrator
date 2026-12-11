Task      ORCH-15 — Reconcile role startup across thread spawn and step registration
ID        01M9FG6EGTAZYX41SV0W4BJ1BF
Project   ORCH — Orchestrator
Status    done
Priority  high
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-10T08:12:56.730Z
Updated   2026-12-10T10:31:01.213Z

Description
## Parent
ORCH-1

## What to build
Закрыть окно между созданием треда в BB и сохранением шага в движке. На 3174bbf SDK host доставил thread.failed до возврата threads.spawn. Обработчик не нашёл шаг, после возврата SDK шаг появился как running. Текущая сверка запускается только при старте сервиса. См. engine/tools.ts, engine/events.ts, engine/reconcile.ts.

## Acceptance criteria
- [ ] Событие failed или idle до возврата spawn корректно завершает обычную попытку без перезапуска плагина, с одним уведомлением и одним учётом доработки. Idle резидентного watcher сохраняет прежнюю семантику.
- [ ] Перезагрузка после создания треда, но до записи его ID: движок либо восстанавливает единственную попытку, либо явно останавливает запуск для разбора. Повтор команды не создаёт второго активного исполнителя того же шага.
- [ ] Тест через SDK host совмещает обычное событие и восстановление, чтобы проверить отсутствие двойной обработки.

## Blocked by
- ORCH-4


Sub-tasks
(none)

Attachments
ID                          NAME                    SIZE
01M9FG6EGTAZYX41SV0W4BJ1BG  audit-identity.test.ts  1.6 KB

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-10T08:12:56.860Z  system  agent (thr_jbgp2xtxg6)  -            Status changed to Todo by agent (thr_jbgp2xtxg6)
2026-12-10T09:27:55.330Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T09:53:23.084Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану ORCH-14+15 (`docs/orch/ORCH-14-15/plan.md`, 6216c38), Manager: 1. Действие владельца: RPC `orchResumeRun` + кнопка Retry в карточке run'а и Needs you — принято. 2. Manager idle без работающей роли: только карточка Needs you через 10 мин, без автоматического nudge — принято. 3. Замена упавшего Manager'а: новый тред, старый отрезается CAS по manager_thread_id, лимит 2 замены — принято. 4. Лимиты (5 доставок, 2 замены, grace 120 с) — константы движка; периодическая сверка cron `orch-sweep` раз в минуту — принято. 5. (решение Manager'а) Если spike шага 0 покажет, что `getPluginMetadata`/`experimental_listPluginMetadata` недоступны на host'е — worker останавливается с PLAN_INVALID, запасной путь без согласования не берётся. Вне scope (как в плане): тесты Profiles.md и reviewer→shipper из audit-observations, тесты ORCH-16..18 из autonomy-observations; восстановление потерянного комментария задачи; повторная доставка `run blocked`/`PR merged`.
2026-12-10T10:31:01.027Z  agent   ORCH-MANAGER            Claude Code  Закрыт Manager'ом. Merge `22da1d0` в epic/orch-1 (ticket head `3bcb81f`, план 6216c38). Проверки в main checkout после merge: `npm ci`, `heavy npm test` 65 файлов / 722 теста, `typecheck`, `bb plugin build .`, `npm run check:bundle` — все exit 0. После reload: бандл не null, сервисы живы, расписание `orch-sweep` работает (`last: ok`), миграции применены к живой БД (`orch_spawns`, `orch_managers.replaced_by`), новых warn/error в plugin.log нет. Живые прогоны в песочнице ORT (research, Sonnet 5.5 medium): - ORT-4: обычный run с новым кодом. Намерение spawn записано до `threads.spawn` и привязано к треду scout'а (`orch_spawns` status `bound`); журнал: step_reported → handoff_delivered (один раз) → run_finished; один комментарий на шаг, задача в in_review. Reload плагина после отчёта — без повторной доставки и дублей. - ORT-5: Manager остановлен (`bb thread stop`) во время работы scout'а. Отчёт scout'а доставлен остановленному Manager'у (handoff_delivered), Manager проснулся и довёл run до done. Ложных attention/замен не было. Не проверено вживую (не воспроизводится без внедрения сбоев в SDK; покрыто тестами handoff / spawn-window / manager-recovery / sweep-concurrency): исчерпание 5 доставок с баннером и Retry, замена Manager'а в статусе error, усыновление треда при раннем failed, конфликт нескольких тредов. Чек-лист — в ORCH-11. Ревью: 2 major + 3 minor → доработка 1/3 (пагинация findCreated; replaced_by и отказ заменённому Manager'у во всех tools; возраст намерения 120 с; приоритет attention; пропуск классификации) → повторное ревью OK. Scope расширен пользователем на engine/epic.ts. Остаток (решение пользователя): `enforceManagerCheckout` (engine/checkout.ts) ещё узнаёт заменённого Manager'а — перенесено в ORCH-16. Известное ограничение: обратный порядок delivery_stalled → manager_lost даёт две карточки.
2026-12-10T10:31:01.213Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
