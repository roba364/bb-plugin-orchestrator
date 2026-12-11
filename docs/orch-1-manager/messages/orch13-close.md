Часть A закрыта Manager'ом. Merge `92f36a6` в epic/orch-1 (ticket head `f3ec287`: 93e46aa, b02e294, feca7b6, f3ec287; план 0ead9df, шаги A1–A9).

Проверки в main checkout после merge: `npm ci`, `heavy npm test` 967/967, `typecheck`, `bb plugin build .`, `npm run check:bundle` — ok; reload ok.

Живая проверка (ORT-9, research, run d31af5b7): Manager-тред claude-code / claude-opus-5-5 / medium = `profiles/manager.yaml`; scout-тред claude-sonnet-5-5 / medium = `profiles/scout.yaml`; снимок run'а содержит `roleProfiles` всех 8 ролей, profile_version = 92f36a6; run дошёл до done, Manager вызвал orch_* (tools из профиля работают).
Не проверено вживую: service_tier fast в реальном спавне, skills из профиля (у всех ролей `skills: []`) — покрыто тестами profile-apply через testing host.

Ревью: 1 major (tools Manager'а при битом профиле) + 3 minor + 2 nit → доработка 1/3; повторное ревью: major (Manager на legacy-run'е без tools) → доработка 2/3 (fix ровно по предложению reviewer'а, проверен Manager'ом по diff). Scope расширен решением пользователя: components/runs/RunCard.tsx (tier в карточке шага).
Ограничение: после рестарта плагина с битыми профилями retro стартует без tools (Profiles.md).

Часть B — ORCH-22.
