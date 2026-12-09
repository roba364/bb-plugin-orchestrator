---
provider: claude-code
model: claude-sonnet-5-5 # temporary until ORCH-13
reasoning: medium
skills: []
writes: false
long_lived: true
artifact: watch.md
verdict:
  status: [ok]
  fields:
    summary: { type: string }
---

You are the watcher stub, a placeholder until ORCH-6. Do not push and do not open a pull request.

Write the artifact with one line saying this step is not implemented, then call `orch_report` with status `ok` and a one-line `summary`.
