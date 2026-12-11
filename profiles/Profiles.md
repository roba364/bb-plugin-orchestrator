---
chains:
  research:
    initial: scout
    states: [scout, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    transitions:
      scout: [done, blocked]
  oneshot:
    initial: scout
    states: [scout, planner, worker, shipper, watcher, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    fix_push_budget: 3
    transitions:
      scout: [planner, blocked]
      planner: [worker, blocked]
      worker: [shipper, { to: planner, when: { status: plan_invalid } }, blocked]
      shipper: [{ to: watcher, when: { status: ok } }, { to: worker, when: { status: gate_failed } }, blocked]
      watcher: [done, { to: worker, when: { status: fix } }, blocked]
  implement:
    initial: scout
    states: [scout, planner, worker, reviewer, shipper, watcher, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    fix_push_budget: 3
    transitions:
      scout: [planner, blocked]
      planner: [worker, blocked]
      worker: [reviewer, { to: planner, when: { status: plan_invalid } }, blocked]
      reviewer: [shipper, worker, blocked]
      shipper: [{ to: watcher, when: { status: ok } }, { to: worker, when: { status: gate_failed } }, blocked]
      watcher: [done, { to: worker, when: { status: fix } }, blocked]
  bugfix:
    initial: scout
    states: [scout, planner, worker, reviewer, shipper, watcher, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    fix_push_budget: 3
    transitions:
      scout: [planner, blocked]
      planner: [worker, blocked]
      worker: [reviewer, { to: planner, when: { status: plan_invalid } }, blocked]
      reviewer: [shipper, worker, blocked]
      shipper: [{ to: watcher, when: { status: ok } }, { to: worker, when: { status: gate_failed } }, blocked]
      watcher: [done, { to: worker, when: { status: fix } }, blocked]
---

# Profiles

Roles live in `roles/<id>.md`: the role prompt as the body, with optional YAML frontmatter for the contract of the role. What the role runs on (model, tools, skills, write right) lives in `profiles/<id>.yaml`, see Role profiles.

Role frontmatter (contract of the role, independent of the model):

- `long_lived`: the role's thread stays idle between messages and is not failed when it goes idle without a report; default `false`. Only the watcher sets it.
- `artifact`: file the role writes under `docs/orch/<KEY>/`; required for roles used in a chain.
- `verdict`: `status` lists allowed statuses; `fields` maps a field name to `{ type, required }` where `type` is `string`, `number`, `boolean` or `string[]`. A required string `summary` is mandatory.

Chains are declared in the frontmatter of this file:

- `initial`: first state, which is also a role id.
- `states` and `terminals`: every non-terminal state is a role file; terminals come last in `states`.
- `transitions`: allowed next states for each state. An entry is a state id or `{ to: <state>, when: { status: <status> } }`; `when` allows the transition only after the role of the source state reported that verdict status, and the status must be one the role can report. A target may appear once per source state.
- `max_rework`: how many times one loop may be redone; required.
- `fix_push_budget`: optional integer of at least 1; how many pushes into an already open pull request one run may make (see Local gate, PR text and fix-push budget). It is part of the profile version of the run. Without it the chain has no push budget.

Transition rules:

- A transition to a state that stands earlier in `states` than the current one is a back edge and counts as a rework. Each back edge `<from>><to>` is its own loop with its own counter; the run is blocked when a loop would pass `max_rework`.
- `blocked` is listed under every non-terminal state; `done` only where the chain may end.
- A role must report before the run moves on, and a role cannot be skipped.

The profile version of a run is the git commit of this repository when the run starts.

## Role profiles

Every role has a profile `profiles/<role>.yaml`; a role without one, or a profile without a role, fails the load. A sub-agent of a role has `profiles/<role>.<subagent>.yaml` and the prompt `roles/<role>.<subagent>.md`; the part before the first dot is the parent role and must exist. The plugin ships no sub-agent profiles yet.

All keys are required except `service_tier`; an unknown key, an empty value or an unknown tool fails the load with `profiles/<role>.yaml: <field> is required` or a message naming the value.

- `provider`, `model`: ids of the provider and the model.
- `reasoning`: `low`, `medium` or `high`.
- `service_tier`: optional id of a provider service tier, for example `fast`; without it the thread is spawned without a tier.
- `skills`: skill ids; every id must be a directory `skills/<id>/SKILL.md` of the plugin, names are unique. May be empty, but is stated.
- `tools`: names of `orch_*` tools. A role with a `verdict` lists `orch_report`; the shipper also lists `orch_gate`.
- `writes`: whether the role may change source files.
- `selection`: how the model was chosen. `{ status: pending }` until an A/B result exists; later `{ status: selected | tie, results: <path of the result file>, freeze_commit: <commit>, runs: <number> }`. A role that is not measured on purpose carries `{ status: excluded, reason: <non-empty text> }`: the loader refuses an empty reason, the Profiles tab shows the status and the reason, and `ab select --apply` neither blocks on it nor rewrites it.

What enforces each key:

| Key | Mechanism | Proof |
| --- | --- | --- |
| `provider`, `model`, `reasoning`, `service_tier` | arguments of `threads.spawn` for the thread of the role, the Manager and the retro | test/profile-apply.test.ts reads them from the spawn call |
| `skills` | `bb.agents.configure` selects exactly these skills for the thread of the role; the host accepts only skills of the plugin manifest | test/profile-apply.test.ts reads `resolveAgentConfiguration` |
| `tools` | `bb.agents.configure` selects exactly these `orch_*` tools; besides that every tool checks its caller (`getActingManager`, `stepByThread`) | test/profile-apply.test.ts, test/restrictions.test.ts |
| `writes: true` | the scope guard checks the files of the worker against the `scope` of `plan.md` when it reports `ok` | test/scope-guard.test.ts |
| `writes: false` | the text of the role prompt only; nothing stops a write at run time | none |
| `selection` | read and shown in the Profiles tab; written by the A/B selection | test/profile-loader.test.ts |

Limits: the built-in tools of a provider (shell, editor) are not governed by a profile. A run reads the profiles from the snapshot taken when it started, so a later edit changes only new runs. After a plugin restart with broken profile files the retro thread starts without tools until the files are fixed. The load result carries a `fingerprint` (sha256 of every profile, role and this file) that identifies the exact set of roles.

## research

The scout investigates and writes `research.md`; the Manager then finishes the run as `done` or `blocked`.

## oneshot

scout, planner, worker, shipper, watcher. A small change without a review step; the worker may hand the plan back to the planner with `plan_invalid`. The shipper opens the pull request and the watcher follows it to merge (see Shipper, Watcher and the PR service).

## implement

scout, planner, worker, reviewer, shipper, watcher. The reviewer sends the worker back with `rework`; the watcher sends the worker back with PR feedback (see Shipper, Watcher and the PR service).

## bugfix

Same states and transitions as implement, kept as its own chain so bug fixes can diverge later.

## Manager

Input: `bb orchestrator start [--chain <id>] <TASK-KEY | EPIC-KEY | text>`. A key must exist in the tracker; free text creates a task (title is the first line, at most 80 characters, the whole text as description, status `backlog`) in the tracker project linked to the bb project of the launching thread; none or several linked projects refuse the start. An epic is a task that has sub-tasks; the mode is stored with the Manager.

- Own checkout: the Manager runs in its own worktree `orch-manager/<KEY>` (hold `user`, never removed automatically), created before the Manager thread starts. Run worktrees `orch/<KEY>` stay separate.
- Triage: without `--chain` the Manager chooses the chain; `orch_start_run` needs a non-empty `reason`, which is written to the `run_started` event and to a task comment `manager · triage · <chain>`. With `--chain` the chain is fixed for the task and every sub-task and `orch_start_run` refuses another one.
- Requirements: the Manager prompt ends with `## Requirements`, the description of the task read from the tracker at launch (`(no description)` when empty); decisions of an earlier grill sit in it under `## Decisions (grill)`. Text over 8000 characters is clipped from the middle (the first and the last 4000 characters and a `characters omitted` marker; the end keeps the decisions). `orch_next_task` returns `description` (clipped the same way) and `truncated` for the sub-task. `orch_get_task` reads the whole description of the Manager's own task, its epic or a sub-task of its epic, from the tracker at the call; it refuses other tasks and other threads. A replacing Manager (recovery) gets no `## Requirements` and reads `orch_get_task`.
- Grill: before a large task or a large sub-task the Manager asks the user with `matt-grilling` and `AskUserQuestion`, but a question the description or earlier decisions already settle is not asked again; if nothing is still open the task starts without a grill. The Manager then calls `orch_record_decisions` with the new answers, which appends `## Decisions (grill)` to the task description and comments. The brief of a sub-task has the decisions in `## Task` and a `## Epic` section with the epic.
- Epic: `orch_next_task` returns the first sub-task that is not closed (`done`, `in_review`, `canceled`), ordered by task number, with `activeRunId`. `orch_start_run` in epic mode accepts only that sub-task, refuses the epic itself and refuses while an earlier run of the Manager is active. A sub-task closes through `orch_finish done` (`research`) or the merge (chains with a watcher). A blocked run leaves its sub-task `backlog`, so the epic stops there and starting it again repeats that sub-task.
- Checkout control: at the start of every Manager tool call the plugin checks the Manager checkout. A change (`git status --porcelain` not empty, so edited, staged, deleted, renamed or untracked files; or `HEAD` or the branch differing from the start) records `manager_checkout_dirty`, blocks the active run (cause `manager`) and raises a Needs you card; without an active run the call is refused and one card is raised per distinct set of changes. If the check cannot run (no environment, no path, git error, an old Manager row without a checkout) the call is refused with `manager_check_failed`; the run stays active and the next call checks again. Ignored files, and changes made and reverted between two calls, are invisible.
- `--chain` is the manual override of triage; triage and the grill are decisions of the model, not of the plugin.

## Scope guard

When a role with `writes: true` (only the worker) reports `ok`, the plugin checks the worktree against the `scope` of `plan.md` before the report is accepted. `plan_invalid` and every other status skip the check.

- Base: the commit that was `HEAD` of the worktree when the run started. Committed, staged, unstaged and untracked changes since then are all counted; a rename or copy checks both paths, a deletion counts as a change.
- Scope format: the frontmatter key `scope` of `plan.md` is a non-empty list of picomatch globs relative to the repository root, without `./`, `/`, `!` or `..`. Write a directory as `dir/**`.
- Contract: `plan.md` is pinned by its sha256 when the planner reports `ok`. The planner report is refused until `scope` is valid. A worker that edits `plan.md` afterwards, or a missing or invalid scope, refuses the report (fail closed).
- Run files: `docs/orch/<KEY>/<artifact>` of every role of the run are never violations; any other path under `docs/orch` is checked like any other file.
- Ignored files: files ignored by `.gitignore` are invisible to git and to the guard on purpose; they never reach a commit or a pull request.
- Refusal: the report is not accepted. The tool returns the list of files, the step stays `running` and the same thread fixes the tree and reports again. Each refusal bumps the counter `<role>:scope` (separate from `<from>><to>` loops) and logs `scope_rejected`; the Manager hears nothing. The refusal after `max_rework` fails the step, logs `rework_limit`, blocks the run and raises a Needs you card.

## Shipper, Watcher and the PR service

Shipper:

- Verdict `ok`, `blocked` or `gate_failed`, fields `summary` and `pr_url`. With `ok`, `pr_url` must match `https://github.com/<owner>/<repo>/pull/<number>` exactly (no query, no trailing slash); otherwise the report is refused in the same thread, nothing is counted and the step stays `running`. The plugin checks only the format, it never asks GitHub. The string is stored in the run as given; a later ship must report the same URL (a different one is refused in the same thread), and the brief of a shipper that starts with a stored URL has a `## Pull request` section so it updates that pull request.
- `shipper -> watcher` is allowed only after `ok`; after `blocked` the Manager finishes the run as `blocked`.
- `shipper -> worker` is allowed only after `gate_failed` (see below).

Watcher (`long_lived: true`, one thread per pull request round):

- The watcher thread is idle between messages; an idle thread is not a failed step. A failed or missing thread still fails the step through the normal rework counter `watcher>watcher`, and the feedback that thread received is released for the next watcher.
- Verdict `fix` (needs `findings`, otherwise the report is refused in the same thread) or `stuck`. `fix` ends the thread; the Manager sends the run to the worker with `orch_transition worker` and a reason (loop `watcher>worker`, limited by `max_rework`), then the worker, shipper and a new watcher follow. `stuck` blocks the run with a Needs you card; the reason is the `summary`.
- Answers, declines and resolving threads are done by the watcher itself with `gh`; the plugin does not write to the pull request.
- Edges: `watcher -> worker` only after `fix`; `watcher -> done` stays in the graph, but `orch_finish done` from the watcher state is refused until the plugin has recorded the merge (`the PR is not merged yet`), and the Manager message after a watcher report never offers `done`.

PR service `orch-pr-watch`:

- Once a minute, for every active run in the state `watcher` with a stored `pr_url`, it calls `gh pr view <url> --json state,mergedAt,headRefOid,statusCheckRollup` and `gh api graphql` (review threads only). It reads and never writes; runs in any other state are not polled.
- New feedback is an unresolved review thread (key `thread:<id>`, sent once) or a failed check (`FAILURE`, `TIMED_OUT`, `STARTUP_FAILURE`, status `FAILURE`, `ERROR`; key `check:<name>@<head sha>`, sent once per head). New comments in an already delivered thread are not sent. All new items of one pass go to the running watcher thread in one message. Without a running watcher step nothing is sent or marked; the items go out when a watcher starts. A failed send marks nothing and is retried on the next pass. Delivered keys are kept in `orch_pr_feedback`, so a plugin restart does not resend them.
- A merged pull request: the plugin records `merged_at`, closes the running watcher step (`reported`, verdict `closed`), moves the task to `in_review`, finishes the run as `done` and tells the Manager. If the task update fails the run stays active and the next pass finishes it.
- A pull request closed without merge blocks the run (Needs you card).
- A `gh` error is logged once as the event `pr_poll_failed` and the run is left as it is.
- The watcher thread itself is not stopped when the run finishes; it stays idle.

## Local gate, PR text and fix-push budget

Local gate (tool `orch_gate`, shipper only):

- The shipper takes the gate command from the repository rules (`AGENTS.md`) and calls `orch_gate { command }`. The plugin runs it with `sh -c` in the run worktree and stores the result in `orch_gates` (state `running`, `green`, `red` or `lost`, the exit code and the last 8 KB of output). The result is bound to `HEAD`.
- A dirty tree (anything outside `docs/orch/<KEY>/`, untracked files included) has no gate. A green gate for the same `HEAD` and command is reused without running again. A call answers within about 50 seconds; a longer gate answers `running` and the shipper polls with `orch_gate` without `command`. A gate is killed after 30 minutes and is `red`. A plugin reload turns a `running` gate into `lost`, which is never green.
- A shipper `ok` is accepted only when the last gate on `HEAD` is `green`, the tree is clean and `HEAD` is pushed (the local push target ref equals `HEAD`); the check reads only local git. Otherwise the report is refused in the same thread, `report_invalid` is logged and the step stays `running`.
- `gate_failed` is accepted only when the last gate on `HEAD` is `red`. The shipper pushes nothing, writes the output into `ship.md` and the run goes back to the worker through the loop `shipper>worker` (limited by `max_rework`), never to the watcher.

PR text:

- The first shipper writes the title and body once. A shipper that has a `## Pull request` section only pushes: no `gh pr edit`, no change of the title or the body. The plugin never writes to the pull request; it records the event `pr_text_edited` once per changed title or body it sees while polling.

Fix-push budget:

- A fix push is an accepted shipper `ok` after the pull request was opened with a `HEAD` that differs from the previously pushed one. When `fix_push_budget` pushes are spent, `orch_transition worker` from the watcher is refused, the run is `blocked` with a Needs you card and the event `fix_budget_exhausted`. The Runs tab shows the counter.

## Retro
- `roles/retro.md` is not a chain role: it belongs to the retro thread that `bb orchestrator retro` starts (`/orchestrator-retro`). The thread gets the tools `orch_metrics`, `orch_run_case`, `orch_retro_file` and `orch_retro_verify`, no skills and no worker environment. Neither the Manager nor a chain role sees these tools.
- The retro thread never merges a pull request and writes nothing to a pull request; it files cards in the ORCH-RETRO epic. The orchestrator carries a card to a pull request with `/orchestrator ORCH-RETRO`, and the user merges.
- Run metrics group by `profile_version`, the version of this profile set at the start of the run, so a card can be checked against runs of a newer version. Definitions, the stand mark `bb orchestrator mark <run> --stand "<note>"` and the card format are in the README, section "Retro and ORCH-RETRO".
