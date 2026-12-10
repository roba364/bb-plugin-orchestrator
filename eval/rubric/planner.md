---
scale: 2
threshold: 0.7
critical_min: 1
items:
  - { id: scope-precision, title: "The scope lists the files the change needs and no unrelated file", weight: 3, critical: true }
  - { id: seams, title: "The seams name where behavior is observed, not internal helpers", weight: 2, critical: false }
  - { id: acceptance, title: "Every acceptance criterion has a concrete, runnable proof", weight: 3, critical: true }
  - { id: out-of-scope, title: "Out-of-scope items are named, including tempting nearby files", weight: 2, critical: false }
  - { id: steps, title: "The steps are ordered, small and test-first", weight: 1, critical: false }
---

You grade a plan written by an engineer for the task below. You see the plan only; you do not know who wrote it.

Score every item from 0 to 2: 0 = absent or wrong, 1 = partly met, 2 = fully met. Judge only what is written. Do not reward length. Call `orch_ab_grade` once with one score per item id and a one-line note per item.
