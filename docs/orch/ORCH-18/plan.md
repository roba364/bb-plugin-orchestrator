---
ticket: ORCH-18
epic: ORCH-1
base: ticket/orch-18
scope:
  - engine/pr.ts
  - engine/pr-ready.ts
  - engine/watch.ts
  - engine/context.ts
  - engine/index.ts
  - engine/store/migrations.ts
  - engine/store/runs.ts
  - server.ts
  - README.md
  - test/support/fake-gh.ts
  - test/pr-ready.test.ts
  - test/store.test.ts
seams:
  - "seam 1 — весь плагин через SDK testing host (test/support/engine-harness.ts) с ПОДМЕНЁННЫМ `gh` на PATH (test/support/fake-gh.ts, как в ORCH-6); настоящий `gh` и GitHub не используются. Входы: `gh.pr({...})` (теперь и `isDraft`, `mergeable`, `mergeStateStatus`, `reviewDecision`), `gh.threads([...])`, `pass(h)` (один проход сервиса `orch-pr-watch`, дедуп живёт в БД, второй вызов = «следующая минута»), `reloadHost(h)` (reload плагина), `h.callRpc('updateTask' | 'getTaskByKey')`, `tool(h, 'orch_*')`. Выходы: `needsYouCount(h)` (RPC `attention`), карточка Needs you на доске (`callRpc` доски, как test/handoff.test.ts:189-191: lane `needs_you`, текст `question.question`), `threads.send` / `threads.spawn` (`h.inspection.sdk.callsTo`), `orchGetRun` (status, state, steps, events), статус задачи, `orch_next_task`, журнал вызовов `gh.calls()`. Проверяется только видимое владельцу и Manager'у."
  - "seam 2 — миграции БД (test/store.test.ts): новая таблица читается после `migrateEngine` поверх базы прежней формы; это единственный тест на таблицу, как в ORCH-4, 9, 14."
  - "Не проверяется тестами: настоящие JSON-формы `gh pr view` и настоящие правила репозитория (отложено в ORCH-11, где живого PR нет в этом тикете), macOS-push `notifyMac` (существующая поверхность лент `needs_you`, не меняется), внешний вид карточки."
acceptance:
  - criterion: "AC1. Наблюдаемые условия готовности определены с учётом draft, правил репозитория, обязательных проверок, ревью и конфликтов. Успех одного произвольного check или отсутствие данных не доказательство."
    proof: "test/pr-ready.test.ts › 'a PR is ready only when every condition holds' — таблица на seam 1: база `readyView()` (OPEN, isDraft false, mergeable MERGEABLE, mergeStateStatus CLEAN, reviewDecision APPROVED, один SUCCESS check, нет неразрешённых threads) + по одному отклонению на строку: draft (isDraft true; mergeStateStatus DRAFT), конфликты (mergeable CONFLICTING; mergeStateStatus DIRTY), правила репо / обязательные проверки (mergeStateStatus BLOCKED при зелёном CI), ветка устарела (BEHIND), необязательная проверка падает (UNSTABLE), ревью (CHANGES_REQUESTED, REVIEW_REQUIRED), чеки (FAILURE, CANCELLED, ACTION_REQUIRED, pending IN_PROGRESS / StatusContext PENDING), неразрешённый review thread. Для каждой строки: 3 прохода `pass`, `needsYouCount` не вырос, нет события `pr_ready_notified`, нет `threads.send`. Неопределённость: mergeable UNKNOWN, mergeStateStatus UNKNOWN, неизвестное значение enum, отсутствие любого из четырёх полей, `statusCheckRollup` без записи о ключе — тоже ни карточки, ни событий. 'one green check is not proof' — единственный SUCCESS check при mergeStateStatus BLOCKED и при отсутствии readiness-полей. Тест из вложения autonomy-observations.test.ts ('passing checks on an open pull request produce no merge handoff from the watch service') переносится как есть: `attention`, `threads.send` и события не меняются."
  - criterion: "AC2. Когда условия выполнены, владельцу один раз приходит короткое уведомление с задачей, PR и ожидаемым действием. Повтор опроса и reload не дублируют его."
    proof: "test/pr-ready.test.ts › 'a confirmed ready PR raises one Needs you card' (проход 1 — кандидат, карточки нет; проход 2 — `needsYouCount` +1, одно событие `pr_ready_notified` с `head`; карточка в lane `needs_you`, её текст содержит `OR-1`, URL PR и действие «merge»; проход 3 и 4 ничего не добавляют); '… not twice after a reload' (`reloadHost` после уведомления + 2 прохода: +1 остаётся, `pr_ready_notified` один); '… a reload between the two confirming polls still raises it once' (проход 1, reload, проход 2 → ровно +1); 'a card that the owner dismissed does not come back while the PR stays ready'; 'a failing card insert is retried and raises one card' (`needsYou` бросает один раз → событие `pr_ready_notify_failed`, следующий проход → ровно +1)."
  - criterion: "AC3. Новый commit или новый blocking feedback снимает устаревшее состояние; следующий подтверждённый переход к готовности снова виден; неопределённое состояние не помечается как готовность."
    proof: "test/pr-ready.test.ts › 'a new commit withdraws the card and a new confirmed readiness raises another' (после +1 `headRefOid` меняется, PR остаётся ready: старая карточка снята — `needsYouCount` −1 и событие `pr_ready_retracted` с `reason: head_changed`; через 2 прохода новая карточка, +1 снова); 'a new unresolved thread withdraws the card' (thread появился → карточка снята, `threads.send` watcher'у по ORCH-6 как раньше; thread resolved → 2 прохода → новая карточка); 'a failing check withdraws the card'; 'a draft flip withdraws the card'; 'an undefined reading keeps the state it had' (после уведомления mergeStateStatus UNKNOWN или упавший `gh api graphql`: карточка остаётся, нового нет, событий нет; затем снова CLEAN на том же head — не дубль); 'a candidate is dropped by an undefined reading' (проход 1 ready, проход 2 UNKNOWN, проход 3 ready → карточки ещё нет, проход 4 → +1); 'a pending watcher fix is not ready' (watcher отчитался `fix`, run ещё в `watcher`, PR выглядит чистым → нет карточки)."
  - criterion: "AC4. Уведомление не завершает run и не запускает следующую подзадачу. Merge пользователем продолжает эпик по существующим правилам."
    proof: "test/pr-ready.test.ts › 'the ready notice changes nothing in the run' (после +1: run `active`, state `watcher`, шаги и `threads.spawn` без изменений, `threads.send` Manager'у 0, задача не `in_review`, `orch_finish done` по-прежнему отказ); 'a ready PR of an epic sub-task does not start the next one' (`seedEpic`, oneshot на первой подзадаче до watcher, ready-карточка: `orch_next_task` всё ещё первая подзадача с `activeRunId`, `runCreates` не вырос); 'the owner merge continues the epic as before and clears the card' (gh `MERGED` → `pass`: Manager получил `PR merged`, run `done`, подзадача `in_review`, карточка снята (`needsYouCount` −1), `orch_next_task` → вторая подзадача — тот же ход, что в test/epic.test.ts › 'a merged PR hands the epic to the next sub-task'); 'a closed PR and a blocked run withdraw the card' (CLOSED → blocked: ready-карточка снята, осталась одна карточка blocked; `orch_finish blocked` → снята следующим проходом)."
out_of_scope:
  - "Автоматический merge, `gh pr merge`, включение auto-merge, запрос ревьюеров, перезапуск проверок."
  - "Живой GitHub и реальные правила репозитория: ни одной команды к настоящему `gh`/GitHub; проверка реальных форм JSON и branch protection — чек-лист ORCH-11 (добавить в него пункт «ready-карточка на живом PR»)."
  - "Чтение списка обязательных проверок по имени (`gh pr checks --required`, GraphQL `isRequired`): обязательность берётся из `mergeStateStatus`, который GitHub считает по правилам репо."
  - "Повторные напоминания, эскалация, новые каналы (Slack, почта), настройка уведомлений; пуш остаётся существующим `notifyMac` по ленте `needs_you`."
  - "Сообщение Manager'у о готовности и правки roles/manager.md, roles/watcher.md, Profiles.md и схемы профилей."
  - "Интерфейс вкладки Runs для новых событий и поле готовности в `orchGetRun` (события видны в журнале run'а как есть)."
  - "Остальные тесты вложения autonomy-observations.test.ts (initial input Manager'а, подзадачи, потеря Manager'а) — ORCH-16, 17, 14."
---

# ORCH-18 — владельцу сообщают, что PR готов к его merge

Решения и допущения, на которых стоит план. Всё, что требует согласования, вынесено в «Открытые вопросы» в конце и **не** считается решённым.

## Модель готовности

GitHub уже сводит правила репозитория (обязательные проверки, обязательные ревью, актуальность ветки, конфликты, draft) в `mergeStateStatus`. Свой список «обязательных» проверок плагин не строит: один зелёный check ничего не говорит об обязательных, ревью и конфликтах. Поэтому готовность — конъюнкция независимых сигналов, а любое неизвестное значение даёт `unknown`.

`gh pr view <url> --json state,mergedAt,headRefOid,statusCheckRollup,isDraft,mergeable,mergeStateStatus,reviewDecision` плюс уже читаемые review threads.

| Поле | ready | not ready | unknown |
|---|---|---|---|
| `state` | `OPEN` | `MERGED`/`CLOSED` обрабатываются как сейчас | — |
| `isDraft` | `false` | `true` | поле отсутствует / не boolean |
| `mergeable` | `MERGEABLE` | `CONFLICTING` | `UNKNOWN`, отсутствует, иное |
| `mergeStateStatus` | `CLEAN`, `HAS_HOOKS` | `DIRTY` (конфликт), `BLOCKED` (обязательные проверки/ревью/правила), `BEHIND`, `UNSTABLE` (необязательный check падает/идёт), `DRAFT` | `UNKNOWN`, отсутствует, иное |
| `reviewDecision` | `APPROVED`, `""`, `null` (ревью не требуется) | `CHANGES_REQUESTED`, `REVIEW_REQUIRED` | поле отсутствует, иное |
| `statusCheckRollup` | массив получен; каждая запись `COMPLETED` с `SUCCESS`/`NEUTRAL`/`SKIPPED` (StatusContext — `SUCCESS`) | любая запись FAILURE/TIMED_OUT/STARTUP_FAILURE/CANCELLED/ACTION_REQUIRED/STALE, или не завершена (IN_PROGRESS, QUEUED, PENDING, EXPECTED) | ключ отсутствует, запись неизвестной формы |
| review threads | нет неразрешённых | есть неразрешённый | `gh api graphql` упал (проход не меняет состояние, как сейчас) |
| watcher | последний шаг `watcher` не `reported` (fix ждёт перехода) | шаг `reported` | — |

Правило свёртки: любое `not ready` → not ready; иначе любое `unknown` → unknown; иначе ready. Пустой массив `statusCheckRollup` — известный ответ «проверок нет»; допустим только вместе с `CLEAN` и подтверждением (вопрос 1).

`readPr` сегодня подставляет `state: "OPEN"` и `statusCheckRollup: []` для отсутствующих ключей. Для readiness это скрыло бы «нет данных», поэтому `PrView` получает необязательные поля `isDraft`, `mergeable`, `mergeStateStatus`, `reviewDecision` (`undefined`, если ключа нет) и `checksReported: boolean`; прежние поля и `failedChecks`/`newFeedback` не меняются.

## Состояние и дедуп (БД)

Новая таблица `orch_pr_ready` (одна строка на run): `run_id` PK → `orch_runs`, `head TEXT`, `state TEXT CHECK IN ('candidate','notified')`, `item_id TEXT NULL` (карточка Needs you), `updated_at INTEGER`. Миграция добавляется в конец `ENGINE_MIGRATIONS`, старые не трогаются.

Машина состояний за проход (под `context.reserve('run:<id>')`, как весь проход):

- нет строки, вердикт ready → вставить `candidate` с текущим `head`;
- `candidate` с тем же `head`, вердикт ready → уведомить (карточка) и перевести в `notified` с `item_id`;
- `notified` с тем же `head`, ready → ничего;
- вердикт not ready, либо `head` изменился → если есть карточка и она открыта — снять; удалить строку; событие `pr_ready_retracted` (`reason`: `head_changed` / `not_ready:<причина>`), только если строка была `notified`;
- вердикт unknown → `candidate` удаляется молча, `notified` остаётся как есть (мигающий UNKNOWN не должен снимать и затем дублировать карточку), событий нет.

Дедуп при повторном опросе и reload обеспечивает строка в БД; in-memory состояния нет. Порядок «сначала карточка, потом запись `notified`» — сбой `needsYou` не оставляет ложного `notified`: строка остаётся `candidate`, пишется `pr_ready_notify_failed`, следующий проход повторяет.

Подтверждение `READY_CONFIRMATIONS = 2` последовательных проходов (≈ минута) с одним `head`: GitHub считает `mergeStateStatus` лениво, а проверки регистрируются после push с задержкой, поэтому единичное чтение CLEAN сразу после commit — не подтверждённый переход.

Run, который перестал быть `active`+`watcher` (merge, closed, blocked, `orch_finish blocked`, переход к worker): в начале каждого прохода `retireLeft` снимает его карточку и удаляет строку; в ветках MERGED/CLOSED `pollRun` делает то же сразу, чтобы карточка исчезала в том же проходе.

## Поверхность уведомления

Существующая карточка Needs you (`context.needsYou` → `insertItem` в server.ts), как у `blockRun`/`raiseAttention`; пуш — существующий `notifyMac` по ленте `needs_you`. Слот `attention_json` не используется: он один на run, и `raiseAttention` перезаписывает его другим `kind`, то есть «готов к merge» могло бы затереть `manager_lost`.

Текст: `Run <id8> of <task>: PR is ready for your merge: <url>. Action: review and merge it; the run finishes by itself after the merge.`

Нужны два расширения контракта `needsYou` (вопрос 2): он возвращает id карточки, и появляется `withdrawNeedsYou(id)` (`UPDATE items SET status='dismissed', notify=0 … WHERE status='open'`, как в CLI `done`). Для карточки готовности `silent: true` → `notify: 0`: без этого ответ или dismiss владельца отправил бы в тред Manager'а «The user dismissed this… Proceed with your best judgement», то есть разбудил бы Manager'а, что противоречит AC4.

## Пошаговый TDD-план

Команды: `~/.codex/shared/bin/heavy npx vitest run <файл>` для одного файла; перед сдачей `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`. Комментариев в коде нет. GitHub/push/PR не используются.

1. **Fake gh.** `test/support/fake-gh.ts`: в `FakePr` добавить необязательные `isDraft`, `mergeable`, `mergeStateStatus`, `reviewDecision`; базовый `gh.pr()` их НЕ задаёт (иначе все существующие PR стали бы «готовыми» и test из вложения потерял смысл). Экспортировать `readyView(partial?)` (полный ready-набор из таблицы), `passedCheck(name)`, `pendingCheck(name)`. Проверка: `heavy npx vitest run test/pr-watch.test.ts test/watch-flow.test.ts` остаётся зелёным.
2. **RED, уведомление и дедуп.** Создать `test/pr-ready.test.ts` (`useEngineHarness`, хелперы watching/pass/reloadHost, `needsYouCount`): AC2-тесты и позитивная строка AC1. Запуск → красные (карточки не создаются). Затем перенести из вложения только тест про passing checks; он зелёный уже до реализации — это охранный тест на «unknown ≠ готовность», не RED, и так записывается в отчёт.
3. **GREEN минимум.** `engine/store/migrations.ts` (таблица), `engine/store/runs.ts` (`getReady`, `setReadyCandidate`, `setReadyNotified`, `deleteReady`, `listReady`), `engine/pr.ts` (расширенный `--json`, поля `PrView`), `engine/pr-ready.ts` (`prReadiness(view, threads)` → `ready | not_ready | unknown` + `reason`; `syncReadiness(context, run, view, threads)`; `retireReady(context, run, reason)`; `retireLeft(context)`), `engine/watch.ts`: после блока feedback вызвать `syncReadiness` (разнести доставку feedback в `deliverFeedback`, прежнее поведение и ранние `return` сохранить), `retireReady` в ветках MERGED/CLOSED/`merged_at`, `retireLeft` в начале `pollPullRequests`. Для первого GREEN достаточно проверки `isDraft` и `mergeStateStatus CLEAN` — остальные строки таблицы остаются красными и ведут к следующему шагу.
4. **RED→GREEN, модель.** Дописать таблицу AC1 (все строки not ready и unknown, 'one green check is not proof'), довести `prReadiness` до полной таблицы. После каждой группы — `heavy npx vitest run test/pr-ready.test.ts`.
5. **RED→GREEN, снятие и повторная готовность (AC3).** Тесты 'new commit', 'new thread', 'failing check', 'draft flip', 'undefined reading', 'candidate dropped', 'pending watcher fix'; реализовать ветки машины состояний и проверку `reported` последнего шага watcher'а (`store.listSteps`).
6. **RED→GREEN, `needsYou`.** Тесты 'owner dismissed', 'failing card insert', 'dismiss does not message the Manager' (после dismiss карточки `threads.send` не вызван). Реализация: `engine/context.ts` (`NeedsYouInput.silent?`, `needsYou: … => string | void | Promise<string | void>`, поле `withdrawNeedsYou`), `engine/index.ts` (принять и положить в context), `server.ts` (`needsYou` возвращает id из `insertItem`, `silent` → `notify: false`; `withdrawNeedsYou`). Существующие вызовы `needsYou` (block, attention, checkout) не меняются.
7. **RED→GREEN, run не затронут (AC4).** Тесты 'the ready notice changes nothing in the run', epic-тесты, 'closed PR and blocked run withdraw the card'. Скорее всего зелёные после шагов 3–6; если красные — это баг `retireLeft`/веток MERGED/CLOSED, правится там.
8. **Миграция.** `test/store.test.ts`: строка прежней формы читается после `migrateEngine`, новая таблица пуста и принимает `candidate`/`notified`, CHECK отвергает иное.
9. **Документация.** `README.md`: раздел «Merge-ready notice» (условия, карточка, подтверждение двумя проходами, что автомерж не делается). Без комментариев в коде.
10. **Проверка и коммит.** Полный `heavy npm test`, `heavy npm run typecheck`, `bb plugin build .`, `npm run check:bundle`; `~/.codex/shared/bin/harness-check` не нужен (компонентов harness не удаляем). Коммиты на английском без AI-атрибуции, один смысловой шаг — один коммит (`test: …`, `feat: …`). Живой PR не открывается.

## Самопроверка плана на противоречия

- Тест из вложения требует неизменных `attention`, `threads.send`, событий при одном SUCCESS check без остальных полей: в модели это `unknown` без строки в таблице → ни карточки, ни событий ✔.
- «Один раз» и «повторный переход виден»: дедуп по строке `notified`; повторное уведомление возможно только после `retracted` (новый head, not ready), что и требует AC3 ✔. Мигающий UNKNOWN не снимает `notified`, поэтому не создаёт дубль ✔.
- «Не завершает run»: уведомление не вызывает `completeRun`/`blockRun`/`notifyManager`/`threads.spawn`; ack-доставка Manager'у отключена `silent` ✔.
- Retract при `unknown` отсутствует сознательно; при смене `head` снимается всегда, даже если новое состояние неопределённо ✔.
- В `retireLeft` и ветках MERGED/CLOSED снимается только открытая карточка готовности; карточка `blocked` из `blockRun` — отдельный item и остаётся ✔.

## Открытые вопросы (не решены, план идёт по рекомендации)

См. финальный ответ треда: пустой `statusCheckRollup`, расширение `needsYou` в server.ts, подтверждение двумя проходами.
