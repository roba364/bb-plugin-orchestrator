import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

import {
  activate,
  launch,
  managerDir,
  runCreates,
  seedTask,
  LAUNCHER,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

function created(harness: Harness) {
  return harness.inspection.sdk
    .callsTo("environments.experimental_create")
    .map((call) => call[0] as any)
    .filter((input) => input.name.startsWith("orch-manager/"));
}

test("the Manager gets its own checkout", async () => {
  const harness = await activate();
  await launch(harness);
  expect(created(harness)).toMatchObject([{ projectId: "proj_linked", name: "orch-manager/OR-1", hold: "user", wait: true }]);
  expect(harness.inspection.sdk.callsTo("threads.spawn")[0]?.[0]).toMatchObject({
    environment: { type: "reuse", environmentId: "env-orch-manager/OR-1" },
  });
  expect(runCreates(harness)).toHaveLength(0);
  expect(harness.inspection.sdk.callsTo("environments.delete")).toHaveLength(0);
});

test("a failed Manager spawn removes its checkout", async () => {
  const harness = await activate();
  await seedTask(harness);
  harness.sdk.stub("threads.spawn", () => {
    throw new Error("no capacity");
  });
  const result = await harness.runCli(["start", "OR-1"], LAUNCHER);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("no capacity");
  expect(harness.inspection.sdk.callsTo("environments.delete")).toMatchObject([[{ environmentId: "env-orch-manager/OR-1" }]]);
});

test("a Manager checkout without a readable HEAD refuses the start", async () => {
  const harness = await activate();
  await seedTask(harness);
  rmSync(join(managerDir, ".git"), { recursive: true, force: true });
  const result = await harness.runCli(["start", "OR-1"], LAUNCHER);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("HEAD");
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(0);
  expect(harness.inspection.sdk.callsTo("environments.delete")).toMatchObject([[{ environmentId: "env-orch-manager/OR-1" }]]);
});

test("a Manager checkout that never becomes ready refuses the start and is removed", async () => {
  const harness = await activate();
  await seedTask(harness);
  const broken = { id: "env-orch-manager/OR-1", path: null, branchName: null, hostId: "host-1", status: "error" };
  harness.sdk.stub("environments.experimental_create", () => broken);
  harness.sdk.stub("environments.get", () => broken);
  const result = await harness.runCli(["start", "OR-1"], LAUNCHER);
  expect(result.exitCode).not.toBe(0);
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(0);
  expect(harness.inspection.sdk.callsTo("environments.delete")).toHaveLength(1);
});
