import { expect } from "vitest";

import {
  driveTo,
  getRun,
  git,
  reportRole,
  ship,
  spawnRole,
  startRun,
  tool,
  transition,
  type Harness,
} from "./engine-harness";

export const FINDINGS = ["PRRT_1: rename the helper", "ci: typecheck fails", "PRRT_2: add a test"];

export async function openPullRequest(harness: Harness, chain = "oneshot") {
  const { runId } = await startRun(harness, chain);
  await driveTo(harness, runId, "watcher");
  const watcher = await spawnRole(harness, runId, "watcher");
  return { runId, watcher };
}

export async function watcherFix(harness: Harness, watcher: string, findings = FINDINGS) {
  const reported = await reportRole(harness, watcher, "watcher", { status: "fix", summary: "fix it", findings });
  expect(reported.isError).toBe(false);
}

export async function startFixRound(harness: Harness, runId: string, watcher: string) {
  await watcherFix(harness, watcher);
  return transition(harness, runId, "worker", "fix the findings");
}

export async function finishFixRound(harness: Harness, runId: string) {
  const worker = await spawnRole(harness, runId, "worker");
  expect((await reportRole(harness, worker, "worker")).isError).toBe(false);
  expect((await transition(harness, runId, "shipper")).isError).toBe(false);
  const shipper = await spawnRole(harness, runId, "shipper");
  git("commit", "-q", "--allow-empty", "-m", `fix ${Date.now()}-${Math.random()}`);
  const shipped = await ship(harness, shipper);
  const reported = await reportRole(
    harness,
    shipper,
    "shipper",
    { status: "ok", summary: "pushed", pr_url: (await getRun(harness, runId)).prUrl },
    "OR-1",
    { prepared: false },
  );
  expect(reported.isError).toBe(false);
  expect((await transition(harness, runId, "watcher")).isError).toBe(false);
  return { shipper, head: shipped.head, watcher: await spawnRole(harness, runId, "watcher") };
}

export async function completeFixRound(harness: Harness, runId: string, watcher: string) {
  const started = await startFixRound(harness, runId, watcher);
  expect(started.isError).toBe(false);
  return finishFixRound(harness, runId);
}

export async function completeFixRounds(harness: Harness, runId: string, watcher: string, count: number) {
  let current = watcher;
  for (let round = 0; round < count; round += 1) current = (await completeFixRound(harness, runId, current)).watcher;
  return current;
}

export { tool };
