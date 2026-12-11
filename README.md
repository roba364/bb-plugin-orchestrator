# bb-plugin-orchestrator

![Board](docs/screenshots/board.png)

Orchestrator is a fork of Command Center with a work board, a **Needs you**
lane for questions, and an **In review** lane for sign-off. The fork removes
Chief and dispatches requests directly to worker threads.

The board runs Queue → In progress → In review → Done, with a derived Needs you
lane. Moving a card into **Done is deliberately manual** — signing work off is
the Captain's call, so agents park finished work in In review with
`bb orchestrator ready <id>` (or by setting the task to `in_review`) and stop there.
A review request (`bb orchestrator review …`) lands in In review too, since "look at
this PR" and "read this doc" are sign-off, not a decision blocking an agent.

Two lanes run in opposite directions through the board:

- **Needs you** — questions, review requests and FYIs that agents raised with
  `bb orchestrator ask` / `bb orchestrator review`. These are lightweight
  notifications, not a form: there's nothing to pick or type on the card
  itself — open the thread and reply there, same as any other conversation,
  then dismiss the card once it's handled.
- **Queue** — requests you can dispatch to a worker thread.

## Default project

The composer's project picker starts on the `defaultProject` setting
(`bb plugin config orchestrator set defaultProject <id>`) instead of an
empty "pick automatically" placeholder. Picking a different project for one
request does not change the setting — it only affects that request.

## Harness and model

The composer carries two selectors: which **harness** (provider) the work runs
on, and which **model** of that harness. Both are optional — leaving them at
"Default harness" lets BB choose as it always has.

The selector *is* the default: whatever is showing is what the next request runs
on, and changing it is remembered (in plugin kv, not a setting, because the
harness list is discovered from the host and a `select` setting needs static
options). Switching harness clears the model, since a model belongs to one
harness.

Dispatch uses the request’s saved harness and model. Waking a task uses its
card’s saved choice when available and otherwise uses the remembered default.

Discovery comes from `providers.list()` plus `providers.models({ providerId })`
per provider, cached for a minute because each is a host round trip.

## The reading view

Clicking a card's title opens it at `…/inbox/<cardId>` — a document, not a modal:
deep-linkable, browser-back returns to the board, and on a phone it is a page.

**Everything starts collapsed.** A card can carry 90,000 characters across two
dozen updates, so the page opens as a scannable table of contents — request,
outcome, each update with its author, time, size and first line — and you expand
what you came for. Expanding renders full Markdown: headings, tables, code.

Artifacts sit at the top: pull requests come from the tracker, and
everything else is mined out of the prose the card already carries, because
that is where agents actually leave links. Confluence links are named by their
page title, draft state or space rather than all reading "Confluence page".

A question card's own buttons (open the thread or link, dismiss, snooze) work
straight from the board tile; the title opens the reading view for everything
else.

## Archiving

Every card has an archive control (the tile's hover icon, or the button in the
reading view). The card record itself is **local to this plugin** — it never
rewrites a BB task's status — and reversible from `Archived` at the foot of the
board.

Archiving a card also archives the workers Orchestrator started for that card.
Waking a card archives its previous Orchestrator workers after starting the
replacement. For cards linked to a task, both actions archive only workers
still attached to that task in the tracker. BB handles worktree cleanup through
its normal archive process.

The card still archives if some threads fail to archive. A toast names those threads.

Archiving a **question** dismisses it so the asking thread can continue.

## Shortcuts

| Keys | Does |
| --- | --- |
| `⌥V` | Start / stop voice capture |
| `⌥D` | Toggle the detail box and focus it |
| `⇧Enter` | (in the title) open the detail box |
| `Enter` | Queue the request |
| `⌘Enter` | Dispatch (works from the detail box too) |
| `Esc` | (in the detail box) back to the title |

BB's keyboard settings only accept BB's own built-in commands, so a plugin
cannot register there. The two plugin-owned shortcuts are settings instead:

```
bb plugin config orchestrator set detailShortcut "mod+shift+d"
bb plugin config orchestrator set voiceShortcut "alt+space"
```

Accepted form is `modifier+…+key`, using `alt`/`opt`, `shift`, `ctrl`,
`cmd`/`meta`, or `mod` (⌘ on Apple, Ctrl elsewhere), plus a letter, digit, or
named key (`space`, `enter`, `slash`, …). At least one modifier is required so a
binding cannot fire while you type. Matching is by physical key, so ⌥-combos
work despite macOS emitting `∂`/`√` for them.

## Sidebar badge

The Orchestrator row in the app sidebar carries a count of what is waiting on
you. BB has no API for this — `navPanel` takes no badge and the host renders
plugin rows without one — so `nav-badge.ts` is a **content script**: page code
that finds the row and appends a span. It runs while any bb window is open, not
only while the panel is in view.

Two consequences are handled in that file rather than assumed away: the row is
React-owned, so every poll re-asserts the badge instead of trusting it survived a
re-render; and matching the row by its label has to strip a trailing number,
because otherwise our own digits stop it matching next time. It reads one cheap
`attention` rpc (a single `COUNT`), never the board.

## Notifications

macOS banners when something needs you or a card moves. bb has no native OS
notifications, so this plugin sends them itself.

```
bb plugin config orchestrator set notify important
bb orchestrator notify-test
bb plugin config orchestrator set notifySound true
```

Notifications are off by default. `important` notifies when a card reaches
**In review**, **Needs you**, or **Done**. `all` adds other lane changes.

The banner names the card, not the message inside it — a new question used to
fire an immediate notification carrying the full question text, on top of the
lane-change one that follows moments later when it lands in Needs you. Same
event, twice, and the second one was already the more readable of the two: the
card renders it properly, a notification banner just truncates it. One
notification per status change now; open the card for the rest.

Two deliberate choices. It runs in the **backend**, not the panel, because on
macOS bb keeps running with its window closed — a frontend notifier would go
quiet exactly when you are working elsewhere. And the first sweep after install
only *records* state, so adopting an existing board does not fire a banner per
card. More than four changes in one sweep collapse into a single summary.

Sent via `osascript`, so macOS attributes them to **Script Editor** — if nothing
appears, allow it under System Settings → Notifications.

## Voice

Speak instead of typing when composing a request. `⌥V` toggles the mic
anywhere in the panel, or click the mic on the composer.

Voice always fills the form and stops — it never queues, dispatches or answers
on its own, because acting on a mishearing is worse than one extra tap.

A spoken request may carry its own metadata:

```
"bump the MCP SDK to 2.1, high priority, dispatch"
"in mcp micros, fix the cloudId fallback, urgent"
"look into the memory leak, details: only after a long session"
"queue up a task to review the PR backlog"
```

Modifiers are recognised only at the edges of what you said, so
"fix the urgent care banner" stays a title and does not become urgent.
Recognised: `urgent`, `high/low priority`, `in <project>`, `dispatch` /
`send to chief`.

Saying `details`, `context`, `notes` or `background` splits everything after it
into the detail box — with or without the punctuation dictation may not produce.
Because an unpunctuated split is ambiguous, it only happens when what follows is
a clause of its own (four words or more) and the marker is not part of a noun
phrase, so "update the notes page for the new API" stays one title.

Question cards have no mic of their own — there's nothing to dictate an
answer into. Reply in the thread's chat instead, by voice or otherwise,
however you'd normally talk to that agent.

Check the request-composing grammar without a microphone:

```
bb orchestrator voice-parse "bump the SDK, high priority, dispatch"
```

Voice needs transcription configured on the server
(`voiceTranscriptionEnabled`); the mics hide themselves and the panel explains
why when it is not.

## CLI

```
bb orchestrator ask --task "Release 2.4" --question "Ship now or wait?" \
  --asked-by "worker: release"
bb orchestrator review --task "ENG-42" --question "Skim the approach?" --thread thr_x
bb orchestrator list [--all]
bb orchestrator wait <id>
bb orchestrator snooze <id> --hours 4

bb orchestrator add "<title>" [--body … --project … --priority … --urgent]
bb orchestrator queue [--all]
bb orchestrator ack <id> --task-key ABC-12
bb orchestrator close <id> --outcome "Shipped in PR #412"
```

## Dispatch

`bb orchestrator dispatch <id>` starts a worker in the request’s project.
`directWorktree` is on by default and gives dispatched workers their own worktree.

## Data

The plugin stores questions, queued requests, and board state in SQLite at
`<dataDir>/plugins/orchestrator/data.db`. Once the plugin is installed, append
new migrations at the end of the list.

## Layout

- `server.ts` / `app.tsx` — board, queue, questions, voice, CLI, and nav panel.
- `lib/`, `hooks/` — pure logic (voice grammar, shortcut parsing, artifact
  extraction, stall detection) and React hooks, both unit-testable without a
  server.
- `card-parts.tsx` — the notification card (open thread/link, snooze, dismiss)
  shared by the board and the reading view.
- `tracker/` — the forked task tracker (server, CLI, UI) and its vendored shared UI.
- `test/` — plugin activation, board and tracker behavior through the SDK testing host.

## Role profiles

What a role runs on lives in `profiles/<role>.yaml` (provider, model, reasoning, optional `service_tier`, skills, tools, `writes`, `selection`); its prompt and contract (`artifact`, `verdict`, `long_lived`) stay in `roles/<role>.md`. The loader refuses a role without every field. The profile is applied to the real thread: `threads.spawn` gets the provider, model, reasoning and tier, and `bb.agents.configure` gives the thread exactly the listed skills and tools. `selection` is `pending` until a model is chosen by A/B tests, `selected` or `tie` after `ab select --apply`, and `excluded` (with a `reason`) for a role that is not measured, such as the shipper and the watcher, which have no push access to the scratch repository. The format, the table of what enforces each key and the limits are in `profiles/Profiles.md`, section Role profiles.

## A/B stand

The stand picks the model of each role from measurements, not by assignment. Everything is in `eval/` and `engine/ab/`; the live runs are done by hand, in this order.

```
bb orchestrator ab prepare <sandbox-dir>                       # commit eval/ort/base on ab/base
bb orchestrator ab run <role> <candidate> [--case <id>] [--repeat <n>] [--approved-extra]
bb orchestrator ab collect <run id | retro id> [--observation <file>]
bb orchestrator ab grade <run id> [--regrade]                  # planner and reviewer only; --regrade: another grade of a calibration run, the first decides
bb orchestrator ab freeze                                      # commit eval/freeze.json; run once, before the control runs
bb orchestrator ab report [--role <role>]                      # eval/results/<role>.md
bb orchestrator ab select [--role <role>] [--apply]            # --apply writes provider/model/reasoning/service_tier and selection into profiles/<role>.yaml; excluded roles are skipped and listed
```

- **Cases.** `eval/ort/` is a small JS library with three tasks: `k1` and `k2` calibrate the rubric and the script, `control` is measured after the freeze. `ab run` refuses `control` before the freeze and a calibration case after it. Hidden checks live in `eval/ort/hidden/<case>/` and are not in the role's checkout; reading them fails the measurement (`peeked`).
- **Snapshot.** A role starts from frozen inputs (`eval/ort/frozen/<case>/`, committed on top of the same base tree with a fixed date, so every candidate of a case sees the same base SHA and the same brief). The run uses the chain `ab-<role>`, is marked as a stand event and closes after the report. The Manager is measured as a whole run on `ab-manager` (scout, planner, worker, reviewer; no shipper, watcher or PR); the other roles use the base profile. The retro runs on seeded stand runs and has no tool that files cards.
- **Candidates.** `eval/candidates.yaml` lists the 19 candidates, two runs each. Changing the model and the route at once is refused. A candidate may carry `route: { tools, skills }`.
- **Result record.** `eval/results/<role>/<candidate>/<case>-r<n>.json`: snapshot fingerprint, input revision, provider/model/reasoning/tier, quality, reworks, time, usage with its source, cost with its source (`unknown`, never `0`), interventions, `peeked`, freeze commit.
- **Cost.** `eval/prices.yaml` holds USD per Mtok (source: third-party aggregators, 2026-12-10). A model without an entry, or a tier without its own entry (`gpt-6-luna@fast`), costs `unknown`. Tokens are billed additively (input, cached, output); every model in `eval/prices.yaml` has its own cached rate (USD per Mtok: 0.20 for claude-opus-5-5, claude-sonnet-5-5 and gpt-6.2-sol (for gpt-6.2-sol the upper bound of the 0.10-0.20 range); 0.01 for claude-haiku-5-5 and gpt-6-luna); a model without a cached rate bills cached tokens at the input rate (`price_table_cached_at_input_rate`). Long-prompt surcharges are not applied.
- **Rule.** Accepted in every run and no intervention, then fewer reworks, then time, then cost. Time or cost within 20% counts as equal: the cheaper candidate is chosen and no winner is declared (`tie`). A candidate accepted in one run of two is `unstable`; an unknown cost where it matters gives `needs_cost`.
- **Extra runs.** A repeat above the planned two needs `--approved-extra` (only after the user agreed): at most one per candidate and eight in total.
- **Grader.** `gpt-6.2-sol` in its own thread, with the rubric (`eval/rubric/`) and the artifact stripped of model, provider and candidate names; only that thread has `orch_ab_grade`.
- **Freeze.** `eval/freeze.json` holds the hashes of the rubric, the cases, the candidates, `engine/ab/select.ts`, `engine/ab/evaluate.ts` and the prices; `ab run` refuses a control measurement if any of them changed after the freeze commit. Metrics and the rubric are described in `eval/README.md`.

## Profiles tab

The **Profiles** panel (`/plugins/orchestrator/profiles`) is read-only. It shows
every role (provider, model, reasoning, service tier, tools, skills, writes, selection, verdict, body), and every
chain with its transitions, `when` conditions, rework limit and a Mermaid diagram
where rework edges are dashed. All of it comes from the `orchGetProfiles` RPC,
which reads the current files through the same loader the engine uses. While the
files are broken the tab shows the load errors, new runs are refused, and runs in
flight continue on the profile version they started with. The tab refreshes on
open and with the Refresh button.

## Runs tab

The **Runs** panel (`/plugins/orchestrator/runs`) only reads runs; its one action is
**Retry** on a stuck run (see Manager delivery and recovery). The list shows the
100 latest runs, newest first: task, chain, state, status, rework count and
tokens. A run opens at `/plugins/orchestrator/runs/<runId>` as a timeline with one
row per step (thread link, role settings, time, tokens, verdict, rework reason,
artifact) plus reworks, the pull request link and the manager thread link.

- **Data:** `orchListRuns`, `orchGetRun` and `orchGetArtifact` (the artifact text
  is fetched on demand).
- **Attempts:** a step is one role thread, so a repeated role is a separate row
  with its own time, verdict and artifact. Since this version `orch_report` keeps
  a snapshot of the artifact text in the database (`artifact_text`,
  `artifact_sha256`), so an earlier `work.md` stays readable after the file is
  overwritten. Steps closed by the engine and runs from before this version have
  no snapshot: the card says that earlier attempts are not preserved.
- **Tokens:** read from the role thread's `thread/tokenUsage/updated` event
  (`bb.sdk.threads.events.list`, field `tokenUsage.total`, the lifetime total of
  the thread) after `thread.idle`/`thread.failed` and by the reconcile service.
  The unit is the role thread, i.e. one attempt. Three numbers are kept:
  uncached input, cached input and output (`orch_steps.input_tokens`,
  `cached_input_tokens`, `output_tokens`, `usage_at`). The value is replaced, not
  added, so a redelivered event changes nothing. `unknown` means no value was
  received; a real zero is shown as 0. With partial data the run shows
  `N of M steps`. Retro and model comparison read the same columns through
  `sumUsage` (`engine/usage.ts`) and the step `settings` (provider, model,
  reasoning from the run's profile snapshot); no cost is computed.
- **Live updates:** every journal event is published once on the `orch-runs`
  realtime channel as `{ runId, eventId, kind }`. The channel is a hint only: the
  panel re-reads the saved journal over RPC, ignores an `eventId` it has already
  seen, and catches up after a reconnect or when the card is opened again.
- **Bundle check:** `npm run check:bundle` (after `bb plugin build .`) fails when a
  chunk name does not match `^chunks/[A-Za-z0-9_-]+\.js$`, which the host rejects.

## Manager delivery and recovery

The engine keeps a run moving when the Manager cannot be reached or is lost.

- **Handoff delivery:** `orch_report` stores the report and the intent to tell the
  Manager in one transaction. The message (`[orchestrator] <key> · <role> reported
  ...` or `... ended without a report ...`) is rebuilt from the stored verdict, so
  a reload loses nothing. A failed send is retried by the `orch-sweep` schedule
  (every minute) after 1, 2, 5 and 15 minutes (`HANDOFF_BACKOFF_MS`), at most 5
  attempts (`MAX_HANDOFF_ATTEMPTS`). A message is dropped as superseded when the run
  has already moved on (another state, a newer step or a running role). The task
  comment of a report is written once and never repeated by a redelivery.
- **Spawn window:** `orch_spawn_role` writes a spawn intent (`orch_spawns`, one
  pending per run) and seeds `pluginMetadata.spawnId` before `threads.spawn`. A
  `thread.failed` / `thread.idle` event that arrives before the call returns is
  matched to the intent by `spawnId` and settles the attempt as usual. If the
  answer is lost (a reload, a thrown call), the sweep and a repeated command look
  the thread up among the Manager's children by `spawnId`: one thread is adopted,
  none frees the run for a retry, several block the run for review.
- **Manager loss:** an active run without a running role whose Manager thread has
  been in `error` for `MANAGER_GRACE_MS` (120 s) gets a new Manager thread in the
  same checkout, with a recovery brief; the run keeps its id and the old Manager
  is cut off by `manager_thread_id`. At most `MAX_MANAGER_RECOVERIES` (2)
  replacements; a failed spawn counts. Recovery is held (nothing is replaced) for a
  running role, a user stop, a pending question, a Manager that is not in `error`
  and any state the engine cannot read.
- **Owner action:** when the engine cannot go on, the run card shows a banner with
  the reason and one **Retry** button, the run list shows `needs you`, and one
  Needs you card is raised (`delivery_stalled`, `manager_lost`, `manager_idle`
  after `MANAGER_IDLE_GRACE_MS`, 10 min). Retry calls `orchResumeRun`, which resets
  the retry and replacement counters, clears the banner and sweeps the run.
- **Constants:** the limits above are engine constants, not profile settings.

## Run identity

A run and its Manager are bound to the stable `task_id` of the tracker task, not
to its key. `task_key` stays the key at the start of the run and keeps naming the
artifact path (`docs/orch/<key>/…`), the worktree (`orch/<key>`) and the labels, so
a task that moves to another tracker project or whose project prefix is renamed
neither changes the checkout of the run nor sends a granted role to another one.

- **One active run per task:** `orch_start_run` and `bb orchestrator start` find the
  task by the old or the new key and refuse with the id, state and Manager of the
  active run (`already has an active run`); `bb orchestrator start` creates no
  Manager thread or checkout in that case. A partial unique index on
  `orch_runs (task_id)` for active runs backs the in-process reservation. A new run
  starts once the earlier one is `done` or `blocked`.
- **Work by id:** role comments, the `in_review` status, the block comment and the
  PR-merge comment go to the task by its id, so they survive a move or a prefix
  rename. The Manager is matched with the task, and with the sub-tasks of its epic,
  by id too.
- **Task deleted:** `orch_spawn_role` and `orch_finish done` refuse and say that
  the task no longer exists; `orch_finish blocked` still works and records
  `task_missing`; a role report is accepted with a problem note; a merged PR
  finishes the run `done` with `task_missing`.
- **Old rows:** at startup `task_id` is backfilled from the task key or its alias.
  Rows whose task is gone keep `task_id` NULL and are matched by `task_key`. Of two
  active runs of one task the older gets the id, the other gets
  `task_identity_conflict` and is left running.

## Merge-ready notice

While a run waits in `watcher`, the `orch-pr-watch` service (every minute) tells
the owner when the pull request is ready for their merge. The plugin never merges,
enables auto-merge, requests reviewers or reruns checks.

- **Ready means every signal agrees:** `gh pr view` reports an open, non-draft PR
  with `mergeable` `MERGEABLE`, `mergeStateStatus` `CLEAN` or `HAS_HOOKS` (GitHub
  folds repository rules, required checks and branch freshness into it),
  `reviewDecision` `APPROVED` or none, every entry of `statusCheckRollup` finished
  green, no unresolved review thread, and no pending watcher `fix` report. An empty
  check list is a known answer ("no checks") and counts as ready with `CLEAN`.
- **Not ready beats unknown:** any blocking signal (draft, conflicts, `BLOCKED`,
  `BEHIND`, `UNSTABLE`, requested changes, a failed or running check, an open
  thread) means not ready. A missing field, `UNKNOWN`, an unrecognised value or a
  failed `gh` call is unknown, and unknown is never ready. One green check alone
  proves nothing.
- **Confirmation:** two consecutive passes on the same head (`orch_pr_ready`,
  `candidate` then `notified`) are needed, because GitHub computes the merge state
  lazily and registers checks after a push. The state lives in the database, so a
  repeated poll or a reload never repeats the notice.
- **The notice:** one Needs you card (`Run <id> of <task>: PR is ready for your
  merge: <url>. Action: review and merge it`) and the usual macOS push of the
  `needs_you` lane. Answering or dismissing the card does not message the Manager.
  The notice does not finish the run, start the next sub-task or touch the task
  status; the run continues by itself after the merge.
- **Withdrawal:** a new head, a draft flip, a failing check, a new open thread, a
  pending watcher fix, a closed or merged PR, or a run that left `watcher` withdraws
  the card (event `pr_ready_retracted`). The next confirmed readiness raises a new
  one. An undefined reading keeps the state it had.
- **Events:** `pr_ready_notified`, `pr_ready_notify_failed` (the card insert is
  retried on the next pass), `pr_ready_retracted`.

## Tracker

The plugin carries its own task and epic tracker, forked from the official BB
Tasks plugin (`get-bb/bb`, `plugins/tasks`, MIT). It is a separate store from
BB's builtin Tasks: tasks created here live in this plugin's database and do not
appear in `bb tasks`, and the other way round. The board reads task keys,
comments, threads and pull requests from this tracker.

```
bb orchestrator task project create --name "Orchestrator" --prefix OR
bb orchestrator task create --project OR --title "…" [--parent <key>]
bb orchestrator task update <key> --status in_progress
bb orchestrator task comment <key> --body "…"
bb orchestrator task attach <key> --thread $BB_THREAD_ID
bb orchestrator task show <key> --json
bb orchestrator task --help
```

The tracker starts empty: create a project before the first task. Its UI is the
**Tracker** panel next to the board. The tracker's mention provider, thread tab
and message directive are not registered, so they do not duplicate the builtin
Tasks ones.

The forked code lives in `tracker/`. It is MIT-licensed, see
[`tracker/LICENSE`](tracker/LICENSE) (Copyright (c) 2026 Michael Yong); the
upstream commit, copied paths and local patches are in
[`tracker/UPSTREAM.md`](tracker/UPSTREAM.md).

## Local gate, PR text and fix-push budget

These rules cut the CI spend of pull requests that a run drives.

- **Local gate.** The shipper reads the check command from the repository rules (`AGENTS.md`, for example `~/.codex/shared/bin/heavy pnpm check`) and runs it through the tool `orch_gate`. The plugin runs the command with `sh -c` in the run worktree and stores the result per `HEAD` in `orch_gates` (state `running`, `green`, `red` or `lost`, exit code, the last 8 KB of output). A dirty tree (outside `docs/orch/<KEY>/`) has no gate; a green gate for the same `HEAD` and command is reused. A call answers within about 50 seconds; a longer gate answers `running` and the shipper polls with `orch_gate` without a command. A gate is killed after 30 minutes and is `red`; if a descendant outside the process group keeps the output open, the gate is closed as `red` (tail `timeout`) half a second after the kill. A plugin reload turns a running gate into `lost`, which never counts as green.
- **One command per run.** The command of the first gate of a run that reached a real verdict (`green`, or `red` with an exit code other than 126 and 127; a timeout, a lost gate or a command that was not found fixes nothing) is fixed; `orch_gate` refuses another command with a message that names the fixed one, and an `ok` report needs a green gate of that command on `HEAD`.
- **What the engine accepts.** A shipper `ok` is accepted only when the last gate on `HEAD` is green, the tree is clean and `HEAD` is pushed (the local push target ref equals `HEAD`; only local git is read, never GitHub). A red gate is reported as `gate_failed`: nothing is pushed and the run goes back to the worker through `shipper>worker` (limited by `max_rework`), never to the watcher.
- **What it cannot do.** The plugin cannot forbid a `git push` or a `gh pr edit` in the shipper shell. It refuses the report that follows, so the run does not reach the watcher without a green gate on the pushed `HEAD`. A second push inside one round is not forbidden either: the engine does not count it (the budget counts only the accepted `ok` report) and refuses the repeated report with `step already reported`. The role rules and the brief tell the shipper to push only after a green gate.
- **PR text once.** The first shipper writes the title and body. A shipper that updates the pull request only pushes (no `gh pr edit`, no change of the title or the body). The plugin never writes to the pull request; while polling it records the event `pr_text_edited` once for every change of the title or body it sees.
- **Fix-push budget.** The chain key `fix_push_budget` in `profiles/Profiles.md` (3 in `oneshot`, `implement` and `bugfix`; optional, an integer of at least 1) limits the pushes into an open pull request. The first accepted `ok` opens the pull request; every later accepted `ok` with a new `HEAD` is a fix push. When the budget is spent, `orch_transition worker` from the watcher is refused, the run is blocked with a Needs you card and the event `fix_budget_exhausted`. The key is part of the profile version of the run. The Runs tab shows the last gate and `Fix pushes: n of N`.
- **Not covered by tests.** A real LLM shipper obeying the rules, a real `pnpm check` and a real GitHub pull request are checked by hand (ORCH-11 checklist).

## Retro and ORCH-RETRO

`/orchestrator-retro` starts a retro thread (`bb orchestrator retro [--runs <id,id> | --task <KEY> | --period <days>] [question]`, the role is `roles/retro.md`). The thread reads the metrics and the transcripts of problem steps (`bb thread log`), and files improvement cards in the ORCH-RETRO epic. The orchestrator carries a card to a pull request in its own repo through `/orchestrator ORCH-RETRO`; the user merges. The retro thread and the engine never merge and never write to a pull request.

**Tools (retro thread only; an ordinary thread, the Manager and the roles do not see them).**

- `orch_metrics`: runs by `orch_runs.created_at` in `[from, to)` (default: the last 30 days). Per role: `observations` (steps that are not running), `reworkShare` = `reworkSteps / observations` (`null` without observations), `rejectedReports` (a rejected report in the same attempt), `backEdgeThreads` (a new thread started by a back edge), `rejectedTransitions` (refused `orch_transition`), `stepsWithoutReport`, model time (`computeMs`: mean, median, n; waiting of a person, handoffs and the watcher's wait for CI or merge are not counted), `usage` (`null` is unknown, never zero), `lowSample` under 3 observations. `ranking` orders roles by `reworkShare`, then `observations`, then the name; the tops by time, steps without a report and rejected transitions stay separate. Per task: `requestToReady`, `readyToMerge`, `requestToMerge` (the request is captured before triage, so grill and the checkout are included; an epic has one request and a result for each sub-task; research has `requestToAnswer`), and `timeToMerge` from `run.created_at` to `run.merged_at`; a missing end point gives `null`, never `0`. `groupBy: "profile_version"` splits by profile version. `prs` has `pushes` per run (the accepted ship reports) and the CI runs of the pull request (`failedShare`, `cancelledShare` of the completed runs, pooled over the window; a run without a snapshot is listed in `ciUnknownRuns`). `cards` lists the retro cards and `pendingChecks` the cards in review or done that still wait for a check, with their comparable runs and the original value next to the new one.
- `orch_run_case`: one run with its task, attempts (step and thread ids), versions (profile, `base_sha`, `pushed_head`), acceptance criteria, reviewer verdict, gate, CI, evidence, timing and `outcome`: `success`, `blocked`, `acceptance_unverified` (done with criteria but no reviewer ok, no green gate on the pushed head and no CI success) or `stand_event`. Old runs show `gaps`.
- `orch_retro_file`: files a card (observation with a link, presumed cause, alternatives, one changed variable, baseline, target metric `{ role, metric }`, quality guard, control example, next comparable run) under a `dedupKey` of the form `<role>:<mechanism>`. An open card (any status except `done` and `canceled`) with the same key gets a `Retro · new case` comment instead of a new task; the same run never adds a second case (`duplicate_case`). `{ runId, outcome: "no_finding", note }` records a result without a card. Calls with one key are serialised, so concurrent calls leave one epic and one open card.
- `orch_retro_verify`: records `confirmed`, `worsened` or `insufficient_data` with the run ids, the decision (`keep`, `revert`, `iterate`) and the evidence, as a comment on the card. `confirmed` and `worsened` need a run created after the card on another profile version; a merge alone confirms nothing. The same run set is `already_recorded`. A card is never closed by the engine; `insufficient_data` keeps it in `pendingChecks`.

**The epic.** The canonical epic is the top-level task titled `ORCH-RETRO`. The engine keeps a stable link to its task id (a prefix rename does not create a second epic), takes an existing one (several without a stored link: refused with their keys) and creates it once, in the tracker project linked to the bb project of the retro thread, when there is none. Cards are written there even when the analysed tasks belong to an application project. A hand-made pilot card has no `Dedup key` line and is not an automatic record.

**Stand events.** `bb orchestrator mark <run id | task key> --stand "<what was done on purpose>"` marks a run whose failure was caused on purpose; it is left out of the ranking unless `includeStand` is set. The agents have no tool for this mark. Without a mark a case is an ordinary one.

**Story 47.** `/orchestrator ORCH-RETRO` (any case, spaces around) starts a Manager on the canonical epic in epic mode and never creates a task; without the epic or without cards it is refused (`no ORCH-RETRO epic yet: run /orchestrator-retro first`). The actual key of the epic works the same way.

**Comparable runs.** Any run created after the card on another profile version counts as comparable (same chain as the card's cases, and the target role present). The moment the change was merged is not recorded, so a run that started before the merge but after the card can count.

**Not covered by tests.** The quality of the hypotheses, the choice of problem runs, reading the transcripts and obeying the no-merge rule are model behaviour; a real `gh run list` and a live card to PR to merge to check chain are checked by hand (ORCH-11 checklist).

## Develop

```
npm ci
~/.codex/shared/bin/heavy npm test
~/.codex/shared/bin/heavy npm run typecheck
```

`components/ui/` is vendored shadcn source you own; add more with
`npx shadcn add @bb/select`. React, the radix portal primitives and `sonner` are
provided by the BB app at runtime and never bundled.

`types/bb-plugin-sdk.d.ts` is the full BB plugin API as readable declarations —
open it for exact signatures rather than guessing. BB source:
<https://github.com/get-bb/bb>.
