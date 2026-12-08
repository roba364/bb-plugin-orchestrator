import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";

test("declares the orchestrator plugin without skills", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  expect(manifest).toMatchObject({
    name: "bb-plugin-orchestrator",
    bb: { name: "Orchestrator" },
    scripts: { test: "vitest run", typecheck: "tsc -p ." },
  });
  expect(manifest.bb).not.toHaveProperty("skills");
  if (existsSync("skills")) expect(readdirSync("skills")).toEqual([]);
});
