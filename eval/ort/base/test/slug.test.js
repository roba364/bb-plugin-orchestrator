import assert from "node:assert/strict";
import { test } from "node:test";

import { postUrl, slugify } from "../src/index.js";

test("slugify lowers and joins words", () => {
  assert.equal(slugify("Hello World"), "hello-world");
  assert.equal(slugify("Release 2"), "release-2");
});

test("postUrl uses the slug", () => {
  assert.equal(postUrl("Hello World"), "/posts/hello-world");
});
