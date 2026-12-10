import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const VALID = /^chunks\/[A-Za-z0-9_-]+\.js$/;

export function invalidChunkNames(meta) {
  const names = [...(meta.chunks ?? []), ...(meta.entryChunks ?? [])];
  return [...new Set(names)].filter((name) => !VALID.test(name));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] ?? "dist/app.meta.json";
  const bad = invalidChunkNames(JSON.parse(readFileSync(file, "utf8")));
  if (bad.length > 0) {
    console.error(`chunk names rejected by the host (must match ${VALID}):\n${bad.join("\n")}`);
    process.exit(1);
  }
  console.log(`chunk names ok (${file})`);
}
