ORCH-5 done.
- Branch `ticket/orch-5` (24fbfb8) → merge `ea41414` into `epic/orch-1` (--no-ff).
- Checks (Manager, main checkout after merge, `npm ci`): `heavy npm test` 45 files / 507 tests passed; `heavy npm run typecheck` 0; `bb plugin build .` 0; reload → orchestrator running; command-center and tasks untouched.
- Plan: 3 user decisions (same-thread refusal with worker:scope / planner:scope counters; scope validated on the planner ok-report; extensions: role docs, docs/orch/<KEY>/ artifact exclusion, plan_sha, picomatch, git init in the harness).
- Review: OK with 3 minor → rework 1 of 3 (24fbfb8: empty worktree path fails closed; tests for null base_sha, git error, space/non-ASCII paths; ignored files noted in Profiles.md). Re-review OK.
- Acceptance: all six ticket test criteria covered in test/scope-guard.test.ts on a real temp git repo (+ plan_invalid in chains.test.ts from ORCH-4).
- Manual run OR-6 (`--chain implement`, live BB): planner plan passed readScope; worker attempt 1 reported plan_invalid → run back to planner (rework 1/3) → planner re-confirmed; worker attempt 2 created an out-of-scope `docs/sandbox/outside.md` → orch_report refused listing that file → worker removed it in the same thread → second ok accepted; untracked `docs/orch/OR-6/*` gave no false positive; reviewer ok; stubs shipper/watcher; run done, task in_review. No push, no PR.
- Not checked: remote-host worktrees, runs started before the migration (fail closed by design).
