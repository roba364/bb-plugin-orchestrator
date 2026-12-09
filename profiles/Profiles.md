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
    transitions:
      scout: [planner, blocked]
      planner: [worker, blocked]
      worker: [shipper, { to: planner, when: { status: plan_invalid } }, blocked]
      shipper: [{ to: watcher, when: { status: ok } }, blocked]
      watcher: [done, { to: worker, when: { status: fix } }, blocked]
  implement:
    initial: scout
    states: [scout, planner, worker, reviewer, shipper, watcher, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    transitions:
      scout: [planner, blocked]
      planner: [worker, blocked]
      worker: [reviewer, { to: planner, when: { status: plan_invalid } }, blocked]
      reviewer: [shipper, worker, blocked]
      shipper: [{ to: watcher, when: { status: ok } }, blocked]
      watcher: [done, { to: worker, when: { status: fix } }, blocked]
  bugfix:
    initial: scout
    states: [scout, planner, worker, reviewer, shipper, watcher, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    transitions:
      scout: [planner, blocked]
      planner: [worker, blocked]
      worker: [reviewer, { to: planner, when: { status: plan_invalid } }, blocked]
      reviewer: [shipper, worker, blocked]
      shipper: [{ to: watcher, when: { status: ok } }, blocked]
      watcher: [done, { to: worker, when: { status: fix } }, blocked]
---

# Profiles

Roles live in `roles/<id>.md`: YAML frontmatter plus the role prompt as the body.

Role frontmatter:

- `provider`, `model`, `reasoning` (`low`, `medium`, `high`): required.
- `skills`: list of skill ids, default empty.
- `writes`: whether the role may change source files, default `false`.
- `long_lived`: the role's thread stays idle between messages and is not failed when it goes idle without a report; default `false`. Only the watcher sets it.
- `artifact`: file the role writes under `docs/orch/<KEY>/`; required for roles used in a chain.
- `verdict`: `status` lists allowed statuses; `fields` maps a field name to `{ type, required }` where `type` is `string`, `number`, `boolean` or `string[]`. A required string `summary` is mandatory.

Chains are declared in the frontmatter of this file:

- `initial`: first state, which is also a role id.
- `states` and `terminals`: every non-terminal state is a role file; terminals come last in `states`.
- `transitions`: allowed next states for each state. An entry is a state id or `{ to: <state>, when: { status: <status> } }`; `when` allows the transition only after the role of the source state reported that verdict status, and the status must be one the role can report. A target may appear once per source state.
- `max_rework`: how many times one loop may be redone; required.

Transition rules:

- A transition to a state that stands earlier in `states` than the current one is a back edge and counts as a rework. Each back edge `<from>><to>` is its own loop with its own counter; the run is blocked when a loop would pass `max_rework`.
- `blocked` is listed under every non-terminal state; `done` only where the chain may end.
- A role must report before the run moves on, and a role cannot be skipped.

The profile version of a run is the git commit of this repository when the run starts.

## research

The scout investigates and writes `research.md`; the Manager then finishes the run as `done` or `blocked`.

## oneshot

scout, planner, worker, shipper, watcher. A small change without a review step; the worker may hand the plan back to the planner with `plan_invalid`.

## implement

scout, planner, worker, reviewer, shipper, watcher. The reviewer sends the worker back with `rework`; the watcher sends the worker back with PR feedback.

## bugfix

Same states and transitions as implement, kept as its own chain so bug fixes can diverge later.

## Scope guard

When a role with `writes: true` (only the worker) reports `ok`, the plugin checks the worktree against the `scope` of `plan.md` before the report is accepted. `plan_invalid` and every other status skip the check.

- Base: the commit that was `HEAD` of the worktree when the run started. Committed, staged, unstaged and untracked changes since then are all counted; a rename or copy checks both paths, a deletion counts as a change.
- Scope format: the frontmatter key `scope` of `plan.md` is a non-empty list of picomatch globs relative to the repository root, without `./`, `/`, `!` or `..`. Write a directory as `dir/**`.
- Contract: `plan.md` is pinned by its sha256 when the planner reports `ok`. The planner report is refused until `scope` is valid. A worker that edits `plan.md` afterwards, or a missing or invalid scope, refuses the report (fail closed).
- Run files: `docs/orch/<KEY>/<artifact>` of every role of the run are never violations; any other path under `docs/orch` is checked like any other file.
- Ignored files: files ignored by `.gitignore` are invisible to git and to the guard on purpose; they never reach a commit or a pull request.
- Refusal: the report is not accepted. The tool returns the list of files, the step stays `running` and the same thread fixes the tree and reports again. Each refusal bumps the counter `<role>:scope` (separate from `<from>><to>` loops) and logs `scope_rejected`; the Manager hears nothing. The refusal after `max_rework` fails the step, logs `rework_limit`, blocks the run and raises a Needs you card.

The shipper and the watcher are stubs until ORCH-6: they push nothing and open no pull request.
