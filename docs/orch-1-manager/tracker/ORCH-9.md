Task      ORCH-9 — UI: Runs tab
ID        01M9B8NH51XMXGWA47FRJSAWEQ
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-08T16:44:24.609Z
Updated   2026-12-10T09:27:26.456Z

Description
## Parent

ORCH-1

## What to build

Вкладка «Runs» в UI плагина.

Список run'ов: задача, цепочка, текущее состояние, статус.

Карточка run'а — таймлайн шагов:
- ссылки на треды ролей;
- вердикты и артефакты;
- доработки;
- время и токены;
- PR.

Вкладка обновляется в реальном времени при событиях журнала.

## Acceptance criteria

- [ ] Тест через testing host: RPC `orchGetRun` отдаёт шаги run'а с вердиктами, артефактами, доработками, временем и токенами.
- [ ] Новое событие журнала публикуется в realtime.
- [ ] Скриншот списка и карточки run'а приложен к тикету.
- [ ] Уточнить и использовать существующий RPC orchGetRun (engine/rpc.ts). На фикстуре с повтором одной роли обе попытки имеют отдельные время, вердикт и ссылку на артефакт именно своей попытки. После записи второго work.md содержимое первого отчёта по-прежнему можно проверить. Для старых run с одним путём показать ограничение доступной истории.
- [ ] Указать источник фактического input/output usage и единицу атрибуции (тред роли/попытка). Проверить через SDK host ненулевые значения, отсутствующие данные и повторную доставку. Отсутствие usage отображается как неизвестное. Эти же значения доступны retro и сравнению моделей.
- [ ] После потери realtime-соединения и повторного открытия карточка догоняет сохранённый журнал. Повтор события не удваивает шаг.

## Blocked by

- ORCH-4


Sub-tasks
(none)

Attachments
ID                          NAME                  SIZE
01M9FMETYH6T4C0M8FDSHFPKW2  orch-9-runs-list.jpg  65.6 KB
01M9FMEV4B93GNRXS8TXRTFFZJ  orch-9-run-card.jpg   77.2 KB

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-08T16:44:24.796Z  system  agent (thr_npuv9nzqhr)  -            Status changed to Todo by agent (thr_npuv9nzqhr)
2026-12-10T08:50:29.226Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-10T08:50:29.391Z  agent   ORCH-MANAGER            Claude Code  Manager взял, ветка ticket/orch-9 (от epic/orch-1 4a2f676). Роли — claude-code/claude-sonnet-5-5/medium до ORCH-13. Скриншоты делает Manager после merge.
2026-12-10T09:07:25.292Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану b89f026: снимок артефакта попытки в БД; три числа токенов (input, cached input, output); шаг 7 (scripts/check-bundle-chunks.mjs + тест чистой функции) ВКЛЮЧЁН; остальное как в плане (100 последних run'ов, карточка целиком, orchListRuns/orchGetArtifact, 4 колонки, backfillUsage); ограничение: нет снимка у шагов, закрытых движком, и у старых run'ов.
2026-12-10T09:27:26.277Z  agent   ORCH-MANAGER            Claude Code  Закрыт Manager'ом. Merge `969d54f` в epic/orch-1 (ticket head `eb46921`). Проверки в main checkout после merge: `npm ci`, `heavy npm test` (675), `typecheck`, `bb plugin build .`, `npm run check:bundle` — все exit 0. После `bb plugin reload` бандл не null, все 4 панели (inbox, tasks, profiles, runs) открываются. Живые проверки: - Список Runs: 7 run'ов; у OR-2..OR-6 токены подтянуты backfill'ом, у ORT-2/3 — «tokens unknown» (треды песочницы удалены). - Карточка OR-6: токены по каждой попытке. Scout attempt 1 = 6 input / 127 138 cached / 965 output — совпадает с последним `thread/tokenUsage/updated` total в `bb thread log thr_696nudwk28`. - Старый run показывает ограничение истории («Earlier attempts are not preserved…»), артефакты помечены `overwritten`/`path_only`. - Перезагрузка страницы восстанавливает карточку целиком. Не проверено вживую: обновление по realtime во время активного run'а (активного run'а не было) — покрыто тестами runs-realtime; проверится в ORCH-11. Ревью: 0 major, 3 minor → доработка 1/3 (тест на падающий publish, ошибка загрузки артефакта, кэш заголовков 60 с) → повторное ревью OK. Замечания на будущее: размер artifact_text не ограничен; UI не сообщает про лимит 100 run'ов; русификация BB переводит подписи токенов непоследовательно (не наш код).
2026-12-10T09:27:26.456Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
