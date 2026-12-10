import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import {
  activate,
  roleCtx,
  spawnRole,
  startRun,
  tool,
  useEngineHarness,
} from "./support/engine-harness";

useEngineHarness();

test("a role thread cannot start a run or call a Manager tool", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  const scout = await spawnRole(harness, runId, "scout");
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "x" }, roleCtx(scout));
  expect(started.isError).toBe(true);
  expect(started.text).toContain("this thread is not the Manager");
  const spawned = await tool(harness, "orch_spawn_role", { runId, role: "planner" }, roleCtx(scout));
  expect(spawned.isError).toBe(true);
});

test("a report from a thread without a step is refused", async () => {
  const harness = await activate();
  await startRun(harness, "implement");
  const reported = await tool(harness, "orch_report", { verdict: { status: "ok", summary: "x" } }, roleCtx("stranger"));
  expect(reported.isError).toBe(true);
  expect(reported.text).toContain("no step for this thread");
});

test("Profiles.md lists a mechanism for every profile key", () => {
  const text = readFileSync("profiles/Profiles.md", "utf8");
  const table = text.slice(text.indexOf("What enforces each key:"), text.indexOf("Limits:"));
  for (const key of ["provider", "model", "reasoning", "service_tier", "skills", "tools", "writes: true", "writes: false", "selection"]) {
    expect(table, key).toContain(`\`${key}\``);
  }
});
