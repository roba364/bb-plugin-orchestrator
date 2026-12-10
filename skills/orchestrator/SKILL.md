---
name: orchestrator
description: Start an orchestrator run for a tracker task, an epic or free text. Use when invoked as /orchestrator <TASK-KEY | EPIC-KEY | text> with an optional --chain <id>.
---

Run `bb orchestrator start` with the user's argument as ONE quoted shell argument (escape double quotes inside it). If the user gave `--chain <id>`, put it before the argument. Then report the Manager thread link from the output. Do nothing else.

The argument is one of three forms:

- `TASK-KEY`: one task of the orchestrator tracker.
- `EPIC-KEY`: a task that has sub-tasks; the Manager runs them one by one.
- `text`: free text; the command first creates a task from it in the tracker project linked to this bb project, then starts as for a key.

`--chain <id>` fixes the chain for the task or for every sub-task of the epic; without it the Manager chooses by triage.

What the Manager does afterwards (you do none of it): triage the task and say the chosen chain, grill the user with `AskUserQuestion` before a large task or large sub-task, work through the epic with `orch_next_task`, and never writes code: it acts only through the `orch_*` tools and the plugin blocks the run if its checkout changes. Launching this skill allows push and the pull request.
