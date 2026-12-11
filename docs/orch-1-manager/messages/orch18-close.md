Закрыт Manager'ом. Merge `ddc6a10` в epic/orch-1 (ticket head `b450bbd`, план edf29cc).

Проверки в main checkout после merge: `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok. `heavy npm test`: 788–789 из 790 — падают по таймауту 20 с разные тесты `test/runs-panel.test.tsx` (ORCH-9) при load average 40–70; отдельный прогон файла 15/15 зелёный. Флак под нагрузкой, к ORCH-18 не относится (все тесты pr-ready зелёные) — записан как известная проблема.

Ревью: OK + 2 minor → доработка 1/3 (retract удаляет строку только после успешного withdraw, ретрай на следующем проходе; строка HAS_HOOKS в таблице AC1), дельта проверена Manager'ом.
Решения пользователя: пустой rollup при CLEAN = ready после 2 проходов; карточка Needs you + пуш с withdraw и silent; 2 прохода на одном head; UNSTABLE = не готов.
Живой GitHub не использовался: проверка на реальном PR — в чек-листе ORCH-11.
