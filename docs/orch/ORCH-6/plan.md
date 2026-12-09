---
ticket: ORCH-6
epic: ORCH-1
base: ticket/orch-6
scope:
  - engine/pr.ts
  - engine/watch.ts
  - engine/finish.ts
  - engine/tools.ts
  - engine/settle.ts
  - engine/brief.ts
  - engine/block.ts
  - engine/index.ts
  - engine/profiles/schema.ts
  - engine/profiles/load.ts
  - engine/store/migrations.ts
  - engine/store/runs.ts
  - roles/shipper.md
  - roles/watcher.md
  - profiles/Profiles.md
  - test/**
seams:
  - "seam 1 — весь плагин через SDK testing host на настоящем временном git-репо (каркас ORCH-5) и ПОДМЕНЁННЫМ `gh`. Подмена — исполняемый файл `gh` во временном каталоге, который test/support/engine-harness.ts кладёт первым в PATH в activate() и убирает в afterEach; код плагина не получает тестовых хуков и всегда зовёт `execFile('gh', …)`. Файл читает ответы из JSON-состояния (`pr view`, `api graphql`), пишет каждый вызов в журнал и на любые неизвестные аргументы падает с кодом 2, поэтому настоящий `gh` в тестах недостижим. Хелпер test/support/fake-gh.ts: `gh.pr(partial)` (state, mergedAt, headRefOid, statusCheckRollup), `gh.threads(list)`, `gh.fail()`, `gh.calls()`. Входы: orch_start_run/spawn_role/report/transition/finish, `harness.runService('orch-pr-watch')`, thread-события idle/failed, `harness.lifecycle.reload`, правки PR-состояния в подмене. Выходы: threads.spawn (настройки, бриф), threads.send (Manager'у и watcher-треду раздельно по threadId), комментарии задачи, callRpc('orchGetRun') (prUrl, mergedAt, state, status, шаги, события), статус задачи, callRpc('attention'), журнал вызовов `gh`."
  - "Проход сервиса детерминирован: `const { controller, done } = harness.runService('orch-pr-watch'); controller.abort(); await done` делает ровно один проход (цикл проверяет signal до прохода, sleep при уже отменённом signal возвращается сразу); хелпер `pass(harness)`. Второй вызов runService — это и «следующая минута», и «перезапуск плагина»: дедуп живёт в БД."
  - "Seam 2 — загрузчик профилей: test/profiles.test.ts (ключ `long_lived`: разбор, значение по умолчанию false, ошибка на не-boolean) и test/shipped-profiles.test.ts (shipper и watcher грузятся, `long_lived` только у watcher, `writes: false`, схемы вердиктов, рёбра с условиями, обязательные правила в тексте ролей — проверка текста, не поведения)."
  - "Не проверяются напрямую: engine/pr.ts, engine/watch.ts, engine/finish.ts, таблица orch_pr_feedback. Всё через публичные выходы seam 1. Исключение — миграция в test/store.test.ts."
acceptance:
  - criterion: "Тест с подменённым gh: новый тред передаётся ровно один раз."
    proof: "test/pr-watch.test.ts › 'a new unresolved thread is sent to the live watcher thread once': run в состоянии watcher, watcher заспавнен Manager'ом (running), gh.threads([{id:'PRRT_1', isResolved:false, path:'src/a.ts', line:3, comments:[{author:'bot', body:'null deref', url}]}]) → pass → ровно один threads.send в тред watcher'а (не Manager'у), в тексте PRRT_1, 'src/a.ts:3', 'null deref', URL PR; новых threads.spawn нет; шаг watcher остаётся running; `pr_feedback_delivered` в журнале. Парные тесты 'two new threads in one pass share one message' и 'nothing is sent while no watcher step runs, and the thread goes out once the watcher starts'."
  - criterion: "Тест: тот же тред повторно не передаётся."
    proof: "test/pr-watch.test.ts › 'a delivered thread is not sent again': второй pass и ещё один runService (перезапуск плагина) при том же ответе gh → threads.send в watcher-тред по-прежнему один. 'a resolved thread is never sent'; 'a failed send is retried and marks nothing' (threads.send падает → ключ не помечен, следующий pass шлёт один раз); 'threads delivered to a watcher that reported fix are not sent to the next watcher'."
  - criterion: "Тест: упавший чек передаётся."
    proof: "test/pr-watch.test.ts › 'a failed check is sent once per head': CheckRun FAILURE и StatusContext FAILURE → одно сообщение watcher'у с именами чеков, conclusion и ссылками; SUCCESS, PENDING, SKIPPED, CANCELLED не передаются; тот же чек на том же head не повторяется; на новом head (headRefOid изменился) передаётся снова."
  - criterion: "Тест: merge записывает время merge и завершает run."
    proof: "test/pr-watch.test.ts › 'a merged PR records the merge time and finishes the run': gh.pr({state:'MERGED', mergedAt:'2026-12-09T12:00:00Z'}) → pass → orchGetRun: status done, state done, mergedAt === Date.parse('2026-12-09T12:00:00Z'), finishedAt задан; задача in_review; комментарий задачи с URL PR; Manager получил сообщение 'merged'; журнал run_finished {status:'done', cause:'merged'}; бегущий шаг watcher закрыт (reported, verdict.status 'closed'), без сообщения «ended without a report»; следующий pass не зовёт gh по этому run'у. 'a merge is completed on the next pass when the task update failed' (updateTask падает → mergedAt записан, run active, следующий pass завершает)."
  - criterion: "Роли shipper и watcher есть в репо плагина, загрузчик принимает их без ошибок."
    proof: "test/shipped-profiles.test.ts › 'shipper and watcher load with their verdict schemas': loadProfiles ok; shipper: writes false, long_lived false, artifact ship.md, status [ok, blocked], поля summary и pr_url; watcher: writes false, long_lived true, artifact watch.md, status [fix, stuck], поля summary и findings (string[], optional); у всех остальных ролей long_lived false; oneshot/implement/bugfix: shipper → watcher только `when: ok`, watcher → worker только `when: fix`, watcher → done сохранён. Существующий 'only the worker writes' (ORCH-5) зелёный."
  - criterion: "Ручной прогон: oneshot-задача доходит до ready PR, и watcher реагирует на комментарий бота."
    proof: "Manager после согласия пользователя, на безвредной задаче (см. «Что проверяет Manager вручную»). Тестом не доказывается."
  - criterion: "Shipper отдаёт URL PR в report; URL хранится в run (спека)."
    proof: "test/shipper.test.ts › 'the PR URL of the report is stored as is': ok с pr_url вида https://github.com/<owner>/<repo>/pull/<n> → orchGetRun.prUrl равен переданной строке (без gh), комментарий задачи содержит URL, Manager видит 'Allowed next: watcher'; журнал gh пуст. параметризованный 'an ok report without a GitHub PR URL is refused in the shipper thread' (нет pr_url, пустая строка, http://, другой хост, URL issue вместо pull, `/pull/abc`, хвост `/files`, завершающий `/`, `?query`, пробелы → isError с текстом про ожидаемый формат, шаг running, `report_invalid`, нет комментария и сообщения Manager'у, prUrl не записан, журнал gh пуст; после исправления report в том же треде проходит). 're-ship overwrites the stored URL' (второй ok с другой строкой → prUrl новый). Бриф shipper'а при заданном prUrl содержит секцию 'Pull request' с URL, при пустом — без неё."
  - criterion: "Shipper `blocked`: run не идёт в watcher."
    proof: "test/shipper.test.ts › 'a blocked shipper cannot move to the watcher': report blocked принят без pr_url; orch_transition watcher → transition_rejected condition_not_met, prUrl null; orch_finish blocked проходит."
  - criterion: "Долгоживущий watcher: idle — норма, падение — нет."
    proof: "test/watch-flow.test.ts › 'an idle watcher thread is not failed' (thread.idle для watcher-треда → шаг running, нет сообщения Manager'у, нет step_failed; для scout/worker idle по-прежнему failed — существующие тесты); 'after a reload an idle watcher thread stays running and a missing one is failed' (reconcile: threads.get → idle → running; 404 → failed + сообщение Manager'у); 'a failed watcher thread frees its feedback' (thread.failed → шаг failed, Manager получил сообщение respawn, `watcher>watcher` count 1; после orch_spawn_role watcher и pass те же замечания уходят новому треду; после лимита blocked)."
  - criterion: "Переходы shipper → watcher → worker/done в механике ORCH-4: guard, доработки, лимиты."
    proof: "test/watch-flow.test.ts › 'a watcher fix report goes to the worker as a rework' (fix с findings → шаг reported, Manager получает 'Allowed next: worker (rework), blocked' без done; orch_transition worker без reason — отказ, с reason — loop 'watcher>worker' count 1, бриф worker'а содержит reason и путь watch.md); 'a fix report without findings is refused' (isError, шаг running, `report_invalid`; stuck без findings принимается); 'the fourth watcher to worker rework blocks the run' (rework_limit {loop:'watcher>worker', count:4}, Needs you +1); 'the next watcher starts after the re-ship and receives only new feedback'; 'watcher to done needs the merge' (orch_finish done из watcher без mergedAt → isError с текстом 'the PR is not merged yet', run не изменился, событие transition_rejected {reason:'merge_required'}; без mergedAt при переходе в done через orch_transition тоже отказ; при записанном mergedAt и сорвавшемся завершении orch_finish done проходит)."
  - criterion: "Watcher `stuck`: run блокируется с карточкой Needs you."
    proof: "test/watch-flow.test.ts › 'a stuck watcher blocks the run': orch_report watcher со статусом stuck и summary-причиной → шаг reported, run status blocked / state blocked, Needs you +1 с причиной в тексте карточки, комментарий задачи 'Run blocked' с summary, Manager получил сообщение 'run blocked', событие run_finished {status:'blocked', cause:'watcher_stuck'}; счётчики доработок не тронуты; после этого pass не зовёт gh по этому run'у; orch_spawn_role/orch_transition по заблокированному run'у отказывают."
  - criterion: "Блокировка и закрытие со стороны Manager'а и сервиса."
    proof: "test/watch-flow.test.ts › 'orch_finish blocked closes the running watcher step' (шаг watcher running → orch_finish blocked проходит, шаг reported/closed, Needs you +1); test/pr-watch.test.ts › 'a PR closed without merge blocks the run' (state CLOSED, mergedAt null → status blocked, Needs you +1, комментарий задачи, Manager получил сообщение, шаг watcher закрыт)."
  - criterion: "Сервис ничего не пишет в PR и обходит чужие состояния."
    proof: "test/pr-watch.test.ts › 'the service only reads and only polls watcher runs': журнал gh содержит только `pr view <url> --json …` и `api graphql` без 'mutation'; run в состояниях worker/shipper/reviewer и run без prUrl — ни одного вызова gh; 'a gh failure does not break the pass' (exit 1 → run не меняется, событие pr_poll_failed один раз на одинаковую ошибку, после восстановления замечание доставлено)."
  - criterion: "Поставляемые цепочки проходят до done через подмену gh."
    proof: "test/chains.test.ts › 'implement runs end to end through the PR service to in_review' и 'oneshot …' (… → shipper (pr_url) → transition watcher → orch_spawn_role watcher → merge в подмене → pass → done, задача in_review, шаги по ролям, настройки спавна по ролям); существующий тест на заглушки переписан."
  - criterion: "Миграция и ключ роли не ломают данные."
    proof: "test/store.test.ts › 'old orch_runs rows stay readable after the PR migration' и 'orch_pr_feedback is created'; test/profile-versions.test.ts: run со снимком профилей без `long_lived` читается (значение false); весь прежний набор (507 тестов) зелёный."
out_of_scope:
  - "Настоящие push, PR и обращения к GitHub: в этом репо запрещены; тесты всегда ходят в подменённый gh. Реальный PR при ручном прогоне делает Manager после согласия пользователя."
  - "Проверка PR через `gh` на report shipper'а (существование, draft, ветка, head): не принята; плагин проверяет только формат URL регуляркой и не обращается к GitHub. Существующий, но чужой или закрытый PR по формату не отличить."
  - "Правка roles/manager.md: не принята; корректность Manager'а обеспечивают отказы инструментов (merge_required, Allowed next без done), а не текст роли."
  - "Комментарии верхнего уровня PR, тела ревью, CHANGES_REQUESTED без треда: сервис передаёт только неразрешённые review threads и упавшие чеки. Новые комментарии в уже переданном треде тоже не передаются: тред = ровно один раз."
  - "Сами ответы в тредах: их пишет LLM-роль watcher через `gh`; плагин ответы не пишет и не проверяет. Запреты роли (`/marks-review`, запрос ревью, re-run чеков, merge, push) закреплены текстом роли и проверкой текста, механически не форсируются."
  - "Обнаружение watcher'а, который ушёл в idle, не разобрав сообщение: тред считается живым, пока не упал или не пропал; таймаутов и повторной доставки по таймеру нет."
  - "Merge PR: делает пользователь; плагин merge только обнаруживает. PR, смерджённый или закрытый, пока run не в состоянии watcher, замечается, когда run вернётся в watcher."
  - "Worktree на удалённом хосте; авторизация `gh` (используется вход пользователя на машине); остановка самого watcher-треда при завершении run'а (тред остаётся idle)."
  - "Метрики time-to-merge и retro (ORCH-10), Manager triage и epic-режим (ORCH-7), вкладки UI (ORCH-8/9), выбор моделей (ORCH-13): здесь только запись mergedAt."
---

# ORCH-6 — Ship and watch PR to merge

Редакция 3 (решения пользователя по планам `ce17c7f` и `cba2319`: guard'ы и закрытие шага приняты, статус `stuck`, проверка формата `pr_url`). Редакция 2 (решения по `ce17c7f`): один долгоживущий watcher-тред на весь PR (Q1), закрытый PR блокирует run (Q2), только review threads и упавшие чеки (Q3), из расширений принято только `when` на рёбрах и статус `blocked` у shipper; проверки PR через `gh` на report'е shipper'а и правки `roles/manager.md` нет.

## Проверено planner'ом

- Ветка `bb/orch-6-planner-…` от `ticket/orch-6` (`ea41414`). Тестов и `node_modules` в worktree нет: шаг 0 — `npm ci`.
- `orch_runs.pr_url` и `merged_at` уже есть и отдаются `orchGetRun` (`prUrl`, `mergedAt`); никто их не пишет. `store.finishRun`, `blockRun`, `bumpRework`, `recordEvent` есть.
- `orch_report` (`engine/tools.ts`): verdict → артефакт → guard (только `writes`) → `finishStep` → комментарий → сообщение Manager'у. Шаг без report при `thread.idle`/`failed` → `settleStep` (`engine/settle.ts`): шаг failed, счётчик `<role>><role>`, сообщение Manager'у «Re-spawn … with orch_spawn_role». `engine/events.ts` (события) и `engine/reconcile.ts` (старт плагина) оба вызывают только `settleStep` → исключение для idle ставится в одном месте, в `settleStep`.
- `orch_finish` сегодня отказывает при бегущем шаге и ведёт `done` через `guarded` (нужен report текущей роли); перевод задачи в `in_review` лежит прямо в нём → выносится в общую функцию для сервиса.
- Профили: `when: {status}` на ребре уже поддержан. Схема frontmatter роли — `strictObject` (`engine/profiles/schema.ts`), поля попадают в `RoleDef` в `load.ts`; снимок профилей run'а перечитывается текущей схемой, поэтому новый ключ должен иметь значение по умолчанию.
- `skills:` во frontmatter роли — навыки самого плагина; `pr-wiki-guard`, `pr-body-style`, `matt-pr-bot-loop` доступны claude-code-треду как глобальные: роль называет их в тексте, frontmatter остаётся `skills: []`.
- Фоновый сервис с циклом уже есть в `server.ts` (`notify-watch`); `harness.runService` запускает `start` один раз.
- `roles/manager.md` уже говорит: spawn роли текущего состояния, затем «stop and wait»; rework — по `Allowed next`; завершение — `orch_finish`. Spawn watcher и ожидание из этого следуют без правки; опасен только `orch_finish(done)` до merge → закрывается guard'ом (D10).
- Ограничения кода: без комментариев; `test/no-graph-studio.test.ts` запрещает в `.ts` слова `graph studio` и `handoff`.

## Решения

- **D1 Один watcher-тред на PR.** Manager по обычной механике ORCH-4 после shipper `ok` делает `orch_transition` watcher и `orch_spawn_role` watcher (никакой особой логики, `manager.md` не меняется). Тред живёт, пока не отчитается `fix` или run не завершится. Сервис передаёт замечания в этот тред через `threads.send` (D5). Watcher сам НЕ опрашивает PR: он разбирает то, что пришло, и ждёт следующего сообщения.
- **D2 Ключ роли `long_lived`.** Во frontmatter: `long_lived: true|false`, по умолчанию `false`. `schema.ts`: `long_lived: z.boolean().default(false)`; `RoleDef.longLived`; `load.ts` копирует в определение. Профили не требуют других изменений. Смысл: тред роли простаивает между сообщениями; его idle не означает «закончил без report'а». `watcher.md`: `long_lived: true`, остальные роли — по умолчанию.
- **D3 Исключение idle — в `settleStep`.** В начале `settleStep`: если `cause === 'idle'` и роль шага `longLived` — вернуться, ничего не меняя (до `failStep`). Это покрывает и `thread.idle` (`events.ts`), и сверку при старте (`reconcile.ts`, где `idle` сводится к `cause: 'idle'`); сами `events.ts` и `reconcile.ts` не меняются. `thread.failed`, ошибка, пропавший тред (`missing`) по-прежнему роняют шаг и идут обычным путём ORCH-4. Роль шага определяется по снимку профилей run'а (`profilesOfRun`).
- **D4 Падение watcher'а не теряет замечания.** Таблица `orch_pr_feedback(run_id, key, kind, step_id, delivered_at, PK(run_id, key))`. В `settleStep` после `failStep` — `store.releaseFeedback(step.id)`: ключи, переданные упавшему треду, снова считаются новыми и уйдут новому watcher'у (его запускает Manager по существующему сообщению «Re-spawn watcher»). Если замечание уже обработано (тред resolved в GitHub) оно не вернётся — gh отдаёт только неразрешённые.
- **D5 Как сервис передаёт пачки в живой тред.** Сервис `orch-pr-watch` (`bb.background.service`, цикл `while (!signal.aborted) { pass; sleep(60_000, signal) }`). Проход: run'ы `status active`, `state 'watcher'`, `pr_url` задан; для каждого под `context.reserve('run:<id>')` (занято — пропуск): 1) `gh pr view <url> --json state,mergedAt,headRefOid,statusCheckRollup`; 2) `gh api graphql` с `reviewThreads(first:100, after:$cursor){pageInfo{hasNextPage endCursor} nodes{id isResolved isOutdated path line comments(first:20){nodes{author{login} body url}}}}` (по курсору, не больше 5 страниц; `-F owner=… -F repo=… -F number=…`). Merge/CLOSED → D7/D8. Иначе из ответа выбираются новые замечания (D6); если их нет — конец прохода. Есть новые, но нет бегущего шага watcher (его ещё не спавнили, он отчитался `fix` или упал) — ничего не отправляется и не помечается: замечания уйдут, когда watcher появится. Есть бегущий шаг watcher: одно `threads.send({ threadId: step.thread_id, mode: 'auto', input })` со всеми новыми замечаниями (текст: `[orchestrator] <KEY> · PR feedback`, URL и head, список тредов `id · path:line · author · url` + тело комментариев (до 2000 символов), список чеков `name · conclusion · url · head`, просьба разобрать каждое и ждать следующего сообщения). После успешной отправки — `markDelivered(run, keys, step.id)` и событие `pr_feedback_delivered`. Ошибка отправки — ключи не помечаются, событие `pr_deliver_failed` (не чаще раза на одинаковый текст подряд), повтор на следующем проходе. Ошибка gh — событие `pr_poll_failed` (так же дедуп), run не трогаем.
- **D6 Что считается замечанием и дедуп.** Тред: `isResolved === false`, ключ `thread:<node id>`. Чек: CheckRun с `conclusion` в {FAILURE, TIMED_OUT, STARTUP_FAILURE} или StatusContext с `state` в {FAILURE, ERROR}, ключ `check:<name|context>@<headRefOid>` (на новом head тот же чек — новое замечание; CANCELLED, SKIPPED, NEUTRAL, PENDING — не замечания). Новые = не в `deliveredKeys(run)`.
- **D7 Merge и завершение.** `state === 'MERGED'` или `mergedAt` задан: `store.setMergedAt(run, Date.parse(mergedAt))` сразу; затем `completeRun(context, run, 'merged')` (`engine/finish.ts`): закрыть бегущие шаги `longLived`-ролей (`finishStep` с verdict `{status:'closed', summary:'run finished: merged'}` и путём артефакта роли — это не report роли и не failed), `updateTask in_review (authorName 'Orchestrator')`, `finishRun(done)`, комментарий задачи «PR merged: <url>», событие `run_finished {status:'done', cause:'merged', mergedAt}`, сообщение Manager'у. Сбой `updateTask` → run остаётся active с записанным mergedAt, следующий проход повторяет. Сам watcher-тред остаётся idle (остановить его нечем; out_of_scope).
- **D8 Закрытый без merge PR** (`state CLOSED`, `mergedAt` пуст) → `blockRun(..., 'pr_closed')`: комментарий «Run blocked», карточка Needs you, сообщение Manager'у (решение пользователя Q2).
- **D9 Блокировка закрывает шаг watcher'а.** `blockRun` (`engine/block.ts`) и `orch_finish(blocked)` закрывают бегущие шаги `longLived`-ролей тем же `closeResidentSteps` (общая функция в `finish.ts`), иначе блок/завершение зависли бы на правиле «a step is still running». `orch_finish` проверяет «бегущий шаг» только для не-`longLived` ролей; `orch_transition` не меняется (переход из watcher разрешён лишь после report'а `fix`, шаг к этому моменту уже reported).
- **D10 Guard'ы вместо правки manager.md.** (а) `orch_finish(done)` из состояния `watcher`: если `merged_at` пуст — отказ `the PR is not merged yet; the plugin finishes the run when it merges` и событие `transition_rejected {reason:'merge_required'}`; если `merged_at` записан (сбой завершения) — прямо `completeRun` без `guarded`. (б) Строка `Allowed next` в сообщении Manager'у после report'а watcher'а не предлагает `done`: `worker (rework), blocked` (исключение в сборке сообщения в `tools.ts`; `transitions.ts` не меняется). (в) `orch_transition(done)` из watcher уже отказывает «ends the run; use orch_finish». Управляющего текста для Manager'а добавлять не нужно: spawn watcher — обычный шаг цепочки.
- **D11 Verdict watcher'а.** `status: [fix, stuck]`, поля `summary` (required), `findings` (string[], optional в схеме). `fix` — нужны правки кода: плагин требует непустой `findings` (каждая строка «<thread id или чек>: что исправить»), иначе отказ в том же треде (`fail`, событие `report_invalid`, шаг running). `stuck` — дальше без человека не продвинуться: `summary` содержит причину. Статуса `ok` нет осознанно: он закрыл бы шаг, и сервис перестал бы слать сообщения; ответы и отклонения watcher делает сам и report'а за них не шлёт, после разбора пачки просто ждёт (idle, D3).
- **D11a `stuck` блокирует run через `blockRun`.** После принятого report'а `stuck` (`finishStep`, комментарий задачи с summary) плагин сам вызывает `blockRun(context, run, summary, 'watcher_stuck')` (в `block.ts` к причинам добавляется `watcher_stuck`): статус `blocked`, комментарий «Run blocked», карточка Needs you, закрытие остальных бегущих шагов `longLived`-ролей (D9), событие `run_finished {status:'blocked', cause:'watcher_stuck'}`; Manager получает одно сообщение `[orchestrator] <KEY> · run blocked: <summary>` вместо обычного «Allowed next». Ребро `watcher → blocked` в `Profiles.md` уже есть (plain `blocked`; `when` на нём нельзя: цель в списке состояния встречается один раз, а Manager сохраняет право `orch_finish(blocked)` из watcher), условие по статусу обеспечивает код. Счётчики доработок не трогаются.
- **D12 Shipper.** Verdict: `status: [ok, blocked]`, поля `summary` (required), `pr_url` (string, optional в схеме). При `ok` плагин проверяет `pr_url` регуляркой `^https://github\.com/[^/\s]+/[^/\s]+/pull/\d+$` (без `gh` и без обращения к сети): отсутствует, пусто или не подходит — отказ в том же треде без счётчика (`fail` с текстом про ожидаемый формат, событие `report_invalid`, шаг running, как битая схема). Подошедшая строка пишется в `orch_runs.pr_url` как есть (`store.setPrUrl` после `finishStep`; повторный ship перезаписывает). Существование PR, draft, ветка и head не проверяются (не приняты). Строка с URL добавляется в комментарий задачи. Бриф при заданном `prUrl` получает секцию `## Pull request`.
- **D13 Профили.** `Profiles.md` у oneshot, implement и bugfix: `shipper: [{ to: watcher, when: { status: ok } }, blocked]`, `watcher: [done, { to: worker, when: { status: fix } }, blocked]`. `writes: false` у обоих ролей (тест ORCH-5 «only the worker writes» зелёный).
- **D14 Цикл после push и лимит.** `fix` → Manager `orch_transition` worker с reason (`watcher>worker`, лимит `max_rework` 3) → worker → (reviewer) → shipper (push и обновление PR) → `orch_transition` watcher → `orch_spawn_role` watcher: НОВЫЙ тред (контекст прежнего watcher'а не тянем; бриф содержит прошлые шаги и `watch.md` с id тредов, которые ждут ответа «исправлено в <sha>»). Ключи, уже переданные прежнему watcher'у, не переотправляются; новые замечания, пришедшие пока шла доработка, уходят новому watcher'у после его старта. Четвёртый `watcher>worker` блокирует run (карточка Needs you).
- **D15 Права ролей.** Shipper: пушит ветку, создаёт/обновляет PR, тело — `pr-wiki-guard` → `pr-body-style` → ship-навык репо (из корневого `AGENTS.md`); отчёты ролей `docs/orch/<KEY>/*.md` остаются неотслеживаемыми и в PR не попадают (shipper их не стейджит; поведение плагина не меняется). Watcher: `writes: false`; в PR пишет только ответы и resolve тредов через `gh api graphql` (`addPullRequestReviewThreadReply`, `resolveReviewThread`); запрещены `git push`, правки файлов, `gh pr merge`, `/marks-review` и любой комментарий, форсирующий ревью, запрос ревьюеров, re-run чеков. Правки кода — только `fix` → Manager → worker.
- **D16 Задача трекера** остаётся в `backlog` весь run и уходит в `in_review` при завершении (merge или `orch_finish`): как в спеке, менять не нужно.

## Матрица сценариев (seam 1; S* — ручные)

| # | Сценарий | Файл |
|---|---|---|
| 1 | shipper ok → prUrl, комментарий, `Allowed next: watcher`; ok без валидного GitHub PR URL — отказ в том же треде; re-ship перезаписывает | shipper |
| 2 | shipper blocked: в watcher нельзя, orch_finish blocked можно | shipper |
| 3 | замечание уходит в живой watcher-тред ровно раз; пачка из двух; нет шага — ждёт | pr-watch |
| 4 | повтор, перезапуск, resolved, сбой отправки, уже переданное прежнему watcher'у | pr-watch |
| 5 | чеки: что считается, один раз на head, новый head — снова | pr-watch |
| 6 | merge → mergedAt, done, in_review, закрытие шага; повтор при сбое трекера | pr-watch |
| 7 | CLOSED → blocked + Needs you | pr-watch |
| 8 | только чтение, только watcher-run'ы, сбой gh | pr-watch |
| 9 | idle watcher'а не падение; reload: idle жив, 404 падает; failed освобождает замечания | watch-flow |
| 10 | fix → worker (rework), без findings отказ, 4-й круг блокирует, новый watcher после re-ship | watch-flow |
| 11 | orch_finish done без merge отказ, с mergedAt — проходит; Allowed next без done | watch-flow |
| 12 | orch_finish blocked закрывает бегущий шаг watcher'а; watcher `stuck` → blocked + Needs you | watch-flow |
| 13 | shipper/watcher не под guard scope (грязное дерево не мешает) | scope-guard |
| 14 | цепочки oneshot/implement до done через подмену gh | chains |
| 15 | `long_lived` в загрузчике; профили и тексты ролей | profiles, shipped-profiles |
| 16 | миграция, снимок профилей без `long_lived` | store, profile-versions |
| S1 | реальный PR, реальный `gh`, реальные роли | вручную |

## Что проверяет Manager вручную (в testing host нельзя)

Только после согласия пользователя; задача безвредная, chain `oneshot`:
1. Shipper на реальном репо: wiki guard (если есть `scripts/check-module-agents.mjs`), тело PR по `pr-body-style`, push ветки, ready PR; `orchGetRun.prUrl` совпал с `gh pr view`. Формат URL плагин проверяет, но не то, что PR настоящий и из этой ветки — смотрим глазами.
2. Реальные формы ответов `gh` (`pr view --json statusCheckRollup,headRefOid,mergedAt`, GraphQL `reviewThreads`) разобраны; подмена повторяет документированную форму, расхождение найдёт только живой прогон.
3. Watcher-тред живёт между сообщениями: после первого разбора уходит в idle и не помечается упавшим; `bb plugin reload orchestrator` его не роняет.
4. Inline-комментарий в diff (пользователь или бот): в течение минуты сообщение приходит в тот же watcher-тред; watcher отвечает и резолвит, либо `fix` → Manager → worker → shipper (тот же PR) → новый watcher; повторный комментарий в том же треде не передаётся (ограничение D6).
5. Падающий чек (если у репо есть CI) приходит watcher'у.
6. Merge делает пользователь: run `done`, `mergedAt` заполнен, задача `in_review`, шаг watcher закрыт.
7. Запреты watcher'а: в PR нет `/marks-review`, запросов ревьюеров, чужих коммитов.

## Шаги для worker'а (TDD)

Команды: `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`, `bb plugin build .`. Один файл: `~/.codex/shared/bin/heavy npm test -- test/pr-watch.test.ts`. Без комментариев в коде. Коммиты маленькие, только в ветку worktree; ни push, ни PR, ни настоящего `gh`.

### Шаг 0 — окружение
`npm ci`. База: `heavy npm test` (45 файлов, 507 тестов) и `heavy npm run typecheck` зелёные до правок. Новых зависимостей нет.

### Шаг 1 — каркас (рефакторинг, зелёный до и после)
`test/support/fake-gh.ts` (исполняемый `gh`: `pr view` → `pr.json`, `api graphql` → `threads.json`, режим отказа, журнал вызовов, неизвестное → exit 2) и установка/снятие PATH в `activate()`/`afterEach`; константа `PR_URL`; `gh.pr()` по умолчанию OPEN, `headRefOid` `@HEAD`; хелпер `pass(harness)`. 507 тестов зелёные.

### Шаг 2 — RED/GREEN, хранилище
`test/store.test.ts`: старые строки читаются, таблица `orch_pr_feedback` есть. GREEN: миграция в конец `ENGINE_MIGRATIONS`; `store/runs.ts`: `setPrUrl`, `setMergedAt`, `listWatchingRuns`, `deliveredKeys`, `markDelivered`, `releaseFeedback`.

### Шаг 3 — RED/GREEN, ключ `long_lived`
`test/profiles.test.ts` (фикстура с `long_lived: true`, по умолчанию false, не-boolean — ошибка) и `test/profile-versions.test.ts` (старый снимок без ключа читается). GREEN: `schema.ts`, `load.ts`; строка в разделе ролей `Profiles.md`.

### Шаг 4 — RED/GREEN, shipper
`test/shipper.test.ts` (сценарии 1–2, 13 для shipper). `roles/shipper.md`: схема D12, текст ship-флоу (D15; источники правил: `AGENTS.md` репо, `pr-wiki-guard` → `pr-body-style` → ship-навык репо; «если в брифе есть Pull request — обновить тот же PR»; `blocked`, когда не пускает wiki guard/push). `Profiles.md`: `shipper → watcher when ok`. `tools.ts`: проверка формата `pr_url` регуляркой при `ok` (D12), `setPrUrl`, URL в комментарии. `brief.ts`: секция `## Pull request`. harness: `reportRole` для shipper по умолчанию `{status:'ok', summary, pr_url: PR_URL}`.

### Шаг 5 — рефакторинг без новой логики (зелёный до и после)
`engine/finish.ts`: `completeRun(context, run, cause)` — `updateTask in_review` + `finishRun` + событие, ошибка возвращается значением; `orch_finish(done)` его зовёт. 507+ тестов зелёные без правок.

### Шаг 6 — RED/GREEN, опрос и доставка
`test/pr-watch.test.ts` сценарии 3, 4, 5, 8. `roles/watcher.md`: `long_lived: true`, схема D11 (`fix`/`stuck`), правила (триаж fix/answer/decline с причиной; бот-замечания проверять по коду; чек, падающий и на base, — decline с доказательством; ответ и resolve каждого треда через GraphQL; ответы по исправленным в прошлом круге после push с sha; запреты D15; «разобрав сообщение, жди следующего, сам PR не опрашивай»; когда нужны правки — один `orch_report` fix со всеми findings; когда без человека не продвинуться — `stuck` с причиной в summary; секции раундов в `watch.md`). `Profiles.md`: `watcher → worker when fix`. `engine/pr.ts`: `ghJson`, `readPr`, `readThreads`, `failedChecks`, выбор новых по D6. `engine/watch.ts`: `pollPullRequests`; регистрация сервиса `orch-pr-watch` в `engine/index.ts`.

### Шаг 7 — RED/GREEN, merge и закрытие
Сценарии 6, 7. `watch.ts`: ветки MERGED/CLOSED; `finish.ts`: `closeResidentSteps`; `completeRun` с причиной `merged`; `block.ts`: причины `pr_closed`, `watcher_stuck` и закрытие шагов (D9).

### Шаг 8 — RED/GREEN, жизненный цикл watcher'а
Сценарии 9–12. `tools.ts`: report watcher'а `stuck` → `blockRun(..., 'watcher_stuck')` и одно сообщение Manager'у; `fix` без `findings` — отказ в том же треде. `settle.ts`: выход на idle для `longLived`, `releaseFeedback` после `failStep`. `tools.ts`: `orch_finish` — `merge_required` и прямой `completeRun` при `merged_at`, правило «бегущий шаг» только для не-`longLived`, `closeResidentSteps` при `blocked`; `Allowed next` без `done` для watcher.

### Шаг 9 — цепочки
Сценарий 14: переписать «implement runs end to end through the stubs» в `test/chains.test.ts` под подмену gh (Manager spawn'ит watcher, merge приходит из сервиса) и добавить oneshot; сценарий 13 — shipper/watcher в тест «reviewer and planner reports are not guarded»; `driveTo` проводит через shipper с `pr_url`.

### Шаг 10 — документы и тексты ролей
`test/shipped-profiles.test.ts`: сценарий 15 (проверка текста: у watcher — `fix`, `answer`, `decline`, запрет `/marks-review`, `git push`, `gh pr merge`; у shipper — `pr-wiki-guard`, `pr-body-style`). `Profiles.md`: разделы про shipper, watcher (долгоживущий тред, кто и как шлёт замечания, merge, лимиты) и PR-сервис вместо строки о заглушках.

### Шаг 11 — проверка целиком
`heavy npm test`, `heavy npm run typecheck`, `bb plugin build .` — 0. `git log` только локальные, push не делался; журнал подмены без `mutation`, `pr merge`, `pr review`. В `work.md`: проверенное и непроверенное (список «Что проверяет Manager вручную»).

## Сверка плана на самопротиворечия

- D1 + D3 + D11: watcher не отчитывается `ok` (статусы `fix` и `stuck`), иначе шаг закрылся бы и сообщения перестали бы приходить; idle между сообщениями допустим только из-за `long_lived` (D2/D3), `failed`/`missing` остаются падением.
- D3: исключение стоит в `settleStep`, оба пути входа (события и сверка при старте) его проходят — отдельные правки `events.ts`/`reconcile.ts` не нужны; шаг 8 проверяет оба пути тестами.
- D5 и D14: пока нет бегущего шага watcher, сервис не шлёт и не помечает; ключи, уже отданные прежнему (reported `fix`) watcher'у, остаются отданными, новому уходят только новые.
- D4 и D7/D9: упавший шаг освобождает ключи; закрытый при merge/blocked — нет (run завершён). Закрытый шаг получает status `reported` с verdict `closed` — это запись в JSON шага, схему watcher'а не нарушает (схема проверяется только на входе `orch_report`).
- D10: без правки `manager.md` Manager мог бы вызвать `orch_finish(done)` из watcher — это закрыто отказом с понятным текстом; `Profiles.md` сохраняет `watcher → done` (иначе упадёт тест «done reachable from the initial state»). Spawn watcher Manager'ом — штатный шаг цепочки, запрета не нужно.
- D12: формат URL проверяется, поэтому кривая строка не доходит до опроса; правильный по формату, но чужой или несуществующий PR даст `pr_poll_failed` раз в минуту (run ждёт) — принятое ограничение, в out_of_scope и в ручной проверке.
- D11a: `stuck` блокирует run кодом, а не переходом: `watcher → blocked` остаётся plain-ребром (оно уже есть), поэтому `Profiles.md` для `stuck` не меняется; `blockRun` закрывает бегущие шаги `longLived`-ролей, шаг самого `stuck`-report'а уже reported.
- Scope плана: `engine/profiles/*` добавлены (D2), `engine/spawn.ts` убран (сервис больше не спавнит), `roles/manager.md` убран, `events.ts` и `reconcile.ts` не затронуты; `package.json` не нужен.
- `test/no-graph-studio.test.ts`: новые `.ts` без слов `graph studio` и `handoff`.
- Существующие тесты, которые правятся: `chains.test.ts` (end-to-end через заглушки) и harness (`reportRole`, `driveTo`); остальные обязаны остаться зелёными без правок.

## Отклонения от тикета и спеки

Всё ниже принято пользователем: долгоживущий watcher (буква спеки); ключ `long_lived` во frontmatter и загрузчике; `pr_closed` блокирует run; `when` на рёбрах shipper → watcher и watcher → worker и статус `blocked` у shipper; guard'ы движка (`merge_required` на `orch_finish(done)`, `Allowed next` без `done` для watcher) и закрытие бегущего шага watcher'а при merge/blocked; статус `stuck` у watcher'а (авто-`blockRun`); проверка формата `pr_url` регуляркой. Не приняты и не заложены: проверка PR через `gh` на report'е shipper'а, правка `roles/manager.md`.

## Открытые вопросы

Нет.
