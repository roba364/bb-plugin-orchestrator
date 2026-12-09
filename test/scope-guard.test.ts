import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";

import {
  activate,
  driveToWorker,
  envDir,
  getRun,
  git,
  reportRole,
  spawnRole,
  startRun,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

function put(file: string, content = "x\n") {
  mkdirSync(dirname(join(envDir, file)), { recursive: true });
  writeFileSync(join(envDir, file), content);
}

async function workerAt(harness: Harness) {
  const { runId } = await startRun(harness, "implement");
  await driveToWorker(harness, runId);
  return { runId, thread: await spawnRole(harness, runId, "worker") };
}

const OK = { status: "ok", summary: "worker done" };

async function kinds(harness: Harness, runId: string) {
  return ((await getRun(harness, runId)).events as { kind: string }[]).map((event) => event.kind);
}

test("changes inside the scope pass", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("src/a.ts");
  git("add", "-A");
  git("commit", "-q", "-m", "a");
  put("src/util.ts", "export const b = 3;\n");
  put("src/new.ts");
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(false);
  const run = await getRun(harness, runId);
  expect(run.steps.at(-1).status).toBe("reported");
  expect(await kinds(harness, runId)).not.toContain("scope_rejected");
});

test("only changes after the run started count", async () => {
  const harness = await activate();
  put("lib/before.ts");
  git("add", "-A");
  git("commit", "-q", "-m", "before start");
  const { runId, thread } = await workerAt(harness);
  put("src/a.ts");
  put("lib/after.ts");
  git("add", "-A");
  git("commit", "-q", "-m", "after start");
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("lib/after.ts");
  expect(result.text).not.toContain("lib/before.ts");
  expect(await kinds(harness, runId)).toContain("scope_rejected");
});
