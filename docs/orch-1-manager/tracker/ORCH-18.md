Task      ORCH-18 — Notify the owner when a pull request is ready for their merge
ID        01M9FJ230ETP8F9S2TD3RS0914
Project   ORCH — Orchestrator
Status    done
Priority  high
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-10T08:45:31.022Z
Updated   2026-12-10T11:37:47.111Z

Description
## Parent
ORCH-1

## What to build
На ff63594 watcher обрабатывает замечания, падения CI, закрытие и merge. На тестовом PR успешный check при пустом списке обсуждений сам по себе не создаёт сообщения владельцу. В последовательном эпике следующий run ждёт merge. Владелец должен узнать, в каком конкретно PR уже требуется его действие, без периодического просмотра доски. Использовать существующую поверхность уведомлений. Автоматический merge не входит в задачу.

## Acceptance criteria
- [ ] На примере репозитория приёмки определить наблюдаемые условия готовности с учётом draft, правил репозитория, обязательных проверок, ревью и конфликтов. Успешность одного произвольного check или отсутствие данных не служат доказательством.
- [ ] Когда условия выполнены, владельцу один раз приходит короткое уведомление с задачей, PR и ожидаемым действием. Повтор опроса и reload не дублируют его.
- [ ] Если новый commit или новый blocking feedback изменил готовность, устаревшее состояние снимается. Следующий подтверждённый переход к готовности снова виден владельцу. Неопределённое состояние не помечается как готовность.
- [ ] Отправка уведомления не завершает run и не запускает следующую подзадачу. Пользовательский merge продолжает эпик по существующим правилам.

## Blocked by
- ORCH-6

Sub-tasks
(none)

Attachments
ID                          NAME                           SIZE
01M9FJ230FXSBN4MBN1X5W1BQH  autonomy-observations.test.ts  2.6 KB

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-10T08:45:31.152Z  system  agent (thr_jbgp2xtxg6)  -            Status changed to Todo by agent (thr_jbgp2xtxg6)
2026-12-10T10:48:27.196Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T10:58:06.520Z  agent   ORCH-MANAGER            Claude Code  План edf29cc принят. Решения пользователя по открытым вопросам (все рекомендации): 1. Пустой statusCheckRollup при CLEAN — ready после подтверждения двумя проходами (репо без CI тоже уведомляет). 2. Уведомление: карточка Needs you + пуш; needsYou возвращает id карточки, новый withdrawNeedsYou(id) и флаг silent (dismiss не будит Manager'а). Scope расширен на server.ts и engine/context.ts. 3. Подтверждение двумя проходами подряд на одном head. 4. UNSTABLE = не готов. Новые элементы (таблица orch_pr_ready, расширенный --json в readPr, двухпроходное подтверждение) приняты. Тест из autonomy-observations — охранный (unknown ≠ ready).
2026-12-10T11:37:46.905Z  agent   ORCH-MANAGER            Claude Code  Закрыт Manager'ом. Merge `ddc6a10` в epic/orch-1 (ticket head `b450bbd`, план edf29cc). Проверки в main checkout после merge: `typecheck`, `bb plugin build .`, `npm run check:bundle` — exit 0; reload ok. `heavy npm test`: 788–789 из 790 — падают по таймауту 20 с разные тесты `test/runs-panel.test.tsx` (ORCH-9) при load average 40–70; отдельный прогон файла 15/15 зелёный. Флак под нагрузкой, к ORCH-18 не относится (все тесты pr-ready зелёные) — записан как известная проблема. Ревью: OK + 2 minor → доработка 1/3 (retract удаляет строку только после успешного withdraw, ретрай на следующем проходе; строка HAS_HOOKS в таблице AC1), дельта проверена Manager'ом. Решения пользователя: пустой rollup при CLEAN = ready после 2 проходов; карточка Needs you + пуш с withdraw и silent; 2 прохода на одном head; UNSTABLE = не готов. Живой GitHub не использовался: проверка на реальном PR — в чек-листе ORCH-11.
2026-12-10T11:37:47.111Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
