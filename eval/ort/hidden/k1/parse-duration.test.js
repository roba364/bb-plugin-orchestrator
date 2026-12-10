import assert from "node:assert/strict";
import { test } from "node:test";

import { formatDuration, parseDuration } from "../src/index.js";

test("parses single units", () => {
  assert.equal(parseDuration("5ms"), 5);
  assert.equal(parseDuration("5s"), 5000);
  assert.equal(parseDuration("5m"), 300_000);
  assert.equal(parseDuration("2h"), 7_200_000);
  assert.equal(parseDuration("1d"), 86_400_000);
});

test("parses several parts with or without spaces", () => {
  assert.equal(parseDuration("1h 30m"), 5_400_000);
  assert.equal(parseDuration("1h30m"), 5_400_000);
  assert.equal(parseDuration("1d 1h 1m 1s 1ms"), 90_061_001);
});

test("ignores surrounding whitespace", () => {
  assert.equal(parseDuration("  10s \n"), 10_000);
});

test("a zero duration is valid", () => {
  assert.equal(parseDuration("0s"), 0);
  assert.equal(parseDuration("0ms"), 0);
});

test("m and ms are different units", () => {
  assert.equal(parseDuration("1m 1ms"), 60_001);
  assert.equal(parseDuration("1ms"), 1);
});

test("rejects empty and blank input", () => {
  assert.throws(() => parseDuration(""), { name: "RangeError", message: /^invalid duration/ });
  assert.throws(() => parseDuration("   "), { name: "RangeError", message: /^invalid duration/ });
});

test("rejects non-strings", () => {
  for (const value of [undefined, null, 5, {}]) {
    assert.throws(() => parseDuration(value), { name: "RangeError", message: /^invalid duration/ });
  }
});

test("rejects unknown units, repeated units and wrong order", () => {
  for (const text of ["5x", "5", "m", "1h 1h", "30m 1h", "1s 1m", "1h, 30m"]) {
    assert.throws(() => parseDuration(text), { name: "RangeError", message: /^invalid duration/ }, text);
  }
});

test("rejects negative and fractional values", () => {
  for (const text of ["-5s", "1.5h", "1,5h", "+5s"]) {
    assert.throws(() => parseDuration(text), { name: "RangeError", message: /^invalid duration/ }, text);
  }
});

test("round-trips formatDuration", () => {
  for (const ms of [0, 1, 999, 1000, 61_001, 3_661_000, 90_061_001]) {
    assert.equal(parseDuration(formatDuration(ms)), ms);
  }
});
