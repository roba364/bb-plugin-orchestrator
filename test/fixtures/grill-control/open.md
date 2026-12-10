Add CSV export to the board.

## What to build
A button "Export CSV" in the board header downloads the visible cards as a CSV file.

- Format: CSV with a header row.
- Columns: key, title, status, assignee.
- Where: the button sits in the board header next to "Filter".
- Delimiter and encoding: either `,` or `;`, undecided; UTF-8 with or without BOM is undecided too.

## Acceptance criteria
- [ ] The downloaded file opens in a spreadsheet with one row per visible card.
- [ ] Cards hidden by the active filter are not exported.
