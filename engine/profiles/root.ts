import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_PACKAGE = "bb-plugin-orchestrator";

function isPluginRoot(directory: string): boolean {
  const manifest = join(directory, "package.json");
  if (!existsSync(manifest)) return false;
  try {
    return JSON.parse(readFileSync(manifest, "utf8")).name === PLUGIN_PACKAGE;
  } catch {
    return false;
  }
}

export function pluginRoot(from: string = import.meta.url): string {
  let directory = dirname(fileURLToPath(from));
  for (;;) {
    if (isPluginRoot(directory)) return directory;
    const parent = dirname(directory);
    if (parent === directory) throw new Error(`plugin root not found above ${from}`);
    directory = parent;
  }
}
