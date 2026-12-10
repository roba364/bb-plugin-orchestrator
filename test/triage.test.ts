import { expect, test } from "vitest";

import {
  activate,
  allComments,
  getRun,
  launch,
  runCreates,
  tool,
  useEngineHarness,
} from "./support/engine-harness";

useEngineHarness();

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
