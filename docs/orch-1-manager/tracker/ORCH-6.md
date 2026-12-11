Task      ORCH-6 — Ship and watch PR to merge
ID        01M9B8NFYXTEATYZCRQ52025V4
Project   ORCH — Orchestrator
Status    done
Priority  none
Due       -
Parent    01M9B8GAFRPZJ7NXGHC6SCA5P5
Labels    ready-for-agent
Created   2026-12-08T16:44:23.389Z
Updated   2026-12-09T13:30:43.314Z

Description
## Parent

ORCH-1

## What to build

Run доходит до merge-ready PR.

**Shipper** выполняет ship-флоу проекта: wiki guard, стиль тела PR, ready PR. В report он отдаёт URL PR.

**Watcher** работает по правилам `matt-pr-bot-loop`, но без Graph Studio:
- пишет в ветку только worker через Manager;
- каждое замечание разбирается: fix, answer или decline с причиной;
- отвечает в тредах PR;
- после push запускает цикл заново;
- никаких команд, принудительно запускающих ревью.

**Фоновый сервис** раз в минуту опрашивает PR run'ов в состоянии watcher через `gh`. Watcher'у он передаёт только новые неразрешённые треды и упавшие чеки. Когда PR смерджен, сервис записывает время merge и завершает run, а задача уходит в in_review.

## Acceptance criteria

- [ ] Тест с подменённым `gh`: новый тред передаётся ровно один раз.
- [ ] Тест: тот же тред повторно не передаётся.
- [ ] Тест: упавший чек передаётся.
- [ ] Тест: merge записывает время merge и завершает run.
- [ ] Роли `shipper` и `watcher` есть в репо плагина, загрузчик принимает их без ошибок.
- [ ] Ручной прогон: oneshot-задача доходит до ready PR, и watcher реагирует на комментарий бота.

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
2026-12-08T16:44:23.575Z  system  agent (thr_npuv9nzqhr)  -            Status changed to Todo by agent (thr_npuv9nzqhr)
2026-12-09T11:46:29.261Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-09T11:46:29.580Z  agent   ORCH-MANAGER            Claude Code  Manager взял, ветка ticket/orch-6 (от epic/orch-1 ea41414). Роли — claude-code/claude-sonnet-5-5/medium до ORCH-13. Ручной прогон с реальным PR — только на безвредной задаче и только после вопроса пользователю (правило эпика).
2026-12-09T12:16:18.847Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану ce17c7f (2026-12-09): Q1 — ОДИН долгоживущий watcher-тред на весь PR (как в спеке; исключения idle в events/reconcile/settle, ключ frontmatter, правка загрузчика); Q2 — PR закрыт без merge → blocked + Needs you; Q3 — только неразрешённые review threads + упавшие чеки; расширения: принято только when на рёбрах (shipper→watcher при ok, watcher→worker при fix, blocked у shipper). НЕ приняты: проверка PR через gh на report shipper'а, правка roles/manager.md.
2026-12-09T12:46:31.312Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя по плану cba2319 (2026-12-09): guard'ы движка приняты (orch_finish(done) до merge отказывает; шаг watcher'а закрывается движком при merge/blocked; done не предлагается после watcher); статус watcher'а stuck → watcher→blocked с карточкой; pr_url проверяется регуляркой https://github.com/<owner>/<repo>/pull/<n> на report shipper'а (отказ в том же треде), без gh.
2026-12-09T13:30:43.159Z  agent   ORCH-MANAGER            Claude Code  ORCH-6 done (live PR check deferred to ORCH-11 by user decision). - Branch `ticket/orch-6` (77cd691) → merge `3174bbf` into `epic/orch-1` (--no-ff). - Checks (Manager, main checkout after merge, `npm ci`): `heavy npm test` 48 files / 556 tests passed; `heavy npm run typecheck` 0; `bb plugin build .` 0; reload → orchestrator running, services orch-pr-watch running, orch-reconcile ran and stopped (one-shot); command-center and tasks untouched. Roles shipper/watcher load without errors (plugin active, shipped-profiles tests). - Plan decisions (user): one long-lived watcher thread per PR; closed PR → blocked + Needs you; only unresolved review threads + failed checks; `when` on shipper→watcher (ok) and watcher→worker (fix); engine guards (no orch_finish(done) before merge, watcher step closed on merge/blocked); watcher `stuck` → blocked; pr_url regex on shipper report. Not accepted: gh PR verification on shipper report, roles/manager.md edit. - Review: OK with 3 minor → rework 1 of 3 (77cd691: owner/repo/cursor via `gh -f`; MERGED/CLOSED read before review threads so a GraphQL error cannot hide a merge; a different pr_url on a repeat shipper report is refused). Re-review OK. - Acceptance: 4 test criteria (thread once, no repeat, failed check, merge → mergedAt + run done) in test/pr-watch.test.ts and test/watch-flow.test.ts with a fake `gh` on PATH; roles load — done. - NOT done: manual run with a real PR (oneshot → ready PR → watcher reacts to a bot comment). User decision 2026-12-09: verify in ORCH-11. Checklist for it: shipper wiki guard + pr-body-style + ready PR; real `gh` JSON shapes (statusCheckRollup, reviewThreads); watcher idle between messages survives reload; inline bot comment delivered within a minute, answer/resolve or fix → worker → same PR → new watcher; failed check delivered; user merges → run done, task in_review; no /marks-review or forced review.
2026-12-09T13:30:43.314Z  system  agent (thr_gxp5x94nbz)  -            Status changed to Done by agent (thr_gxp5x94nbz)
