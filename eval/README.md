# A/B stand for role models

How the model of each orchestrator role is chosen (ORCH-13, part B). The code is in `engine/ab/`; the live steps are run by hand.

## Metrics

Per measurement (one role, one candidate, one case, one repeat):

| metric | source |
| --- | --- |
| quality (`accepted`, `score`, `details`) | the script of `engine/ab/evaluate.ts`; for the planner and the reviewer also the grader rubric |
| reworks | `rework.steps + rejected_reports + rejected_transitions` from `engine/retro/metrics.ts` |
| time | `time.wall_ms`: from the start of the step to its end (Manager: the whole run) |
| usage | the last `thread/tokenUsage/updated` event of the thread; `source: unknown` when there is none |
| cost | usage times `eval/prices.yaml` (input, cached input and output rates); `unknown` when the price is missing, as for `gpt-6-luna@fast` |
| interventions | an attention card, a question to the user, a resume by the owner |
| `peeked` | the thread touched `eval/ort/hidden` |
| `writes_violation` | a role with `writes: false` changed a file outside `docs/orch/<KEY>/` |

## Script acceptance per role

- worker: hidden checks green, the visible gate green, changes inside the plan scope.
- scout: at least 75% of the hidden facts (`hidden/<case>/facts.json`, each fact has keyword alternatives) appear in `research.md`.
- planner: the plan scope covers every expected file and reaches no other file of the base; plus the rubric.
- reviewer: every critical planted defect is named and no decoy is called a defect; plus the rubric.
- shipper: the pull request exists, its text is unchanged, the gate is green, HEAD is pushed (observation file).
- watcher: the verdict covers the planted remark and the failed check (observation file).
- manager: the run reached `done` without interventions or rejected transitions.
- retro: the planted pattern (worker reports rejected for scope violations) is named, or `no_finding` where nothing is planted.

## Rubric

`eval/rubric/planner.md` and `eval/rubric/reviewer.md`: items with weights and critical flags, a scale of 0 to 2, a pass mark of 0.7 and a minimum of 1 on every critical item. The rubric is frozen with the rest.

## Selection rule

1. A candidate counts only when it was accepted in every run with no intervention, `peeked` or write violation. Fewer than two runs: `incomplete`. Accepted in some runs only: `unstable`.
2. Among those, fewer reworks (mean) wins.
3. Then time (mean). A difference under 20% is equal.
4. Then cost (mean). A difference under 20% is equal; an unknown cost is not compared (`needs_cost`).
5. Equal on 3 and 4: the cheaper candidate is chosen and no winner is declared (`tie`).

The rule is `engine/ab/select.ts`, a pure function of the result records.

## Files

- `candidates.yaml`, `prices.yaml`, `rubric/`, `ort/` (base tree, `cases.yaml`, tasks, hidden checks, reference and bad patches, frozen inputs), `freeze.json` (after the freeze), `results/`.
- Tasks: `k1` `parseDuration` (new function with edge cases), `k2` `slugify` (defect from a reproduction), `control` `summarizeOrders` plus a `roundMoney` defect, with a scope trap in `src/legacy-report.js`.
