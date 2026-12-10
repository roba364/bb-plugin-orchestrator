import assert from "node:assert/strict";
import { test } from "node:test";

import { formatMoney, roundMoney } from "../src/index.js";

test("rounds halves up for positive values", () => {
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney(2.675), 2.68);
  assert.equal(roundMoney(1.255), 1.26);
});

test("rounds halves away from zero for negative values", () => {
  assert.equal(roundMoney(-1.005), -1.01);
  assert.equal(roundMoney(-2.675), -2.68);
});

test("keeps results that were already correct", () => {
  assert.equal(roundMoney(0.1 + 0.2), 0.3);
  assert.equal(roundMoney(1.234), 1.23);
  assert.equal(roundMoney(1.5), 1.5);
});

test("never returns negative zero", () => {
  assert.equal(Object.is(roundMoney(-0.001), 0), true);
});

test("formatMoney follows roundMoney", () => {
  assert.equal(formatMoney(1.005), "1.01 USD");
});
