Закрыт Manager'ом. Merge `969d54f` в epic/orch-1 (ticket head `eb46921`).

Проверки в main checkout после merge: `npm ci`, `heavy npm test` (675), `typecheck`, `bb plugin build .`, `npm run check:bundle` — все exit 0. После `bb plugin reload` бандл не null, все 4 панели (inbox, tasks, profiles, runs) открываются.

Живые проверки:
- Список Runs: 7 run'ов; у OR-2..OR-6 токены подтянуты backfill'ом, у ORT-2/3 — «tokens unknown» (треды песочницы удалены).
- Карточка OR-6: токены по каждой попытке. Scout attempt 1 = 6 input / 127 138 cached / 965 output — совпадает с последним `thread/tokenUsage/updated` total в `bb thread log thr_696nudwk28`.
- Старый run показывает ограничение истории («Earlier attempts are not preserved…»), артефакты помечены `overwritten`/`path_only`.
- Перезагрузка страницы восстанавливает карточку целиком.

Не проверено вживую: обновление по realtime во время активного run'а (активного run'а не было) — покрыто тестами runs-realtime; проверится в ORCH-11.

Ревью: 0 major, 3 minor → доработка 1/3 (тест на падающий publish, ошибка загрузки артефакта, кэш заголовков 60 с) → повторное ревью OK.
Замечания на будущее: размер artifact_text не ограничен; UI не сообщает про лимит 100 run'ов; русификация BB переводит подписи токенов непоследовательно (не наш код).
