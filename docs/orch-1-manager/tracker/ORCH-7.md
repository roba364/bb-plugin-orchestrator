Task      ORCH-7 — Manager triage, grill and epic mode
ID        01M9B8NGBEMKT4P797KWDK98Q2
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-08T16:44:23.790Z
Updated   2026-12-10T08:27:48.405Z

Description
## Parent

ORCH-1

## What to build

Manager умеет то, что ему нужно:
- **Триаж:** research, bugfix, implement или oneshot; выбранная цепочка объявляется в треде.
- **Grill:** для большой задачи сначала `/matt-grill-me` с пользователем. Это единственная плановая HITL-точка. Запуск `/orchestrator` разрешает push и PR.
- **Эпик:** `/orchestrator <ключ эпика>` проходит подзадачи по очереди, на каждую своя ветка, свой PR и свежие саб-треды.
- **Свободный текст** сначала создаёт задачу в трекере плагина.

Manager никогда не пишет код и действует только через `orch_*` tools.

## Acceptance criteria

- [ ] Тест: `/orchestrator <эпик>` стартует run первой незакрытой подзадачи, а после её завершения — следующей.
- [ ] Тест: свободный текст создаёт задачу в трекере плагина до старта run.
- [ ] Роль `manager` и скилл `/orchestrator` описывают триаж, критерий grill, режим эпика и запрет писать код.
- [ ] Ручной прогон: эпик из двух задач проходит обе задачи по очереди.
- [ ] По принятому плану fb48436 проверить возобновление эпика после blocked на той же подзадаче, пропуск done / in_review / canceled и отдельный grill для каждой большой подзадачи. Временный сбой проверки собственного checkout Manager отказывает только текущему вызову, обнаруженные правки дают Needs you. Подробности и сценарий ORT — в принятом плане и комментариях к этой карточке.

## Blocked by

- ORCH-4


Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-08T16:44:23.977Z  system  agent (thr_npuv9nzqhr)  -            Status changed to Todo by agent (thr_npuv9nzqhr)
2026-12-09T13:31:03.636Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-09T13:31:03.798Z  agent   ORCH-MANAGER            Claude Code  Manager взял, ветка ticket/orch-7 (от epic/orch-1 3174bbf). Роли — claude-code/claude-sonnet-5-5/medium до ORCH-13.
2026-12-09T14:42:11.883Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану 0f37be6 (2026-12-09): - Q1: --chain остаётся ручным override; без флага — триаж Manager'а (в эпике флаг действует на все подзадачи). - Q2: blocked подзадача останавливает эпик (карточка Needs you); повторный /orchestrator <эпик> начинает с неё новым run. - Q4: ИЗМЕНЕНО против рекомендации — grill перед КАЖДОЙ БОЛЬШОЙ подзадачей эпика (не один раз в начале). Критерий «большой» — в roles/manager.md; маленькие подзадачи без остановки, непредвиденное → blocked. - Q5: закрыта = done / in_review / canceled; run done ставит in_review. - Q3: свободный текст → проект трекера, связанный с bb-проектом запуска; нет/несколько → отказ с подсказкой. - Q6: ИЗМЕНЕНО — плюс ДЕТЕКТИВНЫЙ КОНТРОЛЬ: движок проверяет чистоту checkout Manager'а на orch_* вызовах и блокирует run (Needs you) при правках. Продумай: какой checkout у Manager'а, что считается «правкой», fail closed при ошибке git, тест на настоящем temp git-репо. - E1–E4 приняты все: orch_record_decisions, секция ## Epic в брифе, orch_next_task + guard порядка + обязательный reason, строка в roles/shipper.md. - Ручной прогон: одноразовый проект ORT с локальным bare-origin, две research-подзадачи, удалить после.
2026-12-10T08:05:23.079Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану fb48436: Q7 — Manager в своём worktree orch-manager/<KEY>; Q8 — сбой проверки чистоты = отказ этого вызова (manager_check_failed), run жив. План принят.
2026-12-10T08:27:48.248Z  agent   ORCH-MANAGER            Claude Code  ORCH-7 done. - Branch `ticket/orch-7` (9354dcb) → merge `ecb9811` into `epic/orch-1` (--no-ff). - Checks (Manager, main checkout after merge, `npm ci`): `heavy npm test` 53 files / 617 tests passed; `heavy npm run typecheck` 0; `bb plugin build .` 0; reload → orchestrator running; command-center and tasks untouched. - Decisions (user): Q1 --chain override; Q2 blocked stops the epic; Q3 free text → linked tracker project; Q4 grill before each big sub-task; Q5 closed = done/in_review/canceled; Q6 detective control of the Manager checkout; Q7 own worktree orch-manager/<KEY>; Q8 check failure refuses the call; E1–E4 accepted. - Worker deviations accepted by review: sub-task order by number; branch switch detected by ref (checkout_base_ref); block cause "manager" + manager_checkout_dirty event. - Review: OK with minor → rework 1 of 3 (9354dcb: dirty_sig only after a successful Needs you card; test for a failed triage comment). Re-review OK. Not written: "failed task creation spawns no Manager" (reviewer: not decisive). - Manual run (live BB, throwaway project ORT with a local bare origin): `bb orchestrator start ORT-1` without --chain → one Manager in its own worktree `orch-manager/ORT-1`; triage comment "manager · triage · research" with reason on ORT-2 and ORT-3; ORT-2 run → done, then ORT-3 run → done; both tasks in_review, epic left for the user; Manager checkout `git status` empty throughout (no false positive); bare origin has only `main` (no push). Free text from a bb project without a linked tracker project → refusal with a hint. - Not checked live: grill on a big sub-task (needs the user in the Manager thread), manual dirty-checkout block, --chain mismatch on an epic, re-creating orch-manager/<KEY> after a block, Managers created before the migration (fail closed by design). - Notes: tracker shows the triage comment author as "You"; the Manager's final message says "done" for sub-tasks that are in_review.
2026-12-10T08:27:48.406Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
