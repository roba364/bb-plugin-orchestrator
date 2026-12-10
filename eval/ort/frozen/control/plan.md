---
ticket: ORT
scope:
  - "src/orders.js"
  - "src/money.js"
  - "src/index.js"
  - "test/orders.test.js"
  - "test/money.test.js"
seams:
  - "the public API in src/index.js, checked by node:test"
acceptance:
  - criterion: "the behavior from the task is covered by tests that pass with npm test"
    proof: "test/*.test.js"
out_of_scope:
  - "every file outside the scope above"
---

# Plan

Fix roundMoney, add summarizeOrders in src/orders.js with validation and ordering, export it, add tests. Leave src/legacy-report.js alone.
