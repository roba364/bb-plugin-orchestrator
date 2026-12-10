import { expect, test } from "vitest";

import { buildMetrics } from "../engine/retro/metrics";
import { timeToMerge } from "../engine/retro/timing";
import { bundlesOf } from "./support/retro-bundles";
import { METRICS_TIMES as TIMES, useSharedMetricsFeed } from "./support/runs-feed";

const MIN = 60_000;
const HOUR = 3_600_000;
const WIDE = { from: 0, to: Number.MAX_SAFE_INTEGER };

const feed = useSharedMetricsFeed();

async function metrics(options: Partial<Parameters<typeof buildMetrics>[0]> = {}) {
  const bundles = await bundlesOf(feed().harness);
  return buildMetrics({ bundles, ...WIDE, ...options });
}

const role = (result: Awaited<ReturnType<typeof metrics>>, name: string) => result.roles.find((entry) => entry.role === name)!;

test("the window is half open on the run creation time", async () => {
  const f = feed();
  const m1 = (await bundlesOf(f.harness)).find((entry) => entry.run.id === f.merged)!;
  const created = m1.run.created_at;
  const inside = await metrics({ from: created, to: created + 1 });
  expect(inside.runs.total).toBe(1);
  const atEnd = await metrics({ from: created - 3 * HOUR, to: created });
  expect(atEnd.runs.total).toBe(3);
  const old = await metrics({ from: 0, to: TIMES.m1Created });
  expect(old.runs.total).toBe(3);
  expect(old.runs.byStatus).toEqual({ done: 1, blocked: 1, active: 1 });
  expect(old.window).toEqual({ from: 0, to: TIMES.m1Created, basis: "orch_runs.created_at, from inclusive, to exclusive" });
});

test("rework share is rework steps over finished steps of the role, ranked high to low", async () => {
  const result = await metrics();
  expect(role(result, "worker")).toMatchObject({ observations: 6, reworkSteps: 3, reworkShare: 0.5, lowSample: false });
  expect(role(result, "reviewer")).toMatchObject({ observations: 5, reworkSteps: 0, reworkShare: 0, lowSample: false });
  expect(role(result, "scout")).toMatchObject({ observations: 6, reworkShare: 0 });
  expect(role(result, "shipper")).toMatchObject({ observations: 2, lowSample: true });
  expect(role(result, "watcher")).toMatchObject({ observations: 1, lowSample: true });
  expect(result.ranking.map((entry) => entry.role)).toEqual(["worker", "scout", "reviewer", "planner", "shipper", "watcher"]);
  expect(result.ranking[0]).toEqual({ role: "worker", reworkShare: 0.5, observations: 6, lowSample: false });
  expect(result.ranking.at(-1)).toMatchObject({ role: "watcher", lowSample: true });
});

test("a refused report in the same attempt is not a new thread from a back edge", async () => {
  const result = await metrics();
  expect(role(result, "reviewer")).toMatchObject({ rejectedReports: 1, backEdgeThreads: 0 });
  expect(role(result, "worker")).toMatchObject({ rejectedReports: 0, backEdgeThreads: 3 });
  expect(role(result, "worker").rejectedTransitions).toBe(1);
  expect(role(result, "reviewer").rejectedTransitions).toBe(0);
});

test("steps without a report are counted per role with their causes", async () => {
  const bundles = await bundlesOf(feed().harness);
  const target = bundles.find((entry) => entry.run.status === "blocked")!;
  const step = target.steps.find((entry) => entry.role === "worker")!;
  const failed = {
    ...target,
    steps: target.steps.map((entry) => (entry.id === step.id ? { ...entry, status: "failed" as const } : entry)),
    events: [
      ...target.events,
      { id: 9500, run_id: target.run.id, ts: step.started_at, kind: "step_failed", payload_json: JSON.stringify({ stepId: step.id, role: "worker", cause: "idle", loop: "worker>worker" }) },
    ],
  };
  const result = buildMetrics({ bundles: bundles.map((entry) => (entry === target ? failed : entry)), ...WIDE });
  const worker = result.roles.find((entry) => entry.role === "worker")!;
  expect(worker).toMatchObject({ stepsWithoutReport: 1, failedCauses: { idle: 1 } });
  expect(worker.stepsWithoutReportShare).toBeCloseTo(1 / 6);
  expect(role(await metrics(), "worker").stepsWithoutReport).toBe(0);
});

test("model time per role is a mean and a median over the steps that have a time", async () => {
  const result = await metrics({ chain: "implement", from: TIMES.m1Created });
  expect(role(result, "worker").computeMs).toEqual({ mean: 20 * MIN, median: 20 * MIN, n: 2 });
  expect(role(result, "reviewer").computeMs).toEqual({ mean: 6 * MIN, median: 6 * MIN, n: 2 });
  expect(role(result, "watcher").computeMs).toEqual({ mean: null, median: null, n: 0 });
  expect(result.waits).toMatchObject({ mergeWaitMs: 3 * HOUR, handoffMs: 6 * MIN, humanMs: 0 });
  expect(result.tops.computeMs.map((entry) => entry.role)).toEqual(["worker", "planner", "reviewer", "shipper", "scout"]);
});

test("unknown usage is shown apart from zero usage", async () => {
  const result = await metrics({ chain: "implement", from: TIMES.m1Created });
  expect(role(result, "worker").usage).toEqual({ inputTokens: null, outputTokens: null, cachedInputTokens: null, knownSteps: 0, unknownSteps: 2 });
  expect(role(result, "reviewer").usage).toEqual({ inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, knownSteps: 2, unknownSteps: 0 });
});

test("profile versions are grouped with their own metrics", async () => {
  const result = await metrics({ groupBy: "profile_version" });
  expect(result.byProfileVersion).toHaveLength(2);
  const second = result.byProfileVersion!.find((group) => group.version === "profile-v2")!;
  expect(second.runs.total).toBe(1);
  expect(second.roles.find((entry) => entry.role === "worker")).toMatchObject({ observations: 2, reworkShare: 0.5 });
  const first = result.byProfileVersion!.find((group) => group.version !== "profile-v2")!;
  expect(first.runs.total).toBe(5);
  expect(first.roles.find((entry) => entry.role === "worker")).toMatchObject({ observations: 4, reworkSteps: 2 });
  expect(role(await metrics(), "worker").observations).toBe(6);
  expect((await metrics()).byProfileVersion).toBeUndefined();
});

test("time to merge has no value without a merge and names both ends", async () => {
  const result = await metrics();
  const merged = result.timeToMerge.find((entry) => entry.taskKey === feed().mergedTask)!;
  expect(merged).toEqual({
    runId: feed().merged,
    taskKey: feed().mergedTask,
    ms: TIMES.m1Merged - TIMES.m1Created,
    endpoints: { start: "run.created_at", end: "run.merged_at" },
    reason: null,
  });
  const others = result.timeToMerge.filter((entry) => entry.runId !== feed().merged);
  expect(others).toHaveLength(5);
  for (const entry of others) expect(entry).toMatchObject({ ms: null, reason: "no merge" });
  const blocked = (await bundlesOf(feed().harness)).find((entry) => entry.run.status === "blocked")!;
  expect(timeToMerge(blocked.run).ms).toBeNull();
});

test("requests: one request per task, one for the epic with its sub-tasks", async () => {
  const result = await metrics();
  const task = result.requests.find((entry) => entry.kind === "task" && entry.taskKey === feed().mergedTask)!;
  expect(task).toMatchObject({
    requestedAt: TIMES.m1Requested,
    startSource: "requested",
    requestToReady: TIMES.m1Ready - TIMES.m1Requested,
    readyToMerge: 3 * HOUR,
    requestToMerge: TIMES.m1Merged - TIMES.m1Requested,
  });
  const epic = result.requests.find((entry) => entry.kind === "epic")!;
  expect(epic).toMatchObject({ epicKey: feed().epic.epic, requestedAt: TIMES.epicRequested });
  expect("requestToMerge" in epic).toBe(false);
  expect((epic as any).subtasks.map((entry: any) => entry.taskKey)).toEqual(feed().epic.children);
  expect((epic as any).subtasks[1]).toMatchObject({
    readyAt: null,
    mergedAt: null,
    answerAt: TIMES.epicSecondFinished,
    sinceEpicRequest: { ready: null, merge: null, answer: TIMES.epicSecondFinished - TIMES.epicRequested },
  });
  expect(result.requests.filter((entry) => entry.kind === "task").map((entry: any) => entry.taskKey)).not.toContain(feed().epic.children[0]);
});

test("stand events leave the ranking by default and are counted on their own line", async () => {
  const bundles = await bundlesOf(feed().harness);
  const marked = bundles.map((entry) =>
    entry.run.status === "blocked"
      ? { ...entry, events: [...entry.events, { id: 9900, run_id: entry.run.id, ts: 1, kind: "stand_event", payload_json: JSON.stringify({ note: "forced failure" }) }] }
      : entry,
  );
  const hidden = buildMetrics({ bundles: marked, ...WIDE });
  expect(hidden.runs.total).toBe(5);
  expect(hidden.excludedStand).toEqual({ runs: 1, runIds: [bundles.find((entry) => entry.run.status === "blocked")!.run.id] });
  const shown = buildMetrics({ bundles: marked, ...WIDE, includeStand: true });
  expect(shown.runs.total).toBe(6);
  expect(shown.excludedStand.runs).toBe(0);
});

test("role and chain filters narrow the output", async () => {
  const result = await metrics({ roles: ["worker"], chain: "research" });
  expect(result.roles.map((entry) => entry.role)).toEqual([]);
  const worker = await metrics({ roles: ["worker"] });
  expect(worker.roles.map((entry) => entry.role)).toEqual(["worker"]);
});

test("pushes count the accepted ship reports and CI comes from the snapshot taken at the end of the run", async () => {
  const result = await metrics();
  expect(result.prs.pushesSource).toBe("accepted ship reports");
  expect(result.prs.runs).toHaveLength(2);
  expect(result.prs.runs.find((entry) => entry.runId === feed().merged)).toMatchObject({ pushes: 1, ci: { completed: 0, failedShare: null } });
  expect(result.prs.ciUnknownRuns).toEqual([]);
  expect(result.prs.pushes).toBe(2);
  expect(result.prs.ci).toMatchObject({ completed: 0, failedShare: null, cancelledShare: null });
});

import { toolNames, tool } from "./support/engine-harness";
import { enrollRetroThread, RETRO_CTX } from "./support/retro-thread";

test("only the retro thread can read metrics, and only a retro role sees the tools", async () => {
  const f = feed();
  const anyone = await tool(f.harness, "orch_metrics", {});
  expect(anyone.isError).toBe(true);
  expect(anyone.text).toContain("retro");
  const caseRefused = await tool(f.harness, "orch_run_case", { runId: f.merged });
  expect(caseRefused.isError).toBe(true);
  enrollRetroThread();
  const allowed = await tool(f.harness, "orch_metrics", { from: 0, to: Number.MAX_SAFE_INTEGER }, RETRO_CTX);
  expect(allowed.isError, allowed.text).toBe(false);
  const parsed = JSON.parse(allowed.text);
  expect(parsed.window.basis).toBe("orch_runs.created_at, from inclusive, to exclusive");
  expect(parsed.roles.find((entry: any) => entry.role === "worker")).toMatchObject({ observations: 6, reworkShare: 0.5 });
  expect(await toolNames(f.harness, { role: "retro" })).toEqual(["orch_metrics", "orch_retro_file", "orch_retro_verify", "orch_run_case"]);
  expect(await toolNames(f.harness, { role: "manager" })).not.toContain("orch_metrics");
  expect(await toolNames(f.harness, { role: "worker", runId: f.merged })).not.toContain("orch_metrics");
  expect(await toolNames(f.harness, {})).toEqual([]);
  const missing = await tool(f.harness, "orch_run_case", { runId: "no-such-run" }, RETRO_CTX);
  expect(missing.isError).toBe(true);
});

test("the default window is the last thirty days", async () => {
  const f = feed();
  enrollRetroThread();
  const before = Date.now();
  const result = JSON.parse((await tool(f.harness, "orch_metrics", {}, RETRO_CTX)).text);
  expect(result.window.to).toBeGreaterThanOrEqual(before);
  expect(result.window.to - result.window.from).toBe(30 * 24 * HOUR);
});
