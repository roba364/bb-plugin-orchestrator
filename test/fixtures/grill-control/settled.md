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
