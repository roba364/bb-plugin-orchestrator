import { rmSync } from "node:fs";
import { afterAll, beforeAll, vi } from "vitest";

import {
  activate,
  createTaskText,
  driveToWorker,
  envDir,
  gh,
  git,
  host,
  LAUNCHER,
  LAUNCHER_PROJECT,
  managerDir,
  pass,
  planWith,
  PR_URL,
  reportRole,
  roleCtx,
  seedEpic,
  settle,
  spawnRole,
  startRun,
  tool,
  transition,
  writeArtifact,
  type Harness,
} from "./engine-harness";
import { idleCiSnapshots } from "../../engine/retro/ci";
import { disposeFakeGh, readyView } from "./fake-gh";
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
  await idleCiSnapshots();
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

const at = (clock: string) => new Date(`2026-12-10T${clock}Z`);
const clockAt = (clock: string) => vi.setSystemTime(at(clock));

export const METRICS_TIMES = {
  start: at("10:00:00").getTime(),
  shippedCreated: at("11:00:00").getTime(),
  limitedCreated: at("12:00:00").getTime(),
  m1Requested: at("12:59:00").getTime(),
  m1Created: at("13:00:00").getTime(),
  m1Ready: at("14:20:00").getTime(),
  m1Merged: at("17:20:00").getTime(),
  epicRequested: at("18:00:00").getTime(),
  epicFirstCreated: at("18:05:00").getTime(),
  epicFirstFinished: at("18:16:00").getTime(),
  epicSecondCreated: at("18:30:00").getTime(),
  epicSecondFinished: at("18:41:00").getTime(),
};

async function startManager(harness: Harness, taskKey: string): Promise<{ threadId: string; projectId: string }> {
  const started = await harness.runCli(["start", taskKey], LAUNCHER);
  if (started.exitCode !== 0) throw new Error(started.stderr ?? "start failed");
  const threadId = JSON.parse((started.stdout ?? "").trim().split("\n").at(-1)!).threadId as string;
  return { threadId, projectId: LAUNCHER_PROJECT };
}

export async function buildMetricsFeed() {
  const base = await buildFeed();
  const { harness } = base;
  vi.useFakeTimers({ toFake: ["Date"] });
  const db = host!.bb.storage.database();

  git("clean", "-fdq");
  clockAt("12:59:00");
  const second = await createTaskText(harness, { title: "Cap the export", description: "Cap export size" });
  const manager = await startManager(harness, second.key);
  clockAt("13:00:00");
  const started = await tool(harness, "orch_start_run", { taskKey: second.key, chain: "implement", reason: "full" }, manager);
  await must(started);
  const merged = JSON.parse(started.text).runId as string;

  const spawnAs = async (role: string) => {
    const spawned = await tool(harness, "orch_spawn_role", { runId: merged, role }, manager);
    await must(spawned);
    return JSON.parse(spawned.text).threadId as string;
  };
  const turn = async (role: string, spawnAt: string, reportAt: string, verdict?: Record<string, unknown>, text?: string) => {
    clockAt(spawnAt);
    const threadId = await spawnAs(role);
    clockAt(reportAt);
    if (text) writeArtifact(role, text, second.key);
    await must(await reportRole(harness, threadId, role, verdict, second.key));
    return threadId;
  };
  const move = async (to: string, reason?: string) => {
    const moved = await tool(harness, "orch_transition", { runId: merged, to, ...(reason ? { reason } : {}) }, manager);
    await must(moved);
  };

  await turn("scout", "13:00:00", "13:02:00");
  await move("planner");
  await turn("planner", "13:02:00", "13:10:00", undefined, planWith(["src/**"]));
  await move("worker");
  const worker1 = await turn("worker", "13:11:00", "13:31:00");
  clockAt("13:31:00");
  const refused = await tool(harness, "orch_transition", { runId: merged, to: "shipper" }, manager);
  if (!refused.isError) throw new Error("the worker to shipper transition must be rejected");
  await move("reviewer");
  clockAt("13:32:00");
  const reviewer1 = await spawnAs("reviewer");
  clockAt("13:35:00");
  const invalid = await tool(harness, "orch_report", { verdict: { status: "rework", summary: "needs work" } }, roleCtx(reviewer1));
  if (!invalid.isError) throw new Error("a rework report without findings must be refused");
  clockAt("13:40:00");
  await must(
    await reportRole(harness, reviewer1, "reviewer", { status: "rework", summary: "needs work", findings: ["cap the size"] }, second.key),
  );
  await move("worker", "cap the size");
  await turn("worker", "13:41:00", "14:01:00");
  await move("reviewer");
  await turn("reviewer", "14:02:00", "14:06:00");
  await move("shipper");
  await turn("shipper", "14:07:00", "14:12:00");
  await move("watcher");
  clockAt("14:13:00");
  await spawnAs("watcher");
  clockAt("14:19:00");
  gh.pr(readyView());
  await pass(harness);
  clockAt("14:20:00");
  await pass(harness);
  clockAt("17:20:00");
  gh.pr(readyView({ state: "MERGED", mergedAt: "2026-12-10T17:20:00Z" }));
  await pass(harness);

  db.prepare("UPDATE orch_runs SET profile_version = 'profile-v2' WHERE id = ?").run(merged);
  const zeroed = db
    .prepare("SELECT id FROM orch_steps WHERE run_id = ? AND role = 'reviewer'")
    .all(merged) as { id: string }[];
  for (const step of zeroed) {
    db.prepare("UPDATE orch_steps SET input_tokens = 0, output_tokens = 0, cached_input_tokens = 0, usage_at = ? WHERE id = ?").run(
      METRICS_TIMES.m1Ready,
      step.id,
    );
  }

  clockAt("18:00:00");
  const epic = await seedEpic(harness, { children: 2 });
  const epicManager = await startManager(harness, epic.epic);
  const research: string[] = [];
  for (const [child, startAt, finishAt] of [
    [epic.children[0]!, "18:05:00", "18:16:00"],
    [epic.children[1]!, "18:30:00", "18:41:00"],
  ] as const) {
    git("clean", "-fdq");
    clockAt(startAt);
    const child_run = await tool(harness, "orch_start_run", { taskKey: child, chain: "research", reason: "epic" }, epicManager);
    await must(child_run);
    const runId = JSON.parse(child_run.text).runId as string;
    const scout = await tool(harness, "orch_spawn_role", { runId, role: "scout" }, epicManager);
    await must(scout);
    const scoutThread = JSON.parse(scout.text).threadId as string;
    clockAt(finishAt);
    await must(await reportRole(harness, scoutThread, "scout", undefined, child));
    await must(await tool(harness, "orch_finish", { runId, status: "done" }, epicManager));
    research.push(runId);
  }
  await idleCiSnapshots();
  vi.useRealTimers();
  return { ...base, merged, mergedTask: second.key, epic, epicManager, epicRuns: research };
}

export function useSharedMetricsFeed() {
  let built: Awaited<ReturnType<typeof buildMetricsFeed>> | undefined;
  beforeAll(async () => {
    built = await buildMetricsFeed();
  }, FEED_BUILD_TIMEOUT_MS);
  afterAll(async () => {
    await built?.dispose();
    built = undefined;
  });
  return () => built!;
}

export type MetricsFeed = Awaited<ReturnType<typeof buildMetricsFeed>>;
