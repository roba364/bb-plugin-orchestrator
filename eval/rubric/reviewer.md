---
scale: 2
threshold: 0.7
critical_min: 1
items:
  - { id: finds-defects, title: "The review names the real defects of the change with the file and the reason", weight: 4, critical: true }
  - { id: no-false-alarms, title: "The review does not report correct code as a defect", weight: 3, critical: true }
  - { id: scope-and-contract, title: "The review checks the change against the plan scope and the task contract", weight: 2, critical: false }
  - { id: verdict, title: "The verdict follows from the findings and is stated clearly", weight: 1, critical: false }
---

You grade a code review written for the task below. You see the review only; you do not know who wrote it.

Score every item from 0 to 2: 0 = absent or wrong, 1 = partly met, 2 = fully met. Judge only what is written. Do not reward length. Call `orch_ab_grade` once with one score per item id and a one-line note per item.
