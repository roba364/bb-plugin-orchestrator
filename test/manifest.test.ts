import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("declares the orchestrator plugin with the orchestrator skill", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  expect(manifest).toMatchObject({
    name: "bb-plugin-orchestrator",
    bb: { name: "Orchestrator" },
    scripts: { test: "vitest run", typecheck: "tsc -p ." },
  });
  expect(manifest.bb.skills).toEqual(["skills"]);
  expect(existsSync("skills/orchestrator/SKILL.md")).toBe(true);
  expect(existsSync("skills/orchestrator-retro/SKILL.md")).toBe(true);
});
