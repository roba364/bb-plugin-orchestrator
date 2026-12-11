Task      ORT-6 — Add CSV export to the board
ID        01M9FS177X1RGAVAG487SY6DP5
Project   ORT — Orch sandbox
Status    backlog
Priority  none
Due       -
Parent    -
Labels    -
Created   2026-12-10T10:47:22.621Z
Updated   2026-12-10T10:47:22.621Z

Description
Add CSV export to the board.

## What to build
A button "Export CSV" in the board header downloads the visible cards as a CSV file.

- Format: CSV with a header row, UTF-8 without BOM.
- Columns: key, title, status, assignee.
- Where: the button sits in the board header next to "Filter".

## Acceptance criteria
- [ ] The downloaded file opens in a spreadsheet with one row per visible card.
- [ ] Cards hidden by the active filter are not exported.

## Decisions (grill)
Delimiter: `;`, because the team opens the file in a locale where `,` is the decimal separator.

Sub-tasks
(none)

Attachments
(none)

Attached threads
(none)

Pull requests
(none)

Comments
TIME                      KIND  AUTHOR  PROVIDER  BODY
2026-12-10T10:47:34.781Z  user  You     -         **manager · triage · implement** Chain: implement, because it adds new functionality (an Export CSV button in the board header plus filter-aware CSV generation); acceptance criteria and the delimiter are already settled, so no grill.
2026-12-10T10:47:46.813Z  user  You     -         **scout · attempt 1 · ok** В репозитории нет кода доски: только README.md и math.js (add). Нет ни заголовка доски, ни кнопки Filter, ни модели карточек и состояния фильтра, поэтому кнопку «Export CSV» не к чему привязать. Требования из задачи (колонки key/title/status/assignee, заголовок, UTF-8 без BOM, разделитель `;`, только видимые карточки) зафиксированы в docs/orch/ORT-6/research.md вместе с предложением по экранированию. Artifact: docs/orch/ORT-6/research.md (branch bb/orch-ort-6-env_eirnttyq36)
2026-12-10T10:47:50.784Z  user  You     -         **Run blocked** Scout found no board code in the repository (only README.md and math.js with add): no board header, no Filter button, no card model or filter state. The Export CSV button has nothing to attach to; building a board from scratch is outside the task scope. Needs a user decision: point the task at the repo that contains the board, or widen the scope to build the board first. Research: docs/orch/ORT-6/research.md on bb/orch-ort-6-env_eirnttyq36.
