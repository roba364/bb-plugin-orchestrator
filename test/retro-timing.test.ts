import { expect, test } from "vitest";

import { computeRunTiming, requestTimes } from "../engine/retro/timing";
import type { EventRow } from "../engine/store/runs";
import { bundlesOf } from "./support/retro-bundles";
import { METRICS_TIMES as TIMES, useSharedMetricsFeed } from "./support/runs-feed";

const MIN = 60_000;
const HOUR = 3_600_000;

const feed = useSharedMetricsFeed();

async function merged() {
  const f = feed();
  const bundles = await bundlesOf(f.harness);
  return { f, bundles, one: bundles.find((entry) => entry.run.id === f.merged)! };
}

function human(runId: string, id: number, kind: string, at: number): EventRow {
  return { id, run_id: runId, ts: at, kind, payload_json: "{}" };
}

test("model time of a role excludes waits for people, the queue and the merge", async () => {
  const { one } = await merged();
  const timing = computeRunTiming(one);
  expect(timing.roles.scout!.computeMs).toBe(2 * MIN);
  expect(timing.roles.planner!.computeMs).toBe(8 * MIN);
  expect(timing.roles.worker!.computeMs).toBe(40 * MIN);
  expect(timing.roles.worker!.steps.map((step) => step.computeMs)).toEqual([20 * MIN, 20 * MIN]);
  expect(timing.roles.reviewer!.computeMs).toBe(12 * MIN);
  expect(timing.roles.shipper!.computeMs).toBe(5 * MIN);
  expect(timing.roles.watcher!.computeMs).toBeNull();
  expect(timing.waits.watcherSpanMs).toBe(3 * HOUR + 7 * MIN);
  expect(timing.waits.mergeWaitMs).toBe(3 * HOUR);
  expect(timing.waits.handoffMs).toBe(6 * MIN);
  expect(timing.waits.humanMs).toBe(0);
  expect(timing.readyAt).toBe(TIMES.m1Ready);
  expect(timing.gaps).toContain("watcher work inside its span is not separated from waiting for CI, bots and the merge");
});

test("a step overlapped by a human wait loses the overlap", async () => {
  const { one } = await merged();
  const worker = one.steps.find((step) => step.role === "worker" && step.attempt === 1)!;
  const at = (offset: number) => worker.started_at + offset * MIN;
  const events = [
    ...one.events,
    human(one.run.id, 9001, "attention_raised", at(4)),
    human(one.run.id, 9002, "attention_cleared", at(14)),
  ];
  const timing = computeRunTiming({ ...one, events });
  expect(timing.roles.worker!.steps[0]!.computeMs).toBe(10 * MIN);
  expect(timing.roles.worker!.computeMs).toBe(30 * MIN);
  expect(timing.waits.humanMs).toBe(10 * MIN);
  expect(timing.waits.humanIntervals).toEqual([{ from: at(4), to: at(14), open: false }]);
  const reopened = computeRunTiming({ ...one, events: [...one.events, human(one.run.id, 9003, "attention_raised", at(2))] });
  expect(reopened.waits.humanIntervals).toEqual([{ from: at(2), to: null, open: true }]);
  expect(reopened.waits.humanMs).toBe(0);
});

test("a blocked run waits for the owner until it is resumed", async () => {
  const { bundles } = await merged();
  const blocked = bundles.find((entry) => entry.run.status === "blocked")!;
  const resumed = human(blocked.run.id, 9100, "resumed_by_owner", blocked.run.finished_at! + 5 * MIN);
  const timing = computeRunTiming({ ...blocked, events: [...blocked.events, resumed] });
  expect(timing.waits.humanIntervals.at(-1)).toEqual({
    from: expect.any(Number),
    to: blocked.run.finished_at! + 5 * MIN,
    open: false,
  });
});

test("request times: ready, merge and the whole request are separate and add up", async () => {
  const { one } = await merged();
  const times = requestTimes({ request: one.request, runs: [one] });
  expect(times.requestedAt).toBe(TIMES.m1Requested);
  expect(times.startSource).toBe("requested");
  expect(times.requestToReady).toBe(TIMES.m1Ready - TIMES.m1Requested);
  expect(times.readyToMerge).toBe(3 * HOUR);
  expect(times.requestToMerge).toBe(TIMES.m1Merged - TIMES.m1Requested);
  expect(times.requestToReady! + times.readyToMerge!).toBe(times.requestToMerge);
  expect(times.requestToAnswer).toBeNull();
});

test("without a merge or a ready PR the missing metrics are null, not zero", async () => {
  const { bundles } = await merged();
  const blocked = bundles.filter((entry) => entry.run.status === "blocked");
  const times = requestTimes({ request: blocked[0]!.request, runs: blocked });
  expect(times).toMatchObject({ requestToReady: null, readyToMerge: null, requestToMerge: null, requestToAnswer: null });
});

test("the earliest request start survives a later run of the same work", async () => {
  const { bundles } = await merged();
  const same = bundles.filter((entry) => entry.run.task_key === "OR-1");
  expect(new Set(same.map((entry) => entry.request.at))).toEqual(new Set([TIMES.start]));
  expect(requestTimes({ request: same[0]!.request, runs: same }).requestedAt).toBe(TIMES.start);
});

test("research is measured to the checked answer, not to a merge", async () => {
  const { bundles, f } = await merged();
  const children = bundles.filter((entry) => f.epic.children.includes(entry.run.task_key));
  expect(children).toHaveLength(2);
  const answers = children.map((entry) => requestTimes({ request: entry.request, runs: [entry] }));
  expect(answers.map((entry) => entry.requestedAt)).toEqual([TIMES.epicRequested, TIMES.epicRequested]);
  expect(answers.map((entry) => entry.requestToAnswer)).toEqual([
    TIMES.epicFirstFinished - TIMES.epicRequested,
    TIMES.epicSecondFinished - TIMES.epicRequested,
  ]);
  for (const entry of answers) expect(entry).toMatchObject({ requestToReady: null, readyToMerge: null, requestToMerge: null });
});

test("an old Manager without a captured start falls back and says so", async () => {
  const { one } = await merged();
  const times = requestTimes({ request: { at: 123, source: "manager_created" }, runs: [one] });
  expect(times.startSource).toBe("manager_created");
  expect(times.gaps).toContain("request start was not captured; the Manager creation time is used");
  const fromRun = requestTimes({ request: { at: one.run.created_at, source: "run_created" }, runs: [one] });
  expect(fromRun.gaps).toContain("request start and Manager are unknown; the run creation time is used");
});
