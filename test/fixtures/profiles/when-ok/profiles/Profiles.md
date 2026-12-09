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
        - { to: scout, when: { status: plan_invalid } }
        - blocked
---

Fixture profiles.
