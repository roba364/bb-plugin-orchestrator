import { afterEach, expect, test, vi } from "vitest";

import {
  activate,
  allComments,
  getRun,
  launch,
  runCreates,
  tool,
  useEngineHarness,
} from "./support/engine-harness";

import { trackerFaults } from "./support/tracker-faults";

vi.mock("../tracker/register", async (importOriginal) => {
  const original = await importOriginal<typeof import("../tracker/register")>();
  const { wrapTracker } = await import("./support/tracker-faults");
  return { ...original, registerTracker: async (bb: any) => wrapTracker(await original.registerTracker(bb)) };
});

useEngineHarness();

afterEach(() => trackerFaults.failing.clear());

test("start_run records the triage reason on the task and in the journal", async () => {
  const harness = await activate();
  await launch(harness);
  const started = await tool(harness, "orch_start_run", {
    taskKey: "OR-1",
    chain: "implement",
    reason: "new multi-module feature",
  });
  expect(started.isError).toBe(false);
  const { runId } = JSON.parse(started.text);
  const run = await getRun(harness, runId);
  expect(run.chain).toBe("implement");
  expect(run.events.find((event: any) => event.kind === "run_started").payload).toMatchObject({
    chain: "implement",
    reason: "new multi-module feature",
  });
  const bodies = await allComments(harness);
  expect(bodies.some((body) => body.includes("triage · implement") && body.includes("new multi-module feature"))).toBe(true);
});

test("start_run needs a reason", async () => {
  const harness = await activate();
  await launch(harness);
  for (const input of [
    { taskKey: "OR-1", chain: "research" },
    { taskKey: "OR-1", chain: "research", reason: "" },
    { taskKey: "OR-1", chain: "research", reason: "   " },
  ]) {
    const refused = await tool(harness, "orch_start_run", input).catch(() => ({ isError: true }));
    expect(refused.isError).toBe(true);
  }
  expect(runCreates(harness)).toHaveLength(0);
  expect((await allComments(harness)).filter((body) => body.includes("triage"))).toHaveLength(0);
});

test("start_run refuses an unknown chain and lists the known ones", async () => {
  const harness = await activate();
  await launch(harness);
  const refused = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "nope", reason: "x" });
  expect(refused.isError).toBe(true);
  for (const chain of ["research", "oneshot", "implement", "bugfix"]) expect(refused.text).toContain(chain);
  expect(runCreates(harness)).toHaveLength(0);
});

test("a fixed chain cannot be changed by the Manager", async () => {
  const harness = await activate();
  await launch(harness, ["start", "OR-1", "--chain", "implement"]);
  const refused = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "x" });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("implement");
  expect(runCreates(harness)).toHaveLength(0);
  const same = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "implement", reason: "x" });
  expect(same.isError).toBe(false);
  expect(runCreates(harness)).toHaveLength(1);
});

test("a failed triage comment does not stop the run", async () => {
  const harness = await activate();
  await launch(harness);
  trackerFaults.failing.add("createComment");
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "why" });
  expect(started.isError).toBe(false);
  const run = await getRun(harness, JSON.parse(started.text).runId);
  expect(run.status).toBe("active");
  expect(run.events.filter((event: any) => event.kind === "comment_failed")).toMatchObject([
    { payload: { reason: expect.stringContaining("createComment") } },
  ]);
  expect(run.events.find((event: any) => event.kind === "run_started").payload.reason).toBe("why");
  trackerFaults.failing.clear();
  expect((await allComments(harness)).filter((body) => body.includes("triage"))).toHaveLength(0);
});
