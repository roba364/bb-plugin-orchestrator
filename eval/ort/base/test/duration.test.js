import assert from "node:assert/strict";
import { test } from "node:test";

import { formatDuration } from "../src/index.js";

test("formats parts from days to milliseconds", () => {
  assert.equal(formatDuration(0), "0s");
  assert.equal(formatDuration(250), "250ms");
  assert.equal(formatDuration(3_661_000), "1h 1m 1s");
  assert.equal(formatDuration(90_061_001), "1d 1h 1m 1s 1ms");
});

test("rejects negative and non-finite input", () => {
  assert.throws(() => formatDuration(-1), RangeError);
  assert.throws(() => formatDuration(Number.NaN), RangeError);
});
