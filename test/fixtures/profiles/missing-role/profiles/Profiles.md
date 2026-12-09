---
chains:
  research:
    initial: scout
    states: [scout, reviewer, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    transitions:
      scout: [done, blocked]
---

Fixture profiles.
