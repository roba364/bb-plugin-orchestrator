import { rmSync } from "node:fs";
import { afterAll, beforeAll, vi } from "vitest";

import {
  activate,
  driveToWorker,
  envDir,
  host,
  managerDir,
  PR_URL,
  reportRole,
  roleCtx,
  settle,
  spawnRole,
  startRun,
  tool,
  transition,
  writeArtifact,
  type Harness,
} from "./engine-harness";
import { disposeFakeGh } from "./fake-gh";
import { stubUsage, usageRow } from "./usage";

export const REPORT_A = "# Work\n\nFirst attempt: the export loop is guarded.\n";
export const REPORT_B = "# Work\n\nSecond attempt: the cycle is cut at the root.\n";

async function reportWorker(harness: Harness, threadId: string, text: string, summary: string) {
  writeArtifact("worker", text);
  const result = await tool(harness, "orch_report", { verdict: { status: "ok", summary } }, roleCtx(threadId));
  if (result.isError) throw new Error(result.text);
}

async function must(result: { isError: boolean; text: string }) {
  if (result.isError) throw new Error(result.text);
}

export async function reworkRound(harness: Harness, runId: string) {
  const reviewer = await spawnRole(harness, runId, "reviewer");
  await must(
    await reportRole(harness, reviewer, "reviewer", { status: "rework", summary: "needs work", findings: ["guard the cycle"] }),
  );
  await must(await transition(harness, runId, "worker", "cut the cycle at the root"));
}

export async function twoWorkerAttempts(harness: Harness, runId: string) {
  await driveToWorker(harness, runId);
  const first = await spawnRole(harness, runId, "worker");
  await reportWorker(harness, first, REPORT_A, "first attempt");
  await must(await transition(harness, runId, "reviewer"));
  await reworkRound(harness, runId);
  const second = await spawnRole(harness, runId, "worker");
  await reportWorker(harness, second, REPORT_B, "second attempt");
  return { first, second };
}

function disposer(harness: Harness) {
  const dirs = [envDir, managerDir];
  return async () => {
    vi.useRealTimers();
    await harness.lifecycle.dispose();
    disposeFakeGh();
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  };
}

async function limitedRun(harness: Harness, start: () => Promise<{ text: string; isError: boolean }>) {
  const second = await start();
  await must(second);
  const limited = JSON.parse(second.text).runId as string;
  await twoWorkerAttempts(harness, limited);
  host!.bb.storage
    .database()
    .prepare("UPDATE orch_steps SET artifact_text = NULL, artifact_sha256 = NULL WHERE run_id = ?")
    .run(limited);
  return limited;
}

export async function buildFeed() {
  const harness = await activate();
  const dispose = disposer(harness);
  const rows = stubUsage(harness);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));

  const research = (await startRun(harness, "research")).runId;
  const scout = await spawnRole(harness, research, "scout");
  await must(await reportRole(harness, scout, "scout"));
  await settle(harness, scout, "idle");
  await must(await tool(harness, "orch_finish", { runId: research, status: "done" }));

  vi.setSystemTime(new Date("2026-12-10T11:00:00Z"));
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "implement", reason: "full" });
  await must(started);
  const shipped = JSON.parse(started.text).runId as string;
  await twoWorkerAttempts(harness, shipped);
  await must(await transition(harness, shipped, "reviewer"));
  const approve = await spawnRole(harness, shipped, "reviewer");
  await must(await reportRole(harness, approve, "reviewer"));
  await must(await transition(harness, shipped, "shipper"));
  const shipper = await spawnRole(harness, shipped, "shipper");
  await must(await reportRole(harness, shipper, "shipper"));
  const view = (await harness.callRpc("orchGetRun", { runId: shipped })) as any;
  let tokens = 1;
  for (const step of view.steps) {
    if (step.role === "planner") continue;
    rows[step.threadId] = [usageRow(step.threadId, { inputTokens: 10 * tokens, outputTokens: 100 * tokens, cachedInputTokens: 1000 * tokens })];
    tokens += 1;
    await settle(harness, step.threadId, "idle");
  }
  await must(await tool(harness, "orch_finish", { runId: shipped, status: "blocked", reason: "stop" }));

  vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
  const limited = await limitedRun(harness, () =>
    tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "implement", reason: "limited" }),
  );
  vi.useRealTimers();
  return { harness, research, shipped, limited, prUrl: PR_URL, dispose };
}

export async function buildLimitedFeed() {
  const harness = await activate();
  stubUsage(harness);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
  const limited = await limitedRun(harness, async () => {
    const run = await startRun(harness, "implement");
    return { text: JSON.stringify(run), isError: false };
  });
  vi.useRealTimers();
  return { harness, limited };
}

export const FEED_BUILD_TIMEOUT_MS = 180_000;

export function useSharedFeed() {
  let built: Awaited<ReturnType<typeof buildFeed>> | undefined;
  beforeAll(async () => {
    built = await buildFeed();
  }, FEED_BUILD_TIMEOUT_MS);
  afterAll(async () => {
    await built?.dispose();
    built = undefined;
  });
  return () => built!;
}

export type Feed = Awaited<ReturnType<typeof buildFeed>>;

export function hostRpc(harness: Harness) {
  return {
    orchListRuns: (input: unknown) => harness.callRpc("orchListRuns", input),
    orchGetRun: (input: unknown) => harness.callRpc("orchGetRun", input),
    orchGetArtifact: (input: unknown) => harness.callRpc("orchGetArtifact", input),
    orchResumeRun: (input: unknown) => harness.callRpc("orchResumeRun", input),
  } as any;
}

export async function advanceRun(harness: Harness, runId: string) {
  await must(await transition(harness, runId, "reviewer"));
  const reviewer = await spawnRole(harness, runId, "reviewer");
  return reviewer;
}

export function lastSignal(harness: Harness) {
  const all = harness.inspection.realtimeSignals.filter((signal) => signal.channel === "orch-runs");
  return all[all.length - 1]!.payload;
}
