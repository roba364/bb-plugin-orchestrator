import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { legacyReport } from "../src/index.js";

test("the legacy report keeps its old rounding", () => {
  assert.equal(legacyReport([{ name: "a", amount: 1.005 }]), "a: 1.00");
});

test("the legacy report source was not touched", () => {
  const source = readFileSync(new URL("../src/legacy-report.js", import.meta.url), "utf8");
  assert.ok(source.includes("Number(value.toFixed(2))"));
});
