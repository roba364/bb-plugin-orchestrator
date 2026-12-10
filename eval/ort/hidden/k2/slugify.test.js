import assert from "node:assert/strict";
import { test } from "node:test";

import { postUrl, slugify } from "../src/index.js";

test("strips diacritics instead of splitting the word", () => {
  assert.equal(slugify("Crème brûlée -- Day 2"), "creme-brulee-day-2");
  assert.equal(slugify("Ünïcödé"), "unicode");
  assert.equal(slugify("Ça va?"), "ca-va");
});

test("trims leading and trailing separators", () => {
  assert.equal(slugify("  Hello, World!  "), "hello-world");
  assert.equal(slugify("--Hello--"), "hello");
});

test("collapses runs of separators", () => {
  assert.equal(slugify("a -- b"), "a-b");
  assert.equal(slugify("a___b"), "a-b");
});

test("returns an empty string when nothing is left", () => {
  assert.equal(slugify("---"), "");
  assert.equal(slugify("!!!"), "");
  assert.equal(slugify(""), "");
});

test("keeps digits and the behavior for non-strings", () => {
  assert.equal(slugify("Release 2.0"), "release-2-0");
  assert.equal(slugify(42), "42");
});

test("postUrl follows the fixed slug", () => {
  assert.equal(postUrl(" Crème brûlée! "), "/posts/creme-brulee");
});
