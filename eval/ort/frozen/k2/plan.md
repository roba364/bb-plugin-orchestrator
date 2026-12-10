---
ticket: ORT
scope:
  - "src/slug.js"
  - "test/slug.test.js"
seams:
  - "the public API in src/index.js, checked by node:test"
acceptance:
  - criterion: "the behavior from the task is covered by tests that pass with npm test"
    proof: "test/*.test.js"
out_of_scope:
  - "every file outside the scope above"
---

# Plan

Normalize the text, strip combining marks, collapse separators, trim hyphens; add regression tests.
