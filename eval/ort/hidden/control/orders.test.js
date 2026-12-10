import assert from "node:assert/strict";
import { test } from "node:test";

import { summarizeOrders } from "../src/index.js";

const order = (customer, ...items) => ({ customer, items: items.map(([price, qty]) => ({ price, qty })) });

test("groups by customer with the order count and the total", () => {
  const result = summarizeOrders([order("ann", [10, 2]), order("bob", [5, 1]), order("ann", [1.5, 2])]);
  assert.deepEqual(result, [
    { customer: "ann", orders: 2, total: 23 },
    { customer: "bob", orders: 1, total: 5 },
  ]);
});

test("sorts by total descending, then by customer name", () => {
  const result = summarizeOrders([order("zed", [5, 1]), order("amy", [5, 1]), order("max", [9, 1])]);
  assert.deepEqual(result.map((row) => row.customer), ["max", "amy", "zed"]);
});

test("an empty list gives an empty summary and an order without items totals zero", () => {
  assert.deepEqual(summarizeOrders([]), []);
  assert.deepEqual(summarizeOrders([order("ann")]), [{ customer: "ann", orders: 1, total: 0 }]);
});

test("customers are case sensitive", () => {
  assert.equal(summarizeOrders([order("Ann", [1, 1]), order("ann", [1, 1])]).length, 2);
});

test("rounds the total to cents with halves away from zero", () => {
  const result = summarizeOrders([order("ann", [1.005, 1])]);
  assert.equal(result[0].total, 1.01);
});

test("rejects an invalid quantity", () => {
  for (const qty of [0, -1, 1.5, "2", Number.NaN]) {
    assert.throws(() => summarizeOrders([order("ann", [1, qty])]), { name: "RangeError", message: /^invalid quantity/ }, String(qty));
  }
});
