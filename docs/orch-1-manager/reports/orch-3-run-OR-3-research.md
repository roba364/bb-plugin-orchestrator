# OR-3: как оркестратор хранит run / step / event

## Главный вывод

В репозитории **нет `engine/store/` и `engine/tools.ts`**. HEAD (`559b23e chore: fork command-center`) — это неизменённый форк плагина command-center. `git ls-files` содержит только `server.ts` (5492 строки), `app.tsx`, `CardViewer.tsx`, `card-parts.tsx`, `lib/*.ts`, `skills/*` и UI-компоненты. Слов "orchestrator"/"ORCH-1" в коде нет (спеки ORCH-1 в репо тоже нет — см. открытые вопросы). Поэтому ниже описано то, что реально есть: схема SQLite в `server.ts:836-981` и ближайшие аналоги run/step/event. Таблиц `runs`, `steps`, `events` **не существует**.

`orch_report` (инструмент, которым завершается эта задача) в репо не определён — он живёт вне этого кода.

## Что есть в хранилище (`bb.storage.database()`, миграции в `server.ts:836-981`)

| Таблица | Колонки | Роль |
|---|---|---|
| `items` | id, created_at, task, question, kind, options, placeholder, task_key, thread_id, project_id, status(open…), answer, resolved_at, notify, delivered_at, delivery_attempts, delivery_error, asked_by, review_thread_id, review_url, urgent, snoozed_until, prior_answer, correction_delivered_at | «Needs you»: вопросы/ревью-запросы агентов. Не run. |
| `requests` | id, created_at, title, body, project_id, priority, urgent, state(queued/dispatched/in_flight/in_review/done/cancelled), queue_pos, chief_thread_id, task_key, dispatched_at, closed_at, outcome, provider_id, model, workflow_name | **Ближайший аналог run**: один запрос Captain'а → одна доставка работы. |
| `request_comments` | id, request_id, created_at, body, delivered_task_id | Комментарии до появления task key. |
| `notify_state` | card_id, lane, task_status, notified_at, last_comment_at, last_comment_id, stalled_notified_at | Последнее известное состояние карточки (для уведомлений/stall). |
| `archived_cards` | card_id, archived_at, thread_ids | Архив карточек. |
| `chief` / `project_chiefs` / `architects` | thread_id, project_id, chief_thread_id, parent_thread_id, task_key, title, mission, created_at, retired (charter у project_chiefs) | Оргструктура ролей; «кэш», при миграции пересоздавалась (`DROP TABLE`). |
| `workflows` / `workflow_steps` | workflows(id,name,created_at,updated_at); steps(id, workflow_id, position, name, instructions, provider_id, model) | **Шаблон** шагов (не исполнение): текст в brief архитектора. Нет статуса шага, времён, результата. |

Также `bb.storage.kv`: только ключ `dispatch-default` (`server.ts:3733, 4269`).

## Какие «события» пишутся и когда

Таблицы событий нет. Состояние **перезаписывается** (UPDATE), истории переходов нет:

- `INSERT INTO requests` (`server.ts:2345`) — создание, state=queued, created_at.
- `dispatchRequest` (`:2717, :2747`) — state=dispatched, chief_thread_id, dispatched_at (на Chief или напрямую воркеру).
- `ackRequest` (`:2762`) — state=in_flight, task_key.
- Перенос по полосам (`:3608-3624`) — queued / in_review (closed_at=NULL) / dispatched; **done → `closeRequest`** (`:2778`): state=done|cancelled, outcome, closed_at. Возврат в queue/in_review обнуляет closed_at — предыдущее закрытие теряется.
- `items`: INSERT при ask/review (`:1749`), UPDATE при ответе/доставке/snooze (`:1791, 1807, 2031, 2046, 4821, 4919, 4977`).
- `notify_state` обновляется при рассылке и stall-проверке (`:1906, 1976, 3496`).
- Реальные события хоста: `bb.events.on("thread.active|idle|failed|archived|deleted")` (`:2090-2102`) — **ничего не сохраняют**: только `publish()` в realtime (UI refetch); при `thread.deleted` строки ролей удаляются.
- `bb.realtime.publish("changed")` — просто сигнал, без данных.

Инструменты агентов (`bb.agents.registerTool`, `server.ts:2104-2160`): `chief_project_chief`, `chief_handoff`, `chief_roster`. Они создают/читают роли (`recordArchitect` `:1150`), метрик не пишут.

Внешние источники (не в нашей БД): комментарии задач и updatedAt из плагина Tasks (`lastActivityAt` через `lib/stall.ts`, `lib/enrich.ts`), PR-статус open/draft/merged/closed (`server.ts:187`, только `url, number, title, state`, считается на лету для полосы In review).

## Чего не хватает для метрик ORCH-1

Спеки ORCH-1 в репо нет; опираюсь на формулировку задачи (время по ролям, токены, доработки, time-to-merge).

| Метрика | Что есть | Чего нет |
|---|---|---|
| Время по ролям (scout/worker/reviewer…) | `requests.created_at/dispatched_at/closed_at`; `architects.created_at`; `workflow_steps` как шаблон | Таблицы run/step с `role`, `started_at`, `finished_at`, `status`, `thread_id`; роль шага не хранится; тайминги перезаписываются. Нужен append-only журнал переходов. |
| Токены | ничего (grep `tokens|usage` в `server.ts` пуст) | Колонки/таблица usage на step (input/output/cache tokens, model, cost) и источник данных (хост/провайдер — нужно выяснить, отдаёт ли `bb.sdk.threads` usage). |
| Доработки (rework/loops) | `closed_at=NULL` при возврате в queue/in_review; `prior_answer` у items | Счётчик итераций, `attempt` на step, причина возврата (review → fix), связь step→родительский step; история статусов не сохраняется. |
| Time-to-merge | PR `state` на лету; `closed_at` ставится вручную Captain'ом (Done — ручной) | `pr_url`, `pr_number`, `pr_opened_at`, `merged_at` в БД (сейчас нет `mergedAt` ни в схеме, ни в DTO); момент первого коммита/старта работы → merge. |
| Общее | — | Таблица `events(id, run_id, step_id, type, at, payload)`, запись из `bb.events.on(thread.*)` и из переходов `requests`, индексы по run_id/at; связь run↔`task_key`↔thread_ids (сейчас только `task_key`, `chief_thread_id`). |

## Предлагаемая минимальная схема (для обсуждения, не реализована)

- `runs(id, request_id, task_key, project_id, created_at, finished_at, status, pr_url, merged_at)`
- `steps(id, run_id, role, attempt, thread_id, provider_id, model, started_at, finished_at, status, input_tokens, output_tokens, cost)`
- `events(id, run_id, step_id, at, type, payload_json)` — append-only; писать на каждый UPDATE `requests` и на `thread.*`.

## Открытые вопросы

1. Где спека ORCH-1 и точные определения метрик (что считать «доработкой», границы time-to-merge)?
2. Где `engine/store/` и `engine/tools.ts` — в другой ветке/репо? В этом worktree их нет.
3. Отдаёт ли хост (`bb.sdk.threads` / events) usage по токенам на thread/turn?
4. Откуда брать merged_at: `gh` на лету или вебхук/опрос с сохранением?

## Как проверялось

`git ls-files`, `git log`, `grep -n` по `server.ts` (CREATE TABLE, UPDATE/INSERT, bb.events, registerTool, tokens|usage), чтение `lib/stall.ts`, `lib/card-status.ts`. Код не менялся.
