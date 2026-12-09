---
chains:
  flow:
    initial: scout
    states: [scout, worker, done, blocked]
    terminals: [done, blocked]
    max_rework: 3
    transitions:
      scout: [worker, blocked]
      worker:
        - done
        - done
        - blocked
---

Fixture profiles.
