---
name: orchestrator-retro
description: Analyse orchestrator runs and file improvement cards in the ORCH-RETRO epic. Use when invoked as /orchestrator-retro, optionally with --runs <id,...>, --task <KEY> or --period <days> and a question.
---

Run `bb orchestrator retro` with the user's arguments and report the retro thread link from the output. Do nothing else: do not read metrics, run transcripts or files yourself.

Arguments (all optional): `--runs <id,id>` for named runs, `--task <KEY>` for the runs of one task, `--period <days>` for a window (default 30), and the rest of the text as the question. Put the question in ONE quoted shell argument (escape double quotes inside it).

The retro thread reads the metrics and the transcripts of the problem steps, forms hypotheses and files cards in the ORCH-RETRO epic through its own tools; it also checks cards that were already implemented. It never merges a pull request, its own or any other: never merge. Merging is done only by the user.

The changes a card proposes are carried out by the orchestrator itself: start `/orchestrator ORCH-RETRO` to take the cards of the epic one by one.
