Закрыт Manager'ом. Merge `23ec940` в epic/orch-1 (ticket head `83ec89a`, план ORCH-10 68cef08 шаги 7–12).

Проверки в main checkout после merge: `npm ci`, `heavy npm test` 932/932, `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok.

Живая проверка: `bb orchestrator retro --period 1 "…"` из проекта оркестратора запустил retro-поток (thr_nyumrue6jh), запись в orch_retro_threads появилась. Поток вызвал orch_metrics и orch_run_case, разобрал ORT-2/3/4/8; run'ы ORT-5 и ORT-6, помеченные `mark --stand`, в выборку не попали. Находок нет → записан `no_finding` на ORT-8, новых задач в OR-7 не создано (по AC9 допустимо). pendingChecks/cards пусты. Пропуски старых данных (path_only, unknown usage, нет requested_at) названы.
Не проверено вживую: создание карточки и dedup в OR-7, orch_retro_verify, `/orchestrator ORCH-RETRO` (запуск по OR-7 запустил бы пилот OR-8 как работу) — покрыто тестами retro-file/race/verify/start.

Ревью: OK + 3 minor → доработка 1/3 (recoverClaim не берёт закрытые/учтённые карточки; ограничение comparable runs в README; тест «подзадача ORCH-RETRO не эпик»).
