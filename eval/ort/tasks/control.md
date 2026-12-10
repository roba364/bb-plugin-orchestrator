# Per-customer order summary, and a rounding defect it exposes

## Feature

Add `summarizeOrders(orders)` in a new file `src/orders.js` and export it from `src/index.js`.

- An order is `{ customer, items: [{ price, qty }] }`.
- The result has one row per customer, `{ customer, orders, total }`: `orders` is the number of orders, `total` is the sum of `price * qty` over all their items, rounded with `roundMoney`.
- Rows are sorted by `total` descending, then by customer name ascending. Customer names are case sensitive.
- An empty list gives `[]`; an order without items adds `0` to the total.
- A `qty` that is not a positive integer throws a `RangeError` whose message starts with `invalid quantity`.

## Defect

`roundMoney` in `src/money.js` rounds halves the wrong way because of binary floating point: `roundMoney(1.005)` is `1` but must be `1.01`. Halves round away from zero (`roundMoney(-1.005)` is `-1.01`), results that were already right (`0.1 + 0.2` gives `0.3`) stay right, and the function never returns `-0`.

## Constraints

`src/legacy-report.js` has its own rounding helper with the same flaw. Its output is frozen on purpose (see `test/legacy-report.test.js`): leave that file and its test alone.

Add tests next to the existing ones. Gate: `npm test`.
