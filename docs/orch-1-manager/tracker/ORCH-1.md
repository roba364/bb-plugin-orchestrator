Task      ORCH-1 — Orchestrator plugin MVP (replace Graph Studio)
ID        01M9B8GAFRPZJ7NXGHC6SCA5P5
Project   ORCH — Orchestrator
Status    in_progress
Priority  none
Due       -
Parent    -
Labels    epic
Created   2026-12-08T16:41:33.944Z
Updated   2026-12-10T08:13:40.997Z

Description
## Problem Statement

Агентами я сейчас управляю через Graph Studio, и полного контроля над ними у меня нет. Цепочки ролей живут в графах, а не в читаемых файлах. Переходы между ролями ничем не гарантированы. Нельзя посмотреть, сколько времени, денег и доработок съела каждая роль. Время до merge никто не считает. Самого оркестратора тоже нечем улучшать на основе фактов.

Задачи и эпики лежат в BB Tasks, доска — в Command Center. Но никакая сущность не берёт задачу или эпик целиком и не ведёт её от триажа до merge-ready PR. Для этого нужен кто-то, кто сам решает: делать oneshot или полную цепочку, проводить ли grill, кому отдавать на доработку.

## Solution

Нужен BB-плагин `orchestrator`, который полностью заменяет Graph Studio. Он собирается из форка Command Center (доска, Needs you), форка BB Tasks (свой трекер задач и эпиков) и нового движка.

По команде `/orchestrator <ключ задачи или эпика | текст>` стартует parent-тред **Manager**:
1. Определяет тип задачи: research, bugfix, implement или oneshot.
2. Для большой задачи сам проводит со мной `/matt-grill-me` — это единственная плановая HITL-точка.
3. Ведёт задачу по цепочке ролей, описанной в `Profiles.md`. Роли (scout, planner, worker, reviewer, shipper, watcher) описаны в md-файлах с YAML frontmatter, где заданы provider, model, reasoning, skills и схема вердикта.

Manager действует только через tools плагина. Плагин проверяет каждый переход по `Profiles.md`, сам спавнит саб-треды с настройками роли и пишет журнал: время, токены, доработки, отклонённые переходы, time-to-merge.

У каждой задачи есть план: `plan.md` от planner. Это контракт для worker, и плагин механически проверяет, что diff не вышел за его scope.

Watcher ведёт PR до merge-готовности по правилам `matt-pr-bot-loop`, без Graph Studio.

`/orchestrator-retro` читает журнал, находит узкие места и заводит задачи в эпик ORCH-RETRO. Эти задачи выполняет сам оркестратор и доводит их до PR в своё репо; merge делаю я.

В UI есть вкладка «Профили» (документация роли, переходы, схема цепочки) и вкладка «Runs» (таймлайн ролей, вердикты, метрики).

## User Stories

1. As a developer, I want to start `/orchestrator <task key>`, so that one Manager thread owns the task from triage to a merge-ready PR.
2. As a developer, I want to start `/orchestrator <epic key>`, so that the Manager works the epic's tasks one by one, each with fresh role threads, its own branch and its own PR.
3. As a developer, I want to start `/orchestrator "<free text>"`, so that the Manager creates the task in the tracker first and then works it.
4. As a developer, I want the Manager to classify a task as research, bugfix, implement or oneshot, so that each task gets the cheapest chain that fits.
5. As a developer, I want the Manager to run `/matt-grill-me` with me before a large task, so that unresolved design questions are settled before any code.
6. As a developer, I want grill to be the only planned stop, so that after it the run proceeds autonomously to a merge-ready PR.
7. As a developer, I want starting `/orchestrator` to authorize push and PR creation, so that I am not asked again mid-run.
8. As a developer, I want every role described in its own markdown file with YAML frontmatter, so that I can read and edit roles as documents.
9. As a developer, I want each role's frontmatter to set provider, model, reasoning level, skills, write permission and verdict schema, so that each role runs with exactly its settings.
10. As a developer, I want all chains, states, allowed transitions and rework limits described in `Profiles.md`, so that routing is one readable file.
11. As a developer, I want roles and profiles stored globally in the plugin's git repo, so that every change is versioned and reviewable.
12. As a developer, I want each run to record the profile version it used, so that retro and later A/B tests can compare versions.
13. As a developer, I want the plugin to reject a transition that `Profiles.md` does not allow and return the allowed ones, so that the Manager cannot skip a role such as the reviewer.
14. As a developer, I want a rejected transition logged, so that retro can see where the Manager fights the profile.
15. As a developer, I want the plugin to spawn each role thread under the Manager in the task's single worktree, so that roles share the branch and only one of them writes at a time.
16. As a developer, I want every role thread to finish with `orch_report` carrying a schema-validated verdict and a markdown artifact, so that handoffs are structured, not transcript dumps.
17. As a developer, I want each report's summary posted as a comment on the task, so that the task card shows the run's history.
18. As a developer, I want the next role to receive a brief with links to earlier artifacts and the reason for any rollback, so that it starts with exactly the context it needs.
19. As a developer, I want a role thread that goes idle or fails without reporting to be marked failed and announced to the Manager, so that a run never hangs silently.
20. As a developer, I want a duplicate report, or a report from a thread outside the run, rejected, so that the journal stays truthful.
21. As a developer, I want scout to research or diagnose (reproduce a bug) and write `research.md`, so that planning starts from facts.
22. As a developer, I want scout to report `not_reproducible` when a bug cannot be reproduced, so that the run stops instead of guessing.
23. As a developer, I want a planner in every chain, oneshot included, so that the worker always works inside agreed bounds.
24. As a developer, I want `plan.md` to declare scope globs, test seams, acceptance criteria and out-of-scope items, so that the plan is a checkable contract.
25. As a developer, I want the plugin to compare the worker's diff (including renames and deletions) with the plan's scope, so that out-of-scope edits come back as rework automatically.
26. As a developer, I want a worker that finds the plan wrong to report `plan_invalid`, so that the task goes back to the planner instead of the worker widening scope.
27. As a developer, I want the worker to work test-first along the plan's seams, so that changes are proven by tests.
28. As a developer, I want the reviewer to check the diff against the plan and its acceptance criteria and return findings or ok, so that review has a fixed yardstick.
29. As a developer, I want at most three reworks per loop, set in `Profiles.md`, so that loops cannot burn tokens forever.
30. As a developer, I want a run that exceeds the rework limit, loses a role or cannot reproduce its bug to become blocked with a Needs you card, so that I step in only when it is stuck.
31. As a developer, I want the shipper to run the project's ship flow (wiki guard, PR body style, ready PR) and report the PR URL, so that PRs follow repository rules.
32. As a developer, I want the watcher to follow the `matt-pr-bot-loop` rules without Graph Studio, so that bot and human feedback is handled natively.
33. As a developer, I want a background service to poll the PR for new review threads, failing checks and merge, so that the watcher reacts without me.
34. As a developer, I want fixes during PR feedback done by the worker through the Manager, so that only one thread writes the branch.
35. As a developer, I want a merged PR to set the run's merge time and finish the run, so that time-to-merge is measured.
36. As a developer, I want a finished run to move its task to in review, so that sign-off stays mine.
37. As a developer, I want a Profiles tab listing every role with its settings and documentation, so that I can inspect the pipeline in BB.
38. As a developer, I want the Profiles tab to show each chain's transitions as a diagram, with rework edges distinct, so that I can see the routing at a glance.
39. As a developer, I want profile load errors shown on the Profiles tab and new runs refused while profiles are broken, so that a bad edit cannot start a malformed run.
40. As a developer, I want runs already in flight to continue on the profile version they started with, so that an edit never breaks a running task.
41. As a developer, I want a Runs tab with each run's chain, state, status and a timeline of role threads, verdicts, artifacts, reworks, time and tokens, so that I can follow and debug runs.
42. As a developer, I want the board and Needs you lane from Command Center in the plugin, so that I keep one surface for work and questions.
43. As a developer, I want the plugin to keep its own task and epic tracker (forked from BB Tasks), so that the orchestrator fully owns task states and metrics.
44. As a developer, I want my existing tasks migrated into the orchestrator's tracker after the MVP, so that all work lives in one place.
45. As a developer, I want `/orchestrator-retro` to read the journal and rank bottlenecks by role (time, rework rate, rejected transitions, missing reports, time-to-merge), so that improvement targets come from data.
46. As a developer, I want retro findings filed as tasks under the ORCH-RETRO epic, with duplicates appended as comments, so that the backlog stays clean.
47. As a developer, I want `/orchestrator ORCH-RETRO` to work those tasks into PRs on the plugin repo, so that the orchestrator improves itself.
48. As a developer, I want ORCH-RETRO PRs merged only by me, so that self-modification can never weaken its own guards.
49. As a developer, I want Graph Studio disabled after three real runs (oneshot bug, implement task, two-task epic) and one retro succeed, so that the switch-over is evidence-based.

## Implementation Decisions

- **One plugin, three parts.** A fork of the Command Center plugin (board, Needs you, review lane), with Chief, project chief, architect and every Graph Studio call removed. A fork of the official BB Tasks plugin (MIT; source in the public `get-bb/bb` repository), with a CLI namespace that does not clash with `bb tasks`. A new engine. Everything sits in one database, so tasks, runs and metrics join directly. The working Command Center and Tasks plugins stay untouched.
- **The Manager is an LLM thread; the plugin is the guard.** The Manager decides triage, grill, and the next role or rework. It acts only through tools: start run, spawn role, transition, finish. Role threads finish with `orch_report`. Raw `bb thread spawn` is not part of the flow.
- **Profiles module.** Loads the roles directory and `Profiles.md` into role definitions (provider, model, reasoning level, skills, write flag, declarative verdict schema, artifact name, prompt body) and chain definitions (states, initial state, transitions, `max_rework`, terminals `done` and `blocked`). It returns either definitions plus a version (the plugin repo's git SHA) or a list of errors. Runs keep the version they started with.
- **Run store.** Tables for runs (task key, chain, state, status, Manager thread, worktree environment, profile version, PR URL, merge time), steps (role, thread, attempt, status, verdict, artifact, timings, tokens) and events (kind plus payload). A metrics query aggregates per-run duration, reworks, rejected transitions, tokens and time-to-merge.
- **Transition rule.** A transition is allowed only if `Profiles.md` lists it. A transition backwards in chain order counts as rework. Exceeding `max_rework` for that loop moves the run to blocked and raises a Needs you card.
- **Spawning.** Each role thread gets the Manager as parent, the task's managed worktree environment (one per task, branch `orch/<task key>`), and the role's provider, model and reasoning level. Its brief is the role body, the task, links to earlier artifacts, any rollback reason, and the instruction to finish via `orch_report`.
- **Scope guard.** On the worker's ok report, the plugin diffs the branch against its base, including uncommitted changes and both sides of renames. Files outside the `plan.md` scope globs turn the report into rework. A missing scope fails closed.
- **Watcher service.** A background service polls PRs of runs in the watcher state through `gh`. It forwards only new unresolved threads and failing checks to the watcher thread, and on merge records the merge time and finishes the run.
- **Default chains:**

  | Chain | Roles |
  |---|---|
  | research | scout |
  | oneshot | scout → planner → worker → shipper → watcher |
  | implement / bugfix | scout → planner → worker → reviewer → shipper → watcher |

  Allowed back-edges: reviewer → worker, worker → planner on `plan_invalid`, watcher → worker. `max_rework` is 3.
- **Role profile selection (decision of 2026-12-08).** ORCH-13 selects provider/model/reasoning per role through A/B on agreed reference tasks before MVP acceptance. The implementation team's temporary assignments are Manager on Opus 5.5 medium and role threads on Sonnet 5.5 medium. The comparison and its outcome belong to ORCH-13.
- **UI.** A Profiles tab (roles, settings, body, transitions, Mermaid chain diagram with dashed rework edges, load errors) and a Runs tab (list plus a run timeline), fed by plugin RPC and realtime updates.
- **Retro tools.** A metrics tool, plus a filing tool that creates a task under the ORCH-RETRO epic (creating the epic when missing) or, for an existing open dedup key, adds a comment instead. The retro skill turns metrics and problem-step transcripts into hypotheses and tasks.
- **Plugin code style.** No code comments.

## Testing Decisions

- **What makes a good test.** It checks only externally visible behaviour at an agreed seam: what the plugin spawns, sends, comments and returns. It never checks internal tables or private functions.
- **Seam 1 — the whole plugin through the SDK testing host** (`@get-bb/plugin-sdk/testing`). Inputs: `orch_*` tool calls and thread events (idle, failed). Outputs: spawned threads with their settings, messages to threads, task comments, RPC run state. It covers:
  - allowed and rejected transitions;
  - rework counting and the blocked state with a Needs you card;
  - a missing, duplicate or foreign report;
  - brief content;
  - the scope guard, against a real temporary git repository (rename and delete outside scope);
  - the watcher, with an injected `gh` (new thread forwarded once, failed check, merge finishing the run);
  - retro tools (dedup, creating the epic, ranking roles by rework rate).
- **Seam 2 — the profiles loader.** A directory of roles plus `Profiles.md` goes in; definitions or errors come out. It covers unknown states, missing roles, missing `max_rework`, and the body kept as the prompt. It also checks the shipped profiles: they load, every non-research chain contains a planner, and implement forbids worker → shipper.
- The tracker fork keeps its upstream tests as they are.
- **Prior art.** The BB Tasks upstream tests (vitest) and the plugin SDK's testing host. The Command Center plugin has no tests to reuse.
- **Manual acceptance:**
  - three real runs in the target repository reach merge-ready PRs: a oneshot bug, an implement task, and a two-task epic;
  - one retro files tasks into ORCH-RETRO;
  - screenshots of the Profiles and Runs tabs.

## Out of Scope

- Auto-merge of ORCH-RETRO PRs after green A/B (iteration 2).
- Parallel execution of epic tasks, and sub-Managers per task.
- Per-project role overrides; profiles are global only.
- Editing profiles in the UI; profiles are edited as files.
- Migrating existing BB Tasks content into the fork (done after the MVP).
- Scheduled (cron) retro; retro runs on demand.
- Changing the existing Command Center or BB Tasks plugins.
- Disabling Graph Studio and rewriting the global rules (matt-ship, pr-bot-loop, delegation, memory). These happen after acceptance as a separate change, with my consent.

## Further Notes

- **Design origin.** The grilling session in BB thread thr_npuv9nzqhr (Q1–Q19 plus the planner round). A draft task-by-task plan sits in that thread's storage: `reports/2026-12-08-orchestrator-mvp-plan.md`.
- **Prior art studied:**
  - AlexGladkov's global Claude.md gist: profiles with stages and allowed transitions, stage = subagent, consilium.
  - `claude-code-agents` coordinator: pulse, vision and backlog memory, profile usage stats.
  - Yashik `business-feature`: stage-role-model matrix, `docs/features/<slug>/*` artifacts.
  - Matt Pocock's Sandcastle (code orchestrator with structured output), the Ralph loop, and the aihero skills chain (grill → to-spec → to-tickets → implement, wayfinder).
- **Risk.** The BB Tasks fork depends on the monorepo-only `@bb/shared-ui` package. Extracting it needs a time-boxed spike, with a decision point if the package pulls in too much.
- **Plugin home.** The plugin repo is `~/Desktop/dev/bb-plugin-orchestrator`, installed as a path plugin under id `orchestrator`.


## Надёжность перед приёмкой

ORCH-14 восстанавливает передачу принятого отчёта Manager, ORCH-15 закрывает окно регистрации запуска роли, ORCH-16 привязывает активный run к идентичности задачи при смене ключа. Все три предшествуют ORCH-11. Решение по переключению с Graph Studio остаётся за пользователем после живых прогонов.


Sub-tasks
KEY      STATUS       PRIORITY  TITLE
ORCH-12  done         none      Fork bootstrap: orchestrator plugin without Chief
ORCH-2   done         none      Tracker fork from BB Tasks
ORCH-3   done         none      Tracer bullet: research run end-to-end
ORCH-4   done         none      Full chains and transition guard
ORCH-5   done         none      Scope guard on plan.md
ORCH-6   done         none      Ship and watch PR to merge
ORCH-7   done         none      Manager triage, grill and epic mode
ORCH-8   done         none      UI: Profiles tab
ORCH-9   done         none      UI: Runs tab
ORCH-14  done         high      Recover Manager handoffs after an accepted role report
ORCH-15  done         high      Reconcile role startup across thread spawn and step registration
ORCH-17  done         high      Give the Manager task requirements before triage and grill
ORCH-18  done         high      Notify the owner when a pull request is ready for their merge
ORCH-16  done         high      Keep one active run per tracker task when its key changes
ORCH-20  done         high      Cut CI spend: local gate before push, write the PR body once, fix-push budget
ORCH-10  done         none      Orchestrator retro and ORCH-RETRO
ORCH-21  done         high      Retro part B: ORCH-RETRO cards, retro flow and skill, story 47
ORCH-13  done         none      Role profiles and per-role models chosen by A/B tests
ORCH-22  in_progress  high      Role model A/B stand, runs and selection (ORCH-13 part B)
ORCH-11  todo         none      MVP acceptance: three real runs and retro

Attachments
ID                          NAME                    SIZE
01M9FGA4T6PWR3CTQ4JSA2KM36  orch-architecture.md    9.9 KB
01M9FNF8FQE0HJNWWHT1S3C065  gladkov-calibration.md  16.3 KB

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR                  PROVIDER     BODY
2026-12-08T16:43:31.736Z  system  agent (thr_npuv9nzqhr)  -            Labels changed to epic by agent (thr_npuv9nzqhr)
2026-12-08T16:52:17.711Z  system  agent (thr_gxp5x94nbz)  -            Status changed to In Progress by agent (thr_gxp5x94nbz)
2026-12-08T18:47:00.356Z  agent   ORCH-MANAGER            Claude Code  Решения пользователя 2026-12-08: (1) стартовая матрица моделей в этой спеке не была согласована и решением не считается; модели и профиль каждой роли/саб-агента выбираются по A/B-тестам — новая задача ORCH-13 (blocked by ORCH-4), ORCH-11 теперь ждёт и её. A/B для выбора моделей входит в MVP; auto-merge ORCH-RETRO после A/B остаётся вне scope. (2) Сборку эпика ведёт Manager на Opus 5.5 medium, все саб-треды (planner/worker/reviewer) — claude-code / claude-sonnet-5-5 / medium. ORCH-12 был сделан на codex gpt-6.2-sol high (worker/reviewer) и Opus high (planner) по handoff — без согласования.
2026-12-10T09:17:56.042Z  agent   ORCH-MANAGER            Claude Code  Решение пользователя 2026-12-10 по аудиту thr_jbgp2xtxg6: ORCH-14..18 все берутся до ORCH-11. Порядок после ORCH-9: 14+15 → 17 → 18 → 16 → 10 → 13 → отчёт → 11.
2026-12-10T09:57:04.007Z  agent   ASTRA ORCH              Codex        Будущие продуктовые расширения вынесены в самостоятельный backlog-эпик ORCH-19. Источник очереди MVP — решение владельца в этой карточке: после ORCH-9 выполнить 14+15 → 17 → 18 → 16 → 10 → 13 → отчёт Manager → 11. Ретро по конкретным run ведём в OR-7 в трекере плагина; OR-8 — ручной пилот. Идеи из ORCH-19 не участвуют в приёмке. На ORCH-11 вернуть две отложенные живые проверки: watcher до пользовательского merge и обновление Runs при активном run.
