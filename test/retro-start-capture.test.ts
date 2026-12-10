import { expect, test, vi } from "vitest";

import { createRunStore } from "../engine/store/runs";
import {
  activate,
  envDir,
  host,
  LAUNCHER,
  MANAGER_CTX,
  managerDir,
  seedTask,
  taskByKey,
  tool,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const T0 = Date.parse("2026-12-10T09:00:00Z");

function store() {
  return createRunStore(host!.bb.storage.database());
}

function slowEnvironments(harness: Harness, ms: number) {
  const describe = (name: string) => ({
    id: `env-${name}`,
    path: name.startsWith("orch-manager/") ? managerDir : envDir,
    branchName: `bb/${name}`,
    hostId: "host-1",
    status: "ready",
  });
  harness.sdk.stub("environments.experimental_create", ({ name }: { name: string }) => {
    if (name.startsWith("orch-manager/")) vi.setSystemTime(Date.now() + ms);
    return describe(name);
  });
  harness.sdk.stub("environments.get", ({ environmentId }: { environmentId: string }) => describe(environmentId.slice(4)));
}

test("the request start is captured before the Manager checkout and the grill", async () => {
  const harness = await activate();
  await seedTask(harness);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  slowEnvironments(harness, 40_000);
  const started = await harness.runCli(["start", "OR-1"], LAUNCHER);
  expect(started.exitCode).toBe(0);
  const found = await taskByKey(harness, "OR-1");
  expect(store().requestStartFor([found.id])).toEqual({ at: T0, source: "requested" });
  const manager = store().getManager("thr-1");
  expect(manager?.created_at).toBeGreaterThanOrEqual(T0 + 40_000);
  vi.setSystemTime(T0 + 640_000);
  const run = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "test" }, MANAGER_CTX);
  expect(run.isError, run.text).toBe(false);
  expect(store().requestStartFor([found.id])?.at).toBe(T0);
});

test("a later start of the same task does not reset the request start", async () => {
  const harness = await activate();
  await seedTask(harness);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  expect((await harness.runCli(["start", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  const first = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "test" }, MANAGER_CTX);
  const runId = JSON.parse(first.text).runId as string;
  const blocked = await tool(harness, "orch_finish", { runId, status: "blocked", reason: "stop" }, MANAGER_CTX);
  expect(blocked.isError).toBe(false);
  vi.setSystemTime(T0 + 3_600_000);
  expect((await harness.runCli(["start", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  const found = await taskByKey(harness, "OR-1");
  expect(store().managersOfTasks([found.id])).toHaveLength(2);
  expect(store().requestStartFor([found.id])).toEqual({ at: T0, source: "requested" });
});
