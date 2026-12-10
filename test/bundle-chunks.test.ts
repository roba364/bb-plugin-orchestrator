import { expect, test } from "vitest";

const { invalidChunkNames } = (await import(new URL("../scripts/check-bundle-chunks.mjs", import.meta.url).href)) as {
  invalidChunkNames(meta: { chunks?: string[]; entryChunks?: string[] }): string[];
};

test("a chunk name with a dot in the base name is rejected", () => {
  const meta = { chunks: ["chunks/mermaid.core-HTYMODKH.js", "chunks/mermaid-core-HTYMODKH.js"], entryChunks: [] };
  expect(invalidChunkNames(meta)).toEqual(["chunks/mermaid.core-HTYMODKH.js"]);
});

test("entry chunks are checked as well", () => {
  expect(invalidChunkNames({ chunks: [], entryChunks: ["chunks/chunk EMBIDUMY.js", "chunks/chunk-EMBIDUMY.js"] })).toEqual([
    "chunks/chunk EMBIDUMY.js",
  ]);
});

test("names outside chunks/, with another extension or nested are rejected", () => {
  expect(invalidChunkNames({ chunks: ["app.js", "chunks/a.mjs", "chunks/sub/a.js", "chunks/ok_1-A.js"], entryChunks: [] })).toEqual([
    "app.js",
    "chunks/a.mjs",
    "chunks/sub/a.js",
  ]);
});

test("a meta without chunk lists has no invalid names", () => {
  expect(invalidChunkNames({})).toEqual([]);
});
