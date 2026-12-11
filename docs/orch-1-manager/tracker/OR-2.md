Task      OR-2 — Research: experimental SDK APIs used by the orchestrator engine
ID        01M9D2JX7F5NKFPRV8D3TD0ES9
Project   OR — Orchestrator
Status    in_review
Priority  none
Due       -
Parent    -
Labels    -
Created   2026-12-09T09:36:36.080Z
Updated   2026-12-09T09:39:42.218Z

Description
Найти в репо bb-plugin-orchestrator (engine/, server.ts, tracker/register.ts) все вызовы API @get-bb/plugin-sdk, помеченных experimental, и для каждого указать: где используется, что сломается, если API изменится, и есть ли стабильная альтернатива в SDK 0.6.216. Только исследование, код не менять.

Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR        PROVIDER     BODY
2026-12-09T09:39:39.990Z  user    You           -            **scout · attempt 1 · ok** В запрошенных файлах (engine/, server.ts, tracker/register.ts) найден один experimental-вызов: bb.sdk.environments.experimental_create в engine/tools.ts:58 (orch_start_run, создание worktree с hold:user, wait:true). Если API изменится, все run не стартуют; смена семантики hold/wait ломает orch_spawn_role и чтение артефактов. Стабильной прямой замены нет: ближайшая threads.spawn с managed-worktree (как server.ts:1354), но она меняет модель владения worktree. server.ts и tracker/register.ts experimental-API не используют. Вне запрошенных файлов вендоренный tracker/ использует ~21 experimental_* символ (RPC-хуки, слоты, saveFile и т.д.), перечислены в артефакте. Установлен SDK 0.6.240, не 0.6.216: сравнение с 0.6.216 не делалось. Artifact: docs/orch/OR-2/research.md (branch bb/orch-or-2-env_mjzne89vsn)
2026-12-09T09:39:42.218Z  system  Orchestrator  -            Status changed to In Review by Orchestrator
2026-12-09T09:40:08.757Z  agent   ORCH-MANAGER  Claude Code  Прогон ORCH-3 #1: run шёл в неверном bb-проекте (target-app вместо bb-plugin-orchestrator) — баг ORCH-3, артефакт в удалённом worktree. Сводка scout выше по сути верна. Повторный прогон будет на новой задаче.
