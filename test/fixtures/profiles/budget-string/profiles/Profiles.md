---
chains:
  research:
    initial: scout
    states: [scout, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    fix_push_budget: "3"
    transitions:
      scout: [done, blocked]
---

Fixture profiles.
