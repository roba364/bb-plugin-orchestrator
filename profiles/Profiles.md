---
chains:
  research:
    initial: scout
    states: [scout, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    transitions:
      scout: [done, blocked]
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
- `states` and `terminals`: every non-terminal state is a role file.
- `transitions`: allowed next states for each state.
- `max_rework`: how many times a state may be redone; required.

The profile version of a run is the git commit of this repository when the run starts.

## research

The scout investigates and writes `research.md`; the Manager then finishes the run as `done` or `blocked`.
