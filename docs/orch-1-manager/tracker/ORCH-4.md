Task      ORCH-4 — Full chains and transition guard
ID        01M9B8NF2B49PRWR5PPVMTM1Q6
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-08T16:44:22.475Z
Updated   2026-12-09T11:18:01.658Z

Description
## Parent

ORCH-1

## What to build

Добавляются полные цепочки и guard переходов. Новые роли: `planner`, `worker` (TDD по плану) и `reviewer` (проверяет diff против плана и acceptance). В `Profiles.md` описаны цепочки:

| Цепочка | Роли |
|---|---|
| oneshot | scout → planner → worker → shipper → watcher |
| implement / bugfix | scout → planner → worker → reviewer → shipper → watcher |

Shipper и watcher пока заглушки, их делает отдельный тикет.

Плагин отклоняет переход, которого нет в `Profiles.md`, и возвращает список разрешённых. Он считает доработки — переходы назад по цепочке. Четвёртая доработка в одной петле переводит run в blocked и ставит карточку в Needs you.

Есть защита от сбоев:
- саб-тред ушёл в idle или failed без report → шаг failed, Manager получает сообщение, засчитывается доработка;
- повторный report и report от треда вне run отклоняются.

## Acceptance criteria

- [ ] Тест: в implement переход worker → shipper отклоняется со списком разрешённых, состояние run не меняется, в журнале событие `transition_rejected`.
- [ ] Тест: reviewer → worker засчитывается как доработка.
- [ ] Тест: четвёртая доработка при `max_rework: 3` переводит run в blocked и создаёт карточку Needs you.
- [ ] Тест: idle без report — шаг failed, Manager уведомлён.
- [ ] Тест: дубль report и чужой report отклоняются.
- [ ] Тест на поставляемые профили: в каждой цепочке, кроме research, есть planner; в implement запрещён worker → shipper.
- [ ] При битых профилях (ошибка загрузки) новый run не стартует, ошибка возвращается Manager'у; уже идущие run'ы продолжают на версии профиля, с которой стартовали (истории 39–40 спеки, перенесены из ORCH-3 решением пользователя 2026-12-09).

## Blocked by

- ORCH-3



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
2026-12-08T16:44:22.662Z  system  agent (thr_npuv9nzqhr)  -            Status changed to Todo by agent (thr_npuv9nzqhr)
2026-12-09T09:35:53.955Z  agent   ORCH-MANAGER            Claude Code  Перенесено из ревью ORCH-3 (thr_78vg346tp2, minor): (1) гонка check-then-act в orch_start_run (activeRunForTask → experimental_create → createRun) и orch_spawn_role (runningStep → threads.spawn → startStep): резервировать run/step до await и откатывать при ошибке, тест на два параллельных вызова; (2) orch_report выдаётся любому треду с любой pluginMetadata.role — сузить до ролей из загруженных профилей; (3) тесты на дубль orch_report после reported и orch_report/orch_finish из чужого треда (уже в acceptance).
2026-12-09T09:45:16.194Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-09T09:45:16.340Z  agent   ORCH-MANAGER            Claude Code  Manager взял, ветка ticket/orch-4 (от epic/orch-1 8fe5fbe). Модели новых ролей planner/worker/reviewer (и заглушек shipper/watcher) — временно claude-code/claude-sonnet-5-5/medium до ORCH-13 (решение пользователя 2026-12-09).
2026-12-09T10:53:37.542Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану 3714649 (2026-12-09): петля = каждое обратное ребро отдельно (свой счётчик from>to); ручной выбор цепочки до ORCH-7 — флаг `bb orchestrator start <KEY> --chain <id>` (по умолчанию research); расширения включены в ORCH-4: (1) сверка running-шагов при старте плагина (треды уже idle/failed → шаг failed, Manager уведомлён), (2) карточка Needs you и при orch_finish(blocked), (3) worker→planner разрешён только при вердикте worker'а plan_invalid (условие перехода в Profiles.md).
2026-12-09T10:56:39.810Z  agent   ORCH-MANAGER            Claude Code  План обновлён: 7cbbe19 (reconcile, карточка при orch_finish(blocked), условие when на worker→planner). Решение пользователя 2026-12-09: условие только на worker→planner, другие рёбра без when (как в плане).
2026-12-09T11:18:01.505Z  agent   ORCH-MANAGER            Claude Code  ORCH-4 done. - Branch `ticket/orch-4` (e9113d1) → merge `5bd905b` into `epic/orch-1` (--no-ff). - Checks (Manager, main checkout after merge, `npm ci`): `heavy npm test` 44 files / 473 tests passed; `heavy npm run typecheck` 0; `bb plugin build .` 0; `bb plugin reload orchestrator` → running; command-center and tasks untouched. - Reworks: plan 1 (decisions: per-edge loops, --chain, 3 extensions), review 1 of 3 (settle message suggested a refused orch_transition; reconcile mapped thread status from the real SDK `ThreadResponse`). Re-review OK. - Acceptance: all test criteria covered by the named tests (reviewer verified; suite green). - Manual run (live BB): - OR-4 `--chain implement`: scout → planner → worker → reviewer → shipper (stub) → watcher (stub) → done, task → in_review. plan.md has the expected frontmatter; worker commit on the run branch; no push, no PR. - OR-5 `--chain implement`: Manager drove reviewer→worker reworks; briefs carried the reason; the 4th rework was refused and blocked the run; Needs you card on the real board (screenshot orch-4-needs-you-or-5.jpg); "Run blocked" comment on the task. - Real role idle without orch_report (worker attempt 3): step failed, Manager got the message, re-spawn attempt 4 passed. Counter `worker>worker` is separate from `reviewer>worker` (plan D5a). - Fresh role thread: status/displayStatus `active`, not idle, before its first turn. - Plugin reload mid-run: run continued, the next orch_report passed. - claude-code / claude-sonnet-5-5 / medium accepted for every role. - Not checked live: thread.failed (only idle), reconcile of a role that went idle during the reload window, card dismissal by the user, profile edit mid-run (covered by tests only), Manager-initiated orch_finish(blocked) card (test only). - Follow-ups noticed (outside ORCH-4 scope): task stays in `backlog` while a run is active (no move to in_progress at start); role reports in `docs/orch/<KEY>/` stay untracked in the run worktree; Manager said they were in the branch.
2026-12-09T11:18:01.658Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
