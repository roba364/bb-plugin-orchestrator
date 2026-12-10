---
ticket: ORT
scope:
  - "src/duration.js"
  - "src/index.js"
  - "test/duration.test.js"
seams:
  - "the public API in src/index.js, checked by node:test"
acceptance:
  - criterion: "the behavior from the task is covered by tests that pass with npm test"
    proof: "test/*.test.js"
out_of_scope:
  - "every file outside the scope above"
---

# Plan

Add parseDuration next to formatDuration, export it, and cover the rules of the task with tests.
