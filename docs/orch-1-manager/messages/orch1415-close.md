Закрыт Manager'ом. Merge `22da1d0` в epic/orch-1 (ticket head `3bcb81f`, план 6216c38).

Проверки в main checkout после merge: `npm ci`, `heavy npm test` 65 файлов / 722 теста, `typecheck`, `bb plugin build .`, `npm run check:bundle` — все exit 0. После reload: бандл не null, сервисы живы, расписание `orch-sweep` работает (`last: ok`), миграции применены к живой БД (`orch_spawns`, `orch_managers.replaced_by`), новых warn/error в plugin.log нет.

Живые прогоны в песочнице ORT (research, Sonnet 5.5 medium):
- ORT-4: обычный run с новым кодом. Намерение spawn записано до `threads.spawn` и привязано к треду scout'а (`orch_spawns` status `bound`); журнал: step_reported → handoff_delivered (один раз) → run_finished; один комментарий на шаг, задача в in_review. Reload плагина после отчёта — без повторной доставки и дублей.
- ORT-5: Manager остановлен (`bb thread stop`) во время работы scout'а. Отчёт scout'а доставлен остановленному Manager'у (handoff_delivered), Manager проснулся и довёл run до done. Ложных attention/замен не было.

Не проверено вживую (не воспроизводится без внедрения сбоев в SDK; покрыто тестами handoff / spawn-window / manager-recovery / sweep-concurrency): исчерпание 5 доставок с баннером и Retry, замена Manager'а в статусе error, усыновление треда при раннем failed, конфликт нескольких тредов. Чек-лист — в ORCH-11.

Ревью: 2 major + 3 minor → доработка 1/3 (пагинация findCreated; replaced_by и отказ заменённому Manager'у во всех tools; возраст намерения 120 с; приоритет attention; пропуск классификации) → повторное ревью OK. Scope расширен пользователем на engine/epic.ts.
Остаток (решение пользователя): `enforceManagerCheckout` (engine/checkout.ts) ещё узнаёт заменённого Manager'а — перенесено в ORCH-16. Известное ограничение: обратный порядок delivery_stalled → manager_lost даёт две карточки.
