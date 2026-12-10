import { expect, test } from "vitest";

import {
  activate,
  comments,
  driveTo,
  gh,
  getRun,
  pass,
  PR_URL,
  profiles,
  reportRole,
  settle,
  spawnRole,
  startRun,
  task,
  tool,
  transition,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

async function eventsOf(harness: Harness, runId: string, kind: string) {
  const run = await getRun(harness, runId);
  return run.events.filter((event: { kind: string }) => event.kind === kind).map((event: any) => event.payload);
}

async function needsYou(harness: Harness): Promise<number> {
  return ((await harness.callRpc("attention")) as { needsYou: number }).needsYou;
}

async function cards(harness: Harness): Promise<string> {
  return JSON.stringify(((await harness.callRpc("list", null)) as { open: unknown[] }).open);
}

async function reviewRound(harness: Harness, runId: string, reason = "fix the finding") {
  const reviewer = await spawnRole(harness, runId, "reviewer");
  expect(
    (await reportRole(harness, reviewer, "reviewer", { status: "rework", summary: "needs work", findings: ["f"] })).isError,
  ).toBe(false);
  return transition(harness, runId, "worker", reason);
}

async function workerRound(harness: Harness, runId: string) {
  const worker = await spawnRole(harness, runId, "worker");
  expect((await reportRole(harness, worker, "worker")).isError).toBe(false);
  expect((await transition(harness, runId, "reviewer")).isError).toBe(false);
}

test("implement rejects worker to shipper with the allowed list and leaves the run unchanged", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "worker");
  const before = await getRun(harness, runId);
  const spawns = harness.inspection.sdk.callsTo("threads.spawn").length;
  const rejected = await transition(harness, runId, "shipper");
  expect(rejected.isError).toBe(true);
  for (const word of ["reviewer", "planner", "blocked"]) expect(rejected.text).toContain(word);
  const after = await getRun(harness, runId);
  expect(after).toMatchObject({ state: "worker", status: "active" });
  expect(after.steps).toHaveLength(before.steps.length);
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(spawns);
  expect(await eventsOf(harness, runId, "transition_rejected")).toMatchObject([
    { from: "worker", to: "shipper", reason: "not_allowed" },
  ]);
});

async function endToEnd(harness: Harness, chain: string, roles: string[]) {
  const { runId } = await startRun(harness, chain);
  await driveTo(harness, runId, "watcher");
  const watcher = await spawnRole(harness, runId, "watcher");
  gh.pr({ state: "MERGED", mergedAt: "2026-12-09T12:00:00Z" });
  await pass(harness);
  const loaded = profiles();
  const spawns = harness.inspection.sdk.callsTo("threads.spawn").slice(1).map((call) => call[0] as any);
  expect(spawns.map((spawn) => spawn.pluginMetadata.role)).toEqual(roles);
  for (const spawn of spawns) {
    const role = loaded.roles.get(spawn.pluginMetadata.role)!;
    expect(spawn).toMatchObject({
      providerId: role.providerId,
      model: role.model,
      reasoningLevel: role.reasoningLevel,
      environment: { type: "reuse", environmentId: "env-orch/OR-1" },
    });
  }
  expect((await comments(harness)).filter((body) => body.includes("attempt 1"))).toHaveLength(roles.length - 1);
  expect((await task(harness)).status).toBe("in_review");
  const run = await getRun(harness, runId);
  expect(run).toMatchObject({ status: "done", state: "done", prUrl: PR_URL, mergedAt: Date.parse("2026-12-09T12:00:00Z") });
  expect(run.steps.map((step: { role: string }) => step.role)).toEqual(roles);
  expect(run.steps.at(-1)).toMatchObject({ threadId: watcher, status: "reported", verdict: { status: "closed" } });
}

test("implement runs end to end through the PR service to in_review", async () => {
  const harness = await activate();
  await endToEnd(harness, "implement", ["scout", "planner", "worker", "reviewer", "shipper", "watcher"]);
});

test("oneshot runs end to end through the PR service to in_review", async () => {
  const harness = await activate();
  await endToEnd(harness, "oneshot", ["scout", "planner", "worker", "shipper", "watcher"]);
});

test("reviewer to worker counts as a rework and the next brief carries the reason", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "reviewer");
  expect((await reviewRound(harness, runId, "handle the empty board")).isError).toBe(false);
  expect(await eventsOf(harness, runId, "transition")).toMatchObject([
    {},
    {},
    {},
    { from: "reviewer", to: "worker", rework: true, loop: "reviewer>worker", count: 1 },
  ]);
  expect((await getRun(harness, runId)).state).toBe("worker");
});

test("the fourth rework in one loop blocks the run and raises a Needs you card", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "reviewer");
  const before = await needsYou(harness);
  for (let round = 0; round < 3; round += 1) {
    expect((await reviewRound(harness, runId)).isError).toBe(false);
    expect((await getRun(harness, runId)).status).toBe("active");
    await workerRound(harness, runId);
  }
  const fourth = await reviewRound(harness, runId, "still wrong");
  expect(fourth.text).toContain("blocked");
  const run = await getRun(harness, runId);
  expect(run).toMatchObject({ status: "blocked", state: "blocked" });
  const kinds = run.events.map((event: { kind: string }) => event.kind);
  expect(kinds).toContain("rework_limit");
  expect(await eventsOf(harness, runId, "run_finished")).toMatchObject([{ status: "blocked" }]);
  expect(await needsYou(harness)).toBe(before + 1);
  const board = await cards(harness);
  expect(board).toContain("OR-1");
  expect(board).toContain("blocked");
  expect((await comments(harness)).join("\n")).toContain("Run blocked");
  expect((await tool(harness, "orch_spawn_role", { runId, role: "worker" })).isError).toBe(true);
  expect((await transition(harness, runId, "worker", "again")).isError).toBe(true);
});

test("loops count independently", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "reviewer");
  for (let round = 0; round < 3; round += 1) {
    expect((await reviewRound(harness, runId)).isError).toBe(false);
    if (round < 2) await workerRound(harness, runId);
  }
  const worker = await spawnRole(harness, runId, "worker");
  expect(
    (await reportRole(harness, worker, "worker", { status: "plan_invalid", summary: "bad plan", plan_issues: ["x"] })).isError,
  ).toBe(false);
  expect((await transition(harness, runId, "planner", "the plan misses a file")).isError).toBe(false);
  expect((await eventsOf(harness, runId, "transition")).at(-1)).toMatchObject({
    rework: true,
    loop: "worker>planner",
    count: 1,
  });
  expect((await getRun(harness, runId)).status).toBe("active");
});

test("a transition needs the current role to have reported, and spawn needs the current role", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "planner");
  const spawns = harness.inspection.sdk.callsTo("threads.spawn").length;
  const skipped = await transition(harness, runId, "worker");
  expect(skipped.isError).toBe(true);
  const wrong = await tool(harness, "orch_spawn_role", { runId, role: "worker" });
  expect(wrong.isError).toBe(true);
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(spawns);
  const reasons = (await eventsOf(harness, runId, "transition_rejected")).map((event: any) => event.reason);
  expect(reasons).toEqual(["step_not_reported", "role_not_current"]);
  expect((await getRun(harness, runId)).state).toBe("planner");
});

test("a transition is refused while a step runs, from a stranger, to a terminal and for a rework without a reason", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const scout = await spawnRole(harness, runId, "scout");
  expect((await transition(harness, runId, "planner")).isError).toBe(true);
  await reportRole(harness, scout, "scout");
  const stranger = { threadId: "stranger", projectId: "proj_launcher" };
  expect((await tool(harness, "orch_transition", { runId, to: "planner" }, stranger)).isError).toBe(true);
  const terminal = await transition(harness, runId, "blocked");
  expect(terminal.isError).toBe(true);
  expect(terminal.text).toContain("orch_finish");
  expect((await getRun(harness, runId)).state).toBe("scout");
  expect((await transition(harness, runId, "planner")).isError).toBe(false);
  await driveTo(harness, runId, "reviewer");
  const reviewer = await spawnRole(harness, runId, "reviewer");
  await reportRole(harness, reviewer, "reviewer", { status: "rework", summary: "s" });
  const bare = await transition(harness, runId, "worker");
  expect(bare.isError).toBe(true);
  expect((await getRun(harness, runId)).state).toBe("reviewer");
  expect((await transition(harness, runId, "worker", "why")).isError).toBe(false);
  expect((await eventsOf(harness, runId, "transition")).at(-1)).toMatchObject({ count: 1 });
});

test("finish refuses a status outside the list and done without a report, and blocked needs a reason", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "worker");
  const outside = await tool(harness, "orch_finish", { runId, status: "done" });
  expect(outside.isError).toBe(true);
  expect(await eventsOf(harness, runId, "transition_rejected")).toMatchObject([
    { from: "worker", to: "done", reason: "not_allowed", tool: "orch_finish" },
  ]);
  expect((await tool(harness, "orch_finish", { runId, status: "blocked" })).isError).toBe(true);
  expect((await getRun(harness, runId)).status).toBe("active");
});

test("finish refuses done before the current role has reported", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  const early = await tool(harness, "orch_finish", { runId, status: "done" });
  expect(early.isError).toBe(true);
  expect((await getRun(harness, runId)).status).toBe("active");
});

test("worker to planner needs a plan_invalid verdict", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "worker");
  const worker = await spawnRole(harness, runId, "worker");
  await reportRole(harness, worker, "worker");
  const refused = await transition(harness, runId, "planner", "r");
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("plan_invalid");
  expect(await eventsOf(harness, runId, "transition_rejected")).toMatchObject([
    { reason: "condition_not_met", required: "plan_invalid", actual: "ok" },
  ]);
  const message = JSON.stringify(harness.inspection.sdk.callsTo("threads.send").at(-1)?.[0]);
  expect(message).toContain("Allowed next: reviewer, blocked");
  expect(message).not.toContain("planner");
  expect((await getRun(harness, runId)).state).toBe("worker");
  expect(await eventsOf(harness, runId, "transition")).toHaveLength(2);
  expect((await transition(harness, runId, "reviewer")).isError).toBe(false);
  expect((await reviewRound(harness, runId)).isError).toBe(false);
  const again = await spawnRole(harness, runId, "worker");
  await reportRole(harness, again, "worker", { status: "plan_invalid", summary: "bad", plan_issues: ["x"] });
  expect(JSON.stringify(harness.inspection.sdk.callsTo("threads.send").at(-1)?.[0])).toContain("planner (rework)");
  expect((await transition(harness, runId, "planner", "fix the plan")).isError).toBe(false);
  expect((await eventsOf(harness, runId, "transition")).at(-1)).toMatchObject({
    loop: "worker>planner",
    count: 1,
    rework: true,
  });
});

test("finish blocked goes through blockRun and raises a Needs you card", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  const before = await needsYou(harness);
  const finished = await tool(harness, "orch_finish", { runId, status: "blocked", reason: "needs a decision" });
  expect(finished.isError).toBe(false);
  expect(await needsYou(harness)).toBe(before + 1);
  expect((await comments(harness)).join("\n")).toContain("needs a decision");
  expect(await getRun(harness, runId)).toMatchObject({ status: "blocked" });
  expect(await eventsOf(harness, runId, "run_finished")).toMatchObject([
    { status: "blocked", cause: "manager" },
  ]);
  expect(await cards(harness)).toContain("needs a decision");
});

function lastBrief(harness: Harness): string {
  return (harness.inspection.sdk.callsTo("threads.spawn").at(-1)?.[0] as { prompt: string }).prompt;
}

test("the planner brief lists the scout step with its artifact and summary", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const scout = await spawnRole(harness, runId, "scout");
  await reportRole(harness, scout, "scout", { status: "ok", summary: "The loop is in export.ts" });
  expect((await transition(harness, runId, "planner")).isError).toBe(false);
  await spawnRole(harness, runId, "planner");
  const brief = lastBrief(harness);
  expect(brief).toContain("## Earlier steps");
  expect(brief).toContain("scout · attempt 1 · reported · docs/orch/OR-1/research.md");
  expect(brief).toContain("The loop is in export.ts");
  expect(brief).not.toContain("## Rollback");
});

test("a worker sent back gets the reason, the review artifact and the plan", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "reviewer");
  expect((await reviewRound(harness, runId, "handle the empty board")).isError).toBe(false);
  await spawnRole(harness, runId, "worker");
  const brief = lastBrief(harness);
  expect(brief).toContain("## Rollback");
  expect(brief).toContain("reviewer sent the run back: handle the empty board");
  expect(brief).toContain("docs/orch/OR-1/review.md");
  expect(brief).toContain("docs/orch/OR-1/plan.md");
});

test("a repeated spawn after a failed step mentions it and keeps the rollback", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "reviewer");
  await reviewRound(harness, runId, "handle the empty board");
  const worker = await spawnRole(harness, runId, "worker");
  await settle(harness, worker, "idle");
  await spawnRole(harness, runId, "worker");
  const brief = lastBrief(harness);
  expect(brief).toContain("worker · attempt 2 · failed · ended without a report");
  expect(brief).toContain("reviewer sent the run back: handle the empty board");
});
