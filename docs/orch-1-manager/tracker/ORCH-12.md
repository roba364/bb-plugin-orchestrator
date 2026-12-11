Task      ORCH-12 — Fork bootstrap: orchestrator plugin without Chief
ID        01M9B8NYZ3FFDN0Q68ECQY8YV2
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-08T16:44:38.755Z
Updated   2026-12-08T18:14:15.548Z

Description
## Parent

ORCH-1

## What to build

Плагин `orchestrator` существует как отдельный path-плагин, форк Command Center. Доска, лейн Needs you и review lane работают как раньше. Chief, project chief, task architect и любой запуск через Graph Studio удалены. В репо плагина есть тестовая обвязка: vitest плюс SDK testing host. Через неё работают все следующие тикеты (seam 1). Плагин ставится рядом с рабочим Command Center и не мешает ему.

## Acceptance criteria

- [ ] Репо плагина создано отдельно от рабочего Command Center, plugin id `orchestrator`.
- [ ] Тест через SDK testing host активирует плагин и подтверждает, что ни одного tool с префиксом `chief_` нет.
- [ ] В коде не осталось вызовов Graph Studio.
- [ ] Тесты и typecheck зелёные.
- [ ] `bb plugin list` показывает `orchestrator` running, рабочий `command-center` тоже running.

## Blocked by

- None (can start immediately)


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
2026-12-08T16:44:38.977Z  system  agent (thr_npuv9nzqhr)  -            Status changed to Todo by agent (thr_npuv9nzqhr)
2026-12-08T16:52:31.032Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-08T17:34:10.191Z  agent   ORCH-MANAGER            Claude Code  Manager взял, ветка ticket/orch-12 (от epic/orch-1, репо ~/Desktop/dev/bb-plugin-orchestrator, local only).
2026-12-08T17:56:09.664Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя (2026-12-08) по плану planner'а (05cccfb): npm вместо pnpm (heavy npm test / heavy npm run typecheck) для всего эпика; skill user-inbox удаляется; notify по умолчанию выключен; миграции БД переписываются под чистую базу. Установку плагина делает Manager из основного checkout после merge, не worker.
2026-12-08T18:14:15.354Z  agent   ORCH-MANAGER            Claude Code  **ORCH-12 done** — влит в `epic/orch-1` merge-коммитом `f9f9878` (ветка `ticket/orch-12` = `bfc0fa9`). Коммиты: 05cccfb, 0412ffd (plan.md), bb07998 (fork без Chief), f4500c5, bfc0fa9 (фиксы ревью). Проверено Manager'ом: - `heavy npm test` — exit 0, 14/14 (3 файла); `heavy npm run typecheck` — exit 0. - grep Graph Studio/chief по *.ts/*.tsx (без test/) — только фразы голосовой грамматики `lib/voice-command.ts` (out_of_scope плана); `skills/` удалён. - `bb plugin install` из ~/Desktop/dev/bb-plugin-orchestrator → `orchestrator@0.1.0 running`, `command-center@0.7.1 running`. - Тест через SDK testing host: нет tools `chief_*` (Red у worker'а: 7/9 падали, регистрировались chief_project_chief/chief_handoff/chief_roster). Доработки: plan loop 1 (PLAN_INVALID — шаг 5 противоречил README/test), review loop 2 (major: архив чужих прикреплённых тредов; major: архив отвязанных своих тредов) → итог OK. Решения пользователя: npm, удалить user-inbox, notify off, чистые миграции. Саб-треды: planner thr_64x9bdfcb2, worker thr_px2tcea5y4, reviewer thr_kba3isrc7q. Время: ~2.5 ч.
2026-12-08T18:14:15.548Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
