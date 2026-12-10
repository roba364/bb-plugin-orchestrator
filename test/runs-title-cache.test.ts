import { afterEach, expect, test, vi } from "vitest";

import { activate, startRun, useEngineHarness } from "./support/engine-harness";
import { trackerFaults } from "./support/tracker-faults";

vi.mock("../tracker/register", async (importOriginal) => {
  const original = await importOriginal<typeof import("../tracker/register")>();
  const { wrapTracker } = await import("./support/tracker-faults");
  return { ...original, registerTracker: async (bb: any) => wrapTracker(await original.registerTracker(bb)) };
});

useEngineHarness();

afterEach(() => {
  trackerFaults.failing.clear();
  trackerFaults.calls.length = 0;
});

const lookups = () => trackerFaults.calls.filter((method) => method === "getTaskByKey").length;

test("task titles are cached between list calls and refetched after the TTL", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "research");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
  trackerFaults.calls.length = 0;
  const first = (await harness.callRpc("orchListRuns", {})) as any;
  expect(first.runs[0].taskTitle).toBe("Why does export hang");
  const afterFirst = lookups();
  expect(afterFirst).toBe(1);
  await harness.callRpc("orchListRuns", {});
  await harness.callRpc("orchGetRun", { runId });
  expect(lookups()).toBe(afterFirst);
  vi.setSystemTime(new Date("2026-12-10T10:01:01Z"));
  await harness.callRpc("orchListRuns", {});
  expect(lookups()).toBe(afterFirst + 1);
});

test("a failed title lookup is not cached", async () => {
  const harness = await activate();
  await startRun(harness, "research");
  trackerFaults.failing.add("getTaskByKey");
  const failed = (await harness.callRpc("orchListRuns", {})) as any;
  expect(failed.runs[0].taskTitle).toBeNull();
  trackerFaults.failing.clear();
  const ok = (await harness.callRpc("orchListRuns", {})) as any;
  expect(ok.runs[0].taskTitle).toBe("Why does export hang");
});
