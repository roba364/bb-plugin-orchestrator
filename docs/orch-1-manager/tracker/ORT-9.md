Task      ORT-9 — Add a sub(a, b) function to math.js with a test
ID        01M9GDSPJM2RHNYF47VAZMTRKC
Project   ORT — Orch sandbox
Status    in_review
Priority  none
Due       -
Parent    -
Labels    -
Created   2026-12-10T16:50:16.276Z
Updated   2026-12-10T16:50:36.394Z

Description
Add an exported sub(a, b) to math.js returning a - b, with a unit test next to the existing ones. Research only: describe where and how; no code change.

Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND    AUTHOR        PROVIDER  BODY
2026-12-10T16:50:23.964Z  user    You           -         **manager · triage · research** Chain: research — задача прямо требует только исследования без изменения кода.
2026-12-10T16:50:34.623Z  user    You           -         **scout · attempt 1 · ok** math.js has only `add` (ESM named export); the repo has no tests, no package.json, no runner. Plan: append `export function sub(a, b) { return a - b; }` to math.js; add math.test.js using node:test + node:assert/strict; add a minimal package.json (type: module, test: node --test) so ESM works. Details in docs/orch/ORT-9/research.md. Artifact: docs/orch/ORT-9/research.md (branch bb/orch-ort-9-env_63t4zqjk8p)
2026-12-10T16:50:36.394Z  system  Orchestrator  -         Status changed to In Review by Orchestrator
