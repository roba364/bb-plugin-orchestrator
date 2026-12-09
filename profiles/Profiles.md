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
      shipper: [watcher, blocked]
      watcher: [done, worker, blocked]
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
      shipper: [watcher, blocked]
      watcher: [done, worker, blocked]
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
      shipper: [watcher, blocked]
      watcher: [done, worker, blocked]
---

# Profiles

Roles live in `roles/<id>.md`: YAML frontmatter plus the role prompt as the body.

Role frontmatter:

- `provider`, `model`, `reasoning` (`low`, `medium`, `high`): required.
- `skills`: list of skill ids, default empty.
- `writes`: whether the role may change source files, default `false`.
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

The shipper and the watcher are stubs until ORCH-6: they push nothing and open no pull request.
