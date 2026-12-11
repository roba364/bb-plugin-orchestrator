Часть A закрыта Manager'ом. Merge `4bd589d` в epic/orch-1 (ticket head `3fe83f7`, план 68cef08, шаги 1–6). Часть B — ORCH-21.

Проверки в main checkout после merge: `npm ci`, `heavy npm test` 889/889, `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok.

Живая проверка: `bb orchestrator mark ORT-6 --stand …` и `mark ORT-5 --stand …` пометили run'ы песочницы (контрольный пример ORCH-17, намеренная остановка Manager'а ORCH-14); повторная метка ORT-5 идемпотентна («already marked»); в журнале 2 события stand_event. orch_metrics и orch_run_case доступны только retro-потоку, который появится в ORCH-21, — их живая проверка там.

Ревью: OK + 2 minor → доработка 1/3 (снимок CI в фоне после комментария и уведомления; неудачный снимок не затирает удачный, событие ci_snapshot_failed только при смене ошибки), дельта проверена Manager'ом.
Известное: неудачный снимок после merge оставляет более ранний удачный (на момент блока) без обновления; повтор события после reload плагина (карта ошибок в памяти).
