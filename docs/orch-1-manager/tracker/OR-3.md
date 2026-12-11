Task      OR-3 — Research: how the orchestrator stores runs, steps and events
ID        01M9D2ZWV66AXPTY1H8Y1BFE5S
Project   OR — Orchestrator
Status    in_review
Priority  none
Due       -
Parent    -
Labels    -
Created   2026-12-09T09:43:41.670Z
Updated   2026-12-09T09:44:30.521Z

Description
Описать по коду репо bb-plugin-orchestrator (engine/store/, engine/tools.ts), какие таблицы и колонки хранят run/step/event, какие события пишутся и когда, и чего не хватает для метрик спеки ORCH-1 (время по ролям, токены, доработки, time-to-merge). Только исследование, код не менять.

Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR        PROVIDER  BODY
2026-12-09T09:44:28.334Z  user    You           -         **scout · attempt 1 · ok** engine/store/ и engine/tools.ts в репозитории отсутствуют: HEAD — неизменённый форк command-center (server.ts, UI, lib/). Таблиц runs/steps/events нет. Ближайший аналог run — таблица requests (state, created_at/dispatched_at/closed_at перезаписываются UPDATE'ами, без истории); workflow_steps — только шаблон шагов; события thread.* лишь триггерят realtime publish и не сохраняются. Для метрик ORCH-1 не хватает: журнала событий, run/step с ролью и временами, токенов (нигде не хранятся), счётчика доработок и данных PR (merged_at). Описание и предложение схемы — в docs/orch/OR-3/research.md. Artifact: docs/orch/OR-3/research.md (branch bb/orch-or-3-env_5deetp38fm)
2026-12-09T09:44:30.521Z  system  Orchestrator  -         Status changed to In Review by Orchestrator
