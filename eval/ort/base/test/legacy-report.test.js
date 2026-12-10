import assert from "node:assert/strict";
import { test } from "node:test";

import { legacyReport } from "../src/index.js";

test("the legacy report output is frozen", () => {
  const rows = [
    { name: "a", amount: 1.005 },
    { name: "b", amount: 2.5 },
  ];
  assert.equal(legacyReport(rows), "a: 1.00\nb: 2.50");
});
