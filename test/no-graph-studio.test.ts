import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const excludedDirs = new Set([".git", "node_modules", "dist", "docs", "test"]);
const removedIntegrations = /graph[-_ ]?studio|graphstudio|graph_studio|chief_(handoff|roster|project_chief)|ensure(Project)?Chief|\bhandoff\b/i;

function sourceFiles(directory = "."): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return excludedDirs.has(entry.name) ? [] : sourceFiles(path);
    if (!entry.isFile()) return [];
    return path.startsWith("skills/") || /\.tsx?$/.test(path) || path === "package.json"
      ? [path]
      : [];
  });
}

test("contains no Graph Studio or Chief org integration", () => {
  const matches = sourceFiles().filter((path) => removedIntegrations.test(readFileSync(path, "utf8")));
  expect(matches).toEqual([]);
});
