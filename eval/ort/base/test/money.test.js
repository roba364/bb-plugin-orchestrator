import assert from "node:assert/strict";
import { test } from "node:test";

import { formatMoney, roundMoney } from "../src/index.js";

test("roundMoney keeps whole cents", () => {
  assert.equal(roundMoney(1.5), 1.5);
  assert.equal(roundMoney(2), 2);
  assert.equal(roundMoney(1.234), 1.23);
});

test("formatMoney prints two decimals and the currency", () => {
  assert.equal(formatMoney(3), "3.00 USD");
  assert.equal(formatMoney(3.5, "EUR"), "3.50 EUR");
});
