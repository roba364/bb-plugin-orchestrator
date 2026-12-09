---
chains:
  research:
    initial: scout
    states: [scout, done, blocked]
    terminals: [done, blocked]
    transitions:
      scout: [done, blocked]
---

Fixture profiles.
