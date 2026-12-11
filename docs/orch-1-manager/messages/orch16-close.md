Закрыт Manager'ом. Merge `4ac75d9` в epic/orch-1 (ticket head `41eabe7`, план 2023ff4).

Проверки в main checkout после merge: `npm ci`, `heavy npm test` 810/810, `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok. Backfill в живой БД: у существующих run'ов проставлен task_id.

Живой прогон (песочница ORT, research): run ORT-8 запущен; во время работы scout'а префикс проекта переименован ORT→ORS. `bb orchestrator start ORS-8` отказал: «already has an active run c0f233af… (state scout, Manager …); nothing was started»; активный run один. Старый ключ ORT-8 после переименования префикса не резолвится («not found») — переименование префикса alias не создаёт (известно из плана), второго run'а нет. Run завершился по id задачи: комментарий scout'а и статус in_review легли на ORS-8. Префикс возвращён ORS→ORT.

Ревью: OK без находок. Флак runs-panel устранён (buildFeed один раз на файл; под нагрузкой 150 процессов 8/8 прогонов зелёные, idle 6.6 с вместо 24 с).
Не проверено вживую: перенос задачи между двумя трекер-проектами одного bb-проекта (alias-путь) и параллельный старт — покрыто test/task-identity.test.ts.
Наблюдение ревью (вне Q3): параллельные `bb orchestrator start` для задачи без активного run создают двух Manager'ов с отдельными checkout; второй orch_start_run отклоняется.
