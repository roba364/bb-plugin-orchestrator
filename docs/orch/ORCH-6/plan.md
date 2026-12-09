---
ticket: ORCH-6
epic: ORCH-1
base: ticket/orch-6
scope:
  - engine/pr.ts
  - engine/watch.ts
  - engine/spawn.ts
  - engine/finish.ts
  - engine/tools.ts
  - engine/settle.ts
  - engine/brief.ts
  - engine/block.ts
  - engine/index.ts
  - engine/store/migrations.ts
  - engine/store/runs.ts
  - roles/shipper.md
  - roles/watcher.md
  - roles/manager.md
  - profiles/Profiles.md
  - test/**
seams:
  - "seam 1 — весь плагин через SDK testing host на настоящем временном git-репо (каркас ORCH-5) и ПОДМЕНЁННЫМ `gh`. Подмена — исполняемый файл `gh` во временном каталоге, который test/support/engine-harness.ts кладёт первым в PATH в activate() и убирает в afterEach; код плагина не получает тестовых хуков и всегда зовёт `execFile('gh', …)`. Файл читает ответы из JSON-состояния (`pr view`, `api graphql`), пишет каждый вызов в журнал и на любые неизвестные аргументы падает с кодом 2, поэтому настоящий `gh` в тестах недостижим. Хелпер test/support/fake-gh.ts: `gh.pr(partial)` (state, isDraft, mergedAt, headRefName, headRefOid с значением '@HEAD' = текущий HEAD envDir, statusCheckRollup), `gh.threads(list)`, `gh.fail(kind)`, `gh.calls()`. Входы: orch_start_run/spawn_role/report/transition/finish, `harness.runService('orch-pr-watch')`, thread-события idle/failed, правки PR-состояния в подмене. Выходы: threads.spawn (настройки, бриф), threads.send Manager'у, комментарии задачи, callRpc('orchGetRun') (prUrl, mergedAt, state, status, шаги, события), статус задачи, callRpc('attention'), журнал вызовов `gh`."
  - "Проход сервиса детерминирован: `const { controller, done } = harness.runService('orch-pr-watch'); controller.abort(); await done` делает ровно один проход (цикл проверяет signal до прохода, sleep при уже отменённом signal возвращается сразу); хелпер `pass(harness)`. Второй вызов runService — это и «следующая минута», и «перезапуск плагина»: дедуп живёт в БД."
  - "Seam 2 — загрузчик профилей: test/shipped-profiles.test.ts — поставляемые shipper и watcher грузятся без ошибок, writes: false, схемы вердиктов, рёбра Profiles.md с условиями, обязательные правила в тексте ролей (проверка текста, не поведения: поведение LLM тестом не доказать)."
  - "Не проверяются напрямую: engine/pr.ts (разбор URL, разбор ответов gh, выбор новых элементов), engine/watch.ts, engine/spawn.ts, engine/finish.ts, таблица orch_pr_feedback. Всё через публичные выходы seam 1. Исключение — миграция в test/store.test.ts (старые строки читаются, таблица создаётся)."
acceptance:
  - criterion: "Тест с подменённым gh: новый тред передаётся ровно один раз."
    proof: "test/pr-watch.test.ts › 'a new unresolved thread starts one watcher with the thread in its brief': run в состоянии watcher с prUrl, gh.threads([{id:'PRRT_1', isResolved:false, path:'src/a.ts', line:3, comments:[{author:'bot', body:'null deref', url}]}]) → pass → ровно один threads.spawn с pluginMetadata.role 'watcher', в брифе PRRT_1, 'src/a.ts:3', 'null deref' и URL PR; шаг watcher running (orchGetRun), `pr_feedback_delivered` в журнале; сообщений Manager'у нет. Парный тест 'two new threads in one pass share one watcher'."
  - criterion: "Тест: тот же тред повторно не передаётся."
    proof: "test/pr-watch.test.ts › 'a delivered thread is not sent again': после первого прохода watcher отчитался ok (шаг reported), новый pass и ещё один runService (перезапуск) при том же ответе gh → threads.spawn по-прежнему один. 'a resolved thread is never sent'; 'a thread that arrives while a watcher step runs waits and is sent once after the step ends'."
  - criterion: "Тест: упавший чек передаётся."
    proof: "test/pr-watch.test.ts › 'a failed check is sent once per head': CheckRun FAILURE и StatusContext FAILURE → один watcher, в брифе имена чеков, conclusion и ссылки; SUCCESS, PENDING, SKIPPED, CANCELLED не передаются; тот же чек на том же head не повторяется; тот же чек на новом head (headRefOid изменился) передаётся снова."
  - criterion: "Тест: merge записывает время merge и завершает run."
    proof: "test/pr-watch.test.ts › 'a merged PR records the merge time and finishes the run': gh.pr({state:'MERGED', mergedAt:'2026-12-09T12:00:00Z'}) → pass → orchGetRun: status done, state done, mergedAt === Date.parse('2026-12-09T12:00:00Z'), finishedAt задан; задача in_review; комментарий задачи с URL PR; Manager получил сообщение 'merged'; журнал run_finished {status:'done', cause:'merged'}; watcher не спавнится; бегущий шаг watcher закрыт failed без Manager-сообщения; следующий pass не зовёт gh по этому run'у. 'a merge is completed on the next pass when the task update failed' (stub tracker updateTask падает → mergedAt записан, run active, следующий pass завершает)."
  - criterion: "Роли shipper и watcher есть в репо плагина, загрузчик принимает их без ошибок."
    proof: "test/shipped-profiles.test.ts › 'shipper and watcher load with their verdict schemas': loadProfiles ok; shipper: writes false, artifact ship.md, status [ok, blocked], поля summary и pr_url; watcher: writes false, artifact watch.md, status [ok, fix], поля summary и findings (string[], optional); цепочки oneshot/implement/bugfix: shipper → watcher только `when: ok`, watcher → worker только `when: fix`, watcher → done сохранён. Существующий 'only the worker writes' (ORCH-5) остаётся зелёным."
  - criterion: "Ручной прогон: oneshot-задача доходит до ready PR, и watcher реагирует на комментарий бота."
    proof: "Manager после согласия пользователя, на безвредной задаче (см. «Что проверяет Manager вручную»). Тестом не доказывается."
  - criterion: "Shipper: report принимается только при настоящем ready PR этой ветки, URL хранится в run (спека: shipper отдаёт URL PR)."
    proof: "test/shipper.test.ts › 'a ready PR of the run branch is accepted and its URL stored' (orchGetRun.prUrl, комментарий задачи содержит URL, Manager видит 'Allowed next: watcher'); параметризованный 'a report without a real ready PR is refused in the shipper thread': нет pr_url, не GitHub-URL, draft, CLOSED, MERGED, чужая headRefName, headRefOid ≠ HEAD worktree, gh падает → isError с причиной, шаг running, нет комментария и сообщения Manager'у, ship_rejected {kind:'pr'}, 'rework 1 of 3'; после исправления report проходит; 4-й отказ → run blocked, Needs you +1, rework_limit {loop:'shipper:pr'}."
  - criterion: "Повторный ship после доработки watcher'а обновляет тот же PR."
    proof: "test/shipper.test.ts › 're-ship keeps the PR': prUrl уже записан; shipper называет другой URL → отказ 'run already has PR …'; тот же URL и headRefOid = новый HEAD → принят, prUrl не изменился. Бриф повторного shipper'а содержит секцию 'Pull request' с URL; бриф первого — без неё."
  - criterion: "Shipper `blocked`: run не идёт в watcher."
    proof: "test/shipper.test.ts › 'a blocked shipper cannot move to the watcher': report blocked принят без pr_url; orch_transition watcher → условие not met (transition_rejected condition_not_met), prUrl null; orch_finish blocked проходит."
  - criterion: "Переходы shipper → watcher → worker/done в механике ORCH-4: guard, доработки, лимиты."
    proof: "test/watch-flow.test.ts › 'a watcher fix report goes to the worker as a rework' (fix с findings → Manager получает 'Allowed next: … worker (rework)', orch_transition worker без reason отказ, с reason — loop 'watcher>worker' count 1, бриф worker'а содержит reason и путь watch.md); 'the fourth watcher to worker rework blocks the run' (rework_limit {loop:'watcher>worker', count:4}, Needs you +1); 'a watcher ok report leaves the run in the watcher state quietly' (нет сообщения Manager'у, orch_transition worker → condition_not_met, orch_finish done → отказ «wait for merge»); 'a fix report without findings is refused'; 'only the plugin starts a watcher' (orch_spawn_role watcher от Manager'а → transition_rejected reason service_only); 'done from the watcher needs the merge' (после записанного mergedAt и сорвавшегося завершения orch_finish done проходит)."
  - criterion: "Упавший watcher не теряет замечания."
    proof: "test/watch-flow.test.ts › 'a watcher that ends without a report gets its feedback again': thread.idle без report → шаг failed, Manager получил сообщение 'starts again on the next poll', pass → новый watcher с теми же замечаниями (дубль не создаётся при штатном report ok), счётчик 'watcher>watcher'; после лимита — blocked."
  - criterion: "Сервис ничего не пишет в PR и обходит чужие состояния."
    proof: "test/pr-watch.test.ts › 'the service only reads and only polls watcher runs': журнал gh содержит только `pr view <url> --json …` и `api graphql` без 'mutation'; run в состояниях worker/shipper/reviewer и run без prUrl — ни одного вызова gh; 'a gh failure does not break the pass' (exit 1 → run не меняется, событие pr_poll_failed один раз на одинаковую ошибку, после восстановления замечание доставлено)."
  - criterion: "Поставляемые цепочки проходят до done через подмену gh."
    proof: "test/chains.test.ts › 'implement runs end to end through the PR service to in_review' и 'oneshot …' (scout → … → shipper (pr_url) → transition watcher → merge в подмене → pass → done, задача in_review, шесть/пять шагов, настройки спавна по ролям); существующий тест на заглушки переписан."
  - criterion: "Миграция не ломает данные."
    proof: "test/store.test.ts › 'old orch_runs rows stay readable after the PR migration' и 'orch_pr_feedback is created'; весь прежний набор (507 тестов) зелёный."
out_of_scope:
  - "Настоящие push, PR и обращения к GitHub: в этом репо запрещены; тесты всегда ходят в подменённый gh. Реальный PR при ручном прогоне делает Manager после согласия пользователя."
  - "Комментарии верхнего уровня PR и тела ревью (`gh pr view --json comments,reviews`), CHANGES_REQUESTED без треда: сервис передаёт только неразрешённые review threads и упавшие чеки (ticket). Новые комментарии в уже переданном треде тоже не передаются: тред = ровно один раз."
  - "Выбор сложности ответа и сами ответы в тредах: их делает LLM-роль watcher через `gh`; плагин ответы не пишет и не проверяет. Запреты роли (`/marks-review`, запрос ревью, re-run чеков, merge, push) закреплены текстом роли и проверкой текста, механически не форсируются."
  - "Merge PR: делает пользователь; плагин merge только обнаруживает."
  - "PR, смерджённый или закрытый, пока run не в состоянии watcher: замечается, когда run вернётся в watcher; shipper при этом откажет в report (PR не OPEN)."
  - "Worktree на удалённом хосте; GitHub Enterprise с нестандартным хостом URL (разбираются только https://github.com/<owner>/<repo>/pull/<n>); авторизация `gh` (используется вход пользователя на машине)."
  - "Метрики time-to-merge и retro (ORCH-10), Manager triage и epic-режим (ORCH-7), вкладки UI (ORCH-8/9), выбор моделей (ORCH-13): здесь только запись mergedAt и правка шагов в roles/manager.md."
  - "Изменение схемы frontmatter ролей и загрузчика профилей: новых ключей нет."
---

# ORCH-6 — Ship and watch PR to merge

## Проверено planner'ом

- Ветка `bb/orch-6-planner-…` от `ticket/orch-6` (`ea41414`). Тестов и `node_modules` в worktree нет: шаг 0 — `npm ci`.
- `orch_runs.pr_url` и `merged_at` уже есть (миграция ORCH-3) и отдаются `orchGetRun` (`prUrl`, `mergedAt`); никто их не пишет. `store.finishRun`, `blockRun`, `bumpRework`, `recordEvent` уже есть.
- Шаги: `orch_report` (`engine/tools.ts`) проверяет verdict → артефакт → guard (только `writes`) → `finishStep` → комментарий → сообщение Manager'у. Отказ в том же треде делает `refuse()` (счётчик `<role>:<kind>`, блокировка после `max_rework`) — ORCH-5.
- Шаг без report при `thread.idle`/`failed` → `settleStep` (`engine/settle.ts`) → шаг failed, счётчик `<role>><role>`, сообщение Manager'у «respawn with orch_spawn_role». `reconcileRunningSteps` делает то же при старте плагина.
- `orch_spawn_role` (`tools.ts` 226–298) собирает бриф и спавнит тред внутри ветки; логика спавна нужна и сервису → выносится (шаг 4).
- `orch_finish(done)` сегодня идёт через `guarded` (нужен report текущей роли) и переводит задачу в `in_review` (`tools.ts` 510–525) → выносится в общую функцию для сервиса.
- Профили: `when: {status}` на ребре уже поддержан (ORCH-4: `worker → planner`). `watcher: [done, worker, blocked]` и `shipper: [watcher, blocked]` в `Profiles.md` без условий; роли `shipper.md`/`watcher.md` — заглушки со статусом `ok`.
- `skills:` во frontmatter роли = навыки самого плагина (манифест), а не пользовательские: `pr-wiki-guard`, `pr-body-style`, `matt-pr-bot-loop` доступны claude-code-треду как глобальные навыки; роль называет их в тексте, frontmatter остаётся `skills: []`.
- Фоновый сервис с циклом уже есть в `server.ts` (`notify-watch`): `start(signal)` + `sleep(ms, signal)`; `runService` в testing host запускает `start` один раз.
- Трекер сам находит PR задачи через треды/окружения (`listTaskPullRequests`): отдельной «привязки задачи к PR» в плагине делать не нужно.
- Ограничения кода: без комментариев; `test/no-graph-studio.test.ts` запрещает в `.ts` слова `graph studio` и `handoff`.

## Решения

- **D1 Watcher = шаг на пачку замечаний, его стартует сервис.** Manager после shipper `ok` переходит в `watcher` и ждёт. Сервис раз в минуту читает PR; когда есть новые замечания и нет бегущего шага watcher, он сам спавнит watcher-тред (те же настройки роли, бриф с замечаниями) и заводит шаг. Watcher разбирает пачку и отчитывается `orch_report`: `fix` (есть что менять в коде) или `ok` (всё отвечено/отклонено, правок нет). Так весь жизненный цикл остаётся в механике ORCH-4 (idle без report = упавший шаг, лимиты, метрики по шагам). Отличие от буквы спеки «передаёт замечания в тред watcher'а» — тред на пачку, не один долгоживущий; альтернатива и её цена — вопрос Q1.
- **D2 Где живёт PR URL.** Shipper отдаёт `pr_url` в verdict; плагин проверяет и пишет в `orch_runs.pr_url` при принятом ok-report (`store.setPrUrl`). Дальше URL берут сервис, бриф shipper'а (повторный ship) и watcher'а (секция `## Pull request`), `orchGetRun.prUrl`.
- **D3 Проверка PR на report shipper'а.** Между проверкой артефакта и `finishStep`, при `role.id === 'shipper' && status === 'ok'`: `pr_url` разбирается регуляркой `^https://github\.com/([^/]+)/([^/]+)/pull/(\d+)$`; `gh pr view <url> --json state,isDraft,headRefName,headRefOid` должен дать `state OPEN`, `isDraft false`, `headRefName` = ветка worktree run'а, `headRefOid` = `git rev-parse HEAD` worktree; если у run'а уже есть `pr_url`, URL должен совпасть. Иначе отказ в том же треде (`refuse`, kind `pr`, счётчик `shipper:pr`, событие `ship_rejected`), как scope guard ORCH-5. Это механическая страховка «PR существует на запушенном head» (правило shipper в Graph Studio), сверх буквы тикета.
- **D4 Подмена gh.** `engine/pr.ts` зовёт `execFile('gh', args, { timeout: 30_000, env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' } })`; env собирается при каждом вызове. Тест кладёт файл `gh` первым в PATH. Инъекции зависимости в плагин нет.
- **D5 Что и как читает сервис.** Сервис `orch-pr-watch` (`bb.background.service`, цикл `while (!signal.aborted) { pass; sleep(60_000, signal) }`). На проход: run'ы `status active`, `state 'watcher'`, `pr_url` задан. Для каждого (под `context.reserve('run:<id>')`, занято — пропуск): 1) `gh pr view <url> --json state,mergedAt,headRefOid,statusCheckRollup`; 2) `gh api graphql` с запросом `reviewThreads(first:100, after:$cursor){pageInfo{hasNextPage endCursor} nodes{id isResolved isOutdated path line comments(first:20){nodes{author{login} body url}}}}` (страницы по курсору, не больше 5); параметры `-F owner=… -F repo=… -F number=…`. Ошибка gh → событие `pr_poll_failed` (не чаще раза на одинаковый текст подряд), run не трогаем.
- **D6 Что считается замечанием и дедуп.** Тред: `isResolved === false`; ключ `thread:<node id>`. Чек: CheckRun с `conclusion` в {FAILURE, TIMED_OUT, STARTUP_FAILURE} или StatusContext с `state` в {FAILURE, ERROR}; ключ `check:<name|context>@<headRefOid>` (тот же чек на новом head — новое замечание; CANCELLED, SKIPPED, NEUTRAL, PENDING — не замечание). Доставленные ключи — таблица `orch_pr_feedback(run_id, key, kind, step_id, delivered_at, PK(run_id,key))`. Ключ записывается после успешного спавна и заведения шага; при ошибке спавна ничего не записывается (доставка повторится). Пока есть бегущий шаг watcher, новые замечания ждут (не помечаются). Если шаг watcher упал (`settleStep`), его ключи освобождаются (`releaseFeedback(step_id)`) и уйдут новой пачкой.
- **D7 Merge.** `state === 'MERGED'` или `mergedAt` задан: `store.setMergedAt(run, Date.parse(mergedAt))` сразу; затем общая `completeRun(context, run, 'merged')`: бегущий шаг watcher закрывается failed (событие `step_closed`), `tracker.updateTask(in_review, authorName 'Orchestrator')`, `store.finishRun(run, 'done')`, комментарий задачи «PR merged: <url>», событие `run_finished {status:'done', cause:'merged', mergedAt}`, сообщение Manager'у. Сбой `updateTask` → run остаётся active с записанным mergedAt, следующий проход повторяет.
- **D8 Закрытый без merge PR** (`state CLOSED`, `mergedAt null`) → `blockRun(cause 'pr_closed')`: комментарий, карточка Needs you, сообщение Manager'у. Расширение сверх тикета (иначе run опрашивает мёртвый PR вечно) — вопрос Q2.
- **D9 Профили.** `shipper`: `status: [ok, blocked]`, поля `summary` (required) и `pr_url` (optional в схеме, обязателен при `ok` — проверка плагина). `watcher`: `status: [ok, fix]`, поля `summary`, `findings` (string[], optional в схеме; при `fix` плагин требует непустой список). В `Profiles.md` у всех трёх цепочек: `shipper: [{ to: watcher, when: { status: ok } }, blocked]`, `watcher: [done, { to: worker, when: { status: fix } }, blocked]`. `writes: false` у обоих (ORCH-5 «only the worker writes» остаётся). Новых ключей frontmatter и правок загрузчика нет.
- **D10 Кто когда завершает.** `watcher → done` делает только сервис на merge. В `orch_finish`: из состояния `watcher` статус `done` разрешён лишь при `merged_at` (иначе отказ «the PR is not merged yet; the plugin finishes the run on merge»); при `merged_at` — прямо `completeRun` без `guarded` (ручной повтор после сорванного завершения). `orch_spawn_role` для `watcher` отказывает (`transition_rejected`, reason `service_only`): watcher стартует только сервис. `blocked` из любого состояния остаётся у Manager'а.
- **D11 Тихий `ok`.** Report watcher'а `ok` не шлёт Manager'у сообщения (журнал `step_reported` и комментарий задачи остаются): действий у Manager'а нет, run ждёт merge. Report `fix` шлёт как обычно, но строка `Allowed next` для состояния `watcher` не предлагает `done` (его ограничивает D10, а `nextAfterReport` сам `done` не отфильтрует): `worker (rework), blocked`. Исключение делается в сборке сообщения в `engine/tools.ts` (шаг 7); `engine/transitions.ts` не меняется.
- **D12 Цикл после push.** После `fix`: Manager → `worker` (rework с reason, `watcher>worker`) → (reviewer) → `shipper` (push и обновление PR, URL тот же, D3) → `watcher` → сервис снова опрашивает. Лимит `max_rework` 3 на `watcher>worker`: четвёртый круг блокирует run и поднимает Needs you (механика ORCH-4). Ответы в тредах «исправлено в <sha>» пишет watcher следующей пачкой: бриф содержит прошлые шаги (`watch.md` прошлого `fix` с id тредов, список `## Earlier steps` уже есть).
- **D13 Отчёты ролей в PR не попадают.** `docs/orch/<KEY>/*.md` остаются неотслеживаемыми; shipper пушит только коммиты ветки и никогда не делает `git add` на них (написано в роли). Поведение плагина это не меняет, вопроса нет. Видимость истории — комментарии задачи с summary каждого report'а.
- **D14 Права ролей.** Shipper: пушит ветку, создаёт/обновляет PR, пишет тело (`pr-wiki-guard` → `pr-body-style` → проектный ship-навык репо, например `target-ship`, из корневого `AGENTS.md` репо), в ветку не коммитит кроме коммитов wiki guard (их делает сам навык). Watcher: `writes: false`; в PR пишет только ответы и resolve тредов через `gh api graphql` (`addPullRequestReviewThreadReply`, `resolveReviewThread`), ветку не трогает; запрещены `git push`, `gh pr merge`, `/marks-review` и любой комментарий, форсирующий ревью, запрос ревьюеров, re-run чеков. Правки кода — только через `fix` → Manager → worker.
- **D15 Задача трекера.** Остаётся в `backlog` весь run и уходит в `in_review` только при завершении (merge или `orch_finish`): как в спеке. Менять не нужно, вопроса нет.
- **D16 Manager.** `roles/manager.md` (минимальная правка, ORCH-7 перепишет целиком): после shipper `ok` → `orch_transition` watcher и ждать; watcher не спавнить и не завершать; сообщение «watcher reported fix» → `orch_transition` worker с findings в reason, дальше цепочка до shipper; shipper `blocked` → `orch_finish` blocked; сообщения «merged» / «PR closed» — доложить пользователю.

## Матрица сценариев (seam 1; S* — ручные)

| # | Сценарий | Файл |
|---|---|---|
| 1 | shipper ok → prUrl, комментарий, `Allowed next: watcher` | shipper |
| 2 | отказы report'а (9 вариантов D3) + лимит → blocked | shipper |
| 3 | re-ship: другой URL — отказ, тот же — ок; бриф с секцией PR | shipper |
| 4 | shipper blocked: в watcher нельзя, orch_finish blocked можно | shipper |
| 5 | shipper/watcher не под guard scope (грязное дерево не мешает) | scope-guard |
| 6 | новый тред → один watcher с бриф-содержимым | pr-watch |
| 7 | повтор, перезапуск, resolved, пока шаг бежит — ждёт | pr-watch |
| 8 | чеки: что считается, один раз на head, новый head — снова | pr-watch |
| 9 | merge → mergedAt, done, in_review, закрытие шага, повтор при сбое трекера | pr-watch |
| 10 | CLOSED → blocked + Needs you | pr-watch |
| 11 | только чтение, только watcher-run'ы, сбой gh | pr-watch |
| 12 | fix → worker (rework), 4-й круг блокирует; ok тихий; finish done без merge отказ | watch-flow |
| 13 | watcher без report → замечания вернулись, лимит | watch-flow |
| 14 | Manager не может spawn watcher; fix без findings отказ | watch-flow |
| 15 | цепочки oneshot/implement до done через подмену gh | chains |
| 16 | профили и тексты ролей | shipped-profiles |
| 17 | миграция | store |
| S1 | реальный PR, реальный `gh`, реальные роли | вручную |

## Что проверяет Manager вручную (в testing host нельзя)

Только после согласия пользователя; задача безвредная (например, правка одной строки README в тестовом репо пользователя), chain `oneshot`:
1. Shipper на реальном репо: wiki guard (если в репо есть `scripts/check-module-agents.mjs`), тело PR по `pr-body-style` (русские секции, англ. заголовок), push ветки, ready PR; `orchGetRun.prUrl` совпал с `gh pr view`.
2. Реальные формы ответов `gh`: `pr view --json statusCheckRollup,isDraft,headRefOid` и GraphQL `reviewThreads` разобраны (подмена повторяет документированную форму; расхождение найдёт только живой прогон).
3. Пользователь (или бот) оставляет inline-комментарий в diff: в течение минуты стартует watcher с этим тредом; watcher отвечает и резолвит тред, либо `fix` → Manager → worker → shipper (тот же PR) → watcher; повторный комментарий в том же треде не передаётся (ограничение D6).
4. Падающий чек (если у репо есть CI) передаётся watcher'у.
5. Merge делает пользователь: run стал `done`, `mergedAt` заполнен, задача в `in_review`.
6. Запреты watcher'а: в PR нет `/marks-review`, запросов ревьюеров, чужих коммитов.
7. Сервис жив многие часы и переживает `bb plugin reload`.

## Шаги для worker'а (TDD)

Команды: `~/.codex/shared/bin/heavy npm test`, `~/.codex/shared/bin/heavy npm run typecheck`, `bb plugin build .`. Один файл: `~/.codex/shared/bin/heavy npm test -- test/pr-watch.test.ts`. Без комментариев в коде. Коммиты маленькие, только в ветку worktree; ни push, ни PR, ни настоящего `gh`.

### Шаг 0 — окружение
`npm ci`. База: `heavy npm test` (45 файлов, 507 тестов) и `heavy npm run typecheck` зелёные до правок. Новых зависимостей нет.

### Шаг 1 — каркас (рефакторинг, зелёный до и после)
`test/support/fake-gh.ts` (исполняемый `gh`: `pr view` → `pr.json`, `api graphql` → `threads.json`, режимы отказа, журнал вызовов, неизвестное → exit 2) и его установка/снятие PATH в `activate()`/`afterEach` harness'а; константа `PR_URL`; `gh.pr()` по умолчанию: OPEN, не draft, `headRefName` = `BRANCH`, `headRefOid` = `@HEAD`; хелпер `pass(harness)`. `reportRole` пока не трогать. 507 тестов зелёные.

### Шаг 2 — RED/GREEN, хранилище
`test/store.test.ts`: старые строки `orch_runs` читаются, таблица `orch_pr_feedback` есть. GREEN: миграция в конец `ENGINE_MIGRATIONS`; `engine/store/runs.ts`: `setPrUrl`, `setMergedAt`, `listWatchingRuns`, `deliveredKeys`, `markDelivered`, `releaseFeedback`.

### Шаг 3 — RED/GREEN, shipper
`test/shipper.test.ts` (сценарии 1–4). `roles/shipper.md`: схема D9, текст ship-флоу (D13, D14, источники правил: `AGENTS.md` репо, `pr-wiki-guard` → `pr-body-style` → ship-навык репо; «если в брифе есть Pull request — обновить тот же PR»; `blocked`, когда не пускает wiki guard/push). `profiles/Profiles.md`: `shipper → watcher when ok`, `blocked`. `engine/pr.ts`: `parsePrUrl`, `gh(args)`, `readPr`. `engine/tools.ts`: проверка D3 в `orch_report`, `refuse` получает kind `pr`; `setPrUrl` после `finishStep`; в комментарий задачи — строка с URL. harness: `reportRole` для shipper по умолчанию `{status:'ok', summary, pr_url: PR_URL}`. `engine/brief.ts`: секция `## Pull request` при заданном `prUrl`.

### Шаг 4 — рефакторинг без новой логики (зелёный до и после)
`engine/spawn.ts`: `startRoleStep(context, run, role, extra?)` — тело спавна из `orch_spawn_role` (окружение, бриф, `threads.spawn`, `startStep`, событие `step_started`); `engine/finish.ts`: `completeRun(context, run, cause)` — `updateTask in_review` + `finishRun` + событие, ошибка возвращается значением; `orch_spawn_role`/`orch_finish` их зовут. Все 507 тестов зелёные без правок.

### Шаг 5 — RED/GREEN, опрос и замечания
`test/pr-watch.test.ts` сценарии 6, 7, 8, 11. `roles/watcher.md`: схема D9, правила (триаж fix/answer/decline с причиной, проверка бот-замечаний по коду, чек падает и на base — decline с доказательством, ответ и resolve каждого треда через GraphQL, ответы по исправленным в прошлом круге после push с sha, запреты D14, `ok`/`fix`, секции раундов в `watch.md`). `Profiles.md`: `watcher → worker when fix`. `engine/pr.ts`: `readThreads`, `failedChecks`, выбор новых по D6. `engine/watch.ts`: `pollPullRequests`, регистрация сервиса `orch-pr-watch` в `engine/index.ts`. `engine/brief.ts`: секция `## PR feedback`.

### Шаг 6 — RED/GREEN, merge и закрытие
Сценарии 9, 10. `engine/watch.ts`: ветки MERGED/CLOSED, `completeRun` с причиной `merged` (закрытие бегущего шага, комментарий, сообщение Manager'у), повтор при сбое трекера; `engine/block.ts`: причина `pr_closed`.

### Шаг 7 — RED/GREEN, жизненный цикл watcher'а
Сценарии 12–14. `engine/tools.ts`: отказ `orch_spawn_role` для watcher (`service_only`); отказ `orch_finish(done)` без `merged_at` и прямой `completeRun` при `merged_at` (D10); report `fix` требует `findings`; `ok` watcher'а без сообщения Manager'у (D11); `Allowed next` для watcher не включает `done`. `engine/settle.ts`: для watcher `releaseFeedback` и сообщение «starts again on the next poll».

### Шаг 8 — цепочки
Сценарий 15: переписать «implement runs end to end through the stubs» в `test/chains.test.ts` под подмену gh и добавить oneshot; сценарий 5 — shipper/watcher в тест «reviewer and planner reports are not guarded»; `driveTo` проводит через shipper с `pr_url` и останавливается на watcher.

### Шаг 9 — документы и профили
Сценарий 16 (`test/shipped-profiles.test.ts`, проверка текста: у watcher упомянуты `fix`, `answer`, `decline`, запрет `/marks-review`, запрет `git push` и `gh pr merge`; у shipper — `pr-wiki-guard`, `pr-body-style`). `profiles/Profiles.md`: разделы про shipper, watcher и PR-сервис вместо строки о заглушках (кто стартует watcher, дедуп, merge, лимиты). `roles/manager.md` по D16.

### Шаг 10 — проверка целиком
`heavy npm test`, `heavy npm run typecheck`, `bb plugin build .` — 0. `git log` — только локальные коммиты, push не делался; `grep` по журналу подмены: ни одного вызова с `mutation`, `pr merge`, `pr review`. В `work.md`: проверенное и не проверенное (список «Что проверяет Manager вручную»).

## Сверка плана на самопротиворечия

- D1 + D10 + D11: watcher стартует только сервис (D10), `ok` тихий (D11), `fix` ведёт к worker; `done` — только merge. Нигде Manager не должен спавнить watcher или завершать run из `watcher` без merge; `Profiles.md` сохраняет `watcher → done` (иначе упадёт существующий тест «done reachable from the initial state»).
- D9 `when: ok` на `shipper → watcher` и `when: fix` на `watcher → worker`: оба статуса есть у ролей (загрузчик требует); `blocked` у shipper ведёт только в `blocked` через `orch_finish`.
- D3 и D12: повторный ship называет тот же URL; D2 записывает URL только на первом принятом report'е; отказ по несовпадению отделён счётчиком `shipper:pr` от `watcher>worker`.
- D6 и settle: шаг watcher упал → ключи освобождены; шаг закрыт на merge (D7) → ключи не освобождаются (run завершён, не нужны). Дедуп работает и после перезапуска плагина (БД), сервис при старте не требует reconcile-шага отдельно: `reconcileRunningSteps` падает шаг watcher через `settleStep`.
- Сервис и Manager-инструменты делят `reserve('run:<id>')`; `orch_transition` уже отказывает при занятом run'е, значит гонка «сервис спавнит watcher, Manager переводит в worker» невозможна.
- Scope плана включает `engine/block.ts`, `engine/settle.ts`, `engine/brief.ts`, `roles/manager.md` (правки нужны D8, D6, D2/D6, D16); не включает `package.json` и загрузчик профилей — зависимостей и новых ключей нет.
- `test/no-graph-studio.test.ts`: в новом `.ts` нет слов `graph studio` и `handoff`; тексты ролей `.md` проверкой не затронуты, но тоже без них.
- Существующие тесты, которые правятся: `chains.test.ts` (end-to-end через заглушки), harness (`reportRole`, `driveTo`); остальные 500+ тестов обязаны остаться зелёными без правок.

## Отклонения от тикета и спеки (не заложены как решённые, ждут согласия)

1. **D1** — watcher-тред на пачку замечаний, а не один долгоживущий (Q1).
2. **D8** — закрытый без merge PR блокирует run (Q2).
3. **D9/D3** — условия `when` на рёбрах shipper → watcher и watcher → worker, статус `blocked` у shipper, проверка PR через `gh` на report'е shipper'а; это механика, не заявленная в тикете.
4. **D10/D11/D16** — запрет Manager'у spawn watcher и `orch_finish(done)` до merge, тихий `ok`, правка шагов в `roles/manager.md`.
5. **Ограничения, не отклонения:** только review threads и упавшие чеки, новые комментарии в уже переданном треде не передаются (Q3); не более трёх кругов `watcher>worker` на run.

## Открытые вопросы

- **Q1.** Модель watcher'а. Рекомендую D1: тред на пачку, стартует сервис, весь цикл в механике ORCH-4. Альтернатива (буква спеки): один долгоживущий watcher-тред, сервису шлёт `threads.send`; тогда `thread.idle` для него нормален, и придётся добавить исключение в `events.ts`, `reconcile.ts`, `settle.ts` и флаг роли (новый ключ frontmatter, правка загрузчика), а `orch_finish(blocked)` должен закрывать бегущий шаг. Дороже и рискованнее, выигрыш — один контекст на весь PR.
- **Q2.** Закрытый без merge PR: блокировать run с карточкой Needs you (рекомендую) или ничего не делать?
- **Q3.** Передавать ли watcher'у только review threads и чеки (как в тикете, рекомендую) или ещё комментарии верхнего уровня и тела ревью? Для ручного прогона «комментарий бота» тогда должен быть inline-комментарием в diff.
