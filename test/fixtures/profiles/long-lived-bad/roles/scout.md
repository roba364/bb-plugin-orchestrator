---
provider: fixture-provider
model: fixture-model
reasoning: low
skills: [fixture-skill]
writes: false
long_lived: "yes"
artifact: research.md
verdict:
  status: [ok, not_reproducible]
  fields:
    summary: { type: string }
    open_questions: { type: "string[]", required: false }
---

Investigate the task.

Write findings to the artifact.
