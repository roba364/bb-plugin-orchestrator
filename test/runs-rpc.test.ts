import { createHash } from "node:crypto";
import { expect, test, vi } from "vitest";

import {
  activate,
  driveToWorker,
  getRun,
  host,
  reportRole,
  roleCtx,
  settle,
  spawnRole,
  startRun,
  tool,
  transition,
  useEngineHarness,
  writeArtifact,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const REPORT_A = "# Work\n\nFirst attempt: the export loop is guarded.\n";
const REPORT_B = "# Work\n\nSecond attempt: the cycle is cut at the root.\n";

async function reportWorker(harness: Harness, threadId: string, text: string, summary: string) {
  writeArtifact("worker", text);
  const result = await tool(harness, "orch_report", { verdict: { status: "ok", summary } }, roleCtx(threadId));
  expect(result.isError).toBe(false);
}

async function reworkRound(harness: Harness, runId: string) {
  const reviewer = await spawnRole(harness, runId, "reviewer");
  const reported = await reportRole(harness, reviewer, "reviewer", {
    status: "rework",
    summary: "needs work",
    findings: ["guard the cycle"],
  });
  expect(reported.isError).toBe(false);
  expect((await transition(harness, runId, "worker", "cut the cycle at the root")).isError).toBe(false);
}

async function twoAttempts(harness: Harness) {
  const { runId } = await startRun(harness, "implement");
  await driveToWorker(harness, runId);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
  const first = await spawnRole(harness, runId, "worker");
  vi.setSystemTime(new Date("2026-12-10T10:05:00Z"));
  await reportWorker(harness, first, REPORT_A, "first attempt");
  expect((await transition(harness, runId, "reviewer")).isError).toBe(false);
  await reworkRound(harness, runId);
  vi.setSystemTime(new Date("2026-12-10T10:10:00Z"));
  const second = await spawnRole(harness, runId, "worker");
  vi.setSystemTime(new Date("2026-12-10T10:20:00Z"));
  await reportWorker(harness, second, REPORT_B, "second attempt");
  vi.useRealTimers();
  return { runId, first, second };
}

const workers = (run: any) => run.steps.filter((step: any) => step.role === "worker");

test("two attempts of one role keep their own time, verdict and artifact", async () => {
  const harness = await activate();
  const { runId } = await twoAttempts(harness);
  const run = await getRun(harness, runId);
  const [one, two] = workers(run);
  expect([one.attempt, two.attempt]).toEqual([1, 2]);
  expect(one.artifact).toMatchObject({ path: "docs/orch/OR-1/work.md", sha256: sha(REPORT_A), bytes: Buffer.byteLength(REPORT_A), availability: "stored" });
  expect(two.artifact).toMatchObject({ path: "docs/orch/OR-1/work.md", sha256: sha(REPORT_B), availability: "stored" });
  expect(one.artifact.sha256).not.toBe(two.artifact.sha256);
  expect(one.verdict.summary).toBe("first attempt");
  expect(two.verdict.summary).toBe("second attempt");
  expect(one.endedAt - one.startedAt).toBe(5 * 60_000);
  expect(two.endedAt - two.startedAt).toBe(10 * 60_000);
  expect(two.startedAt).toBeGreaterThan(one.endedAt);
  const first = (await harness.callRpc("orchGetArtifact", { stepId: one.id })) as any;
  const second = (await harness.callRpc("orchGetArtifact", { stepId: two.id })) as any;
  expect(first).toMatchObject({ stepId: one.id, text: REPORT_A, availability: "stored", sha256: sha(REPORT_A) });
  expect(second).toMatchObject({ stepId: two.id, text: REPORT_B, availability: "stored" });
  expect(run.history.limited).toBe(false);
});

test("a failed attempt has its own time and no artifact", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveToWorker(harness, runId);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
  const lost = await spawnRole(harness, runId, "worker");
  vi.setSystemTime(new Date("2026-12-10T10:03:00Z"));
  await settle(harness, lost, "idle");
  vi.setSystemTime(new Date("2026-12-10T10:04:00Z"));
  const retry = await spawnRole(harness, runId, "worker");
  vi.setSystemTime(new Date("2026-12-10T10:09:00Z"));
  await reportWorker(harness, retry, REPORT_A, "after the failure");
  vi.useRealTimers();
  const [failed, reported] = workers(await getRun(harness, runId));
  expect(failed).toMatchObject({ attempt: 1, status: "failed", artifact: null, verdict: null });
  expect(failed.endedAt - failed.startedAt).toBe(3 * 60_000);
  expect(reported).toMatchObject({ attempt: 2, status: "reported" });
  expect(reported.artifact.sha256).toBe(sha(REPORT_A));
  const missing = (await harness.callRpc("orchGetArtifact", { stepId: failed.id })) as any;
  expect(missing).toMatchObject({ text: null, availability: "none", path: null });
});

test("a repeated orch_report or thread.idle does not add a step or an event", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "implement");
  await driveToWorker(harness, runId);
  const worker = await spawnRole(harness, runId, "worker");
  await reportWorker(harness, worker, REPORT_A, "once");
  const before = await getRun(harness, runId);
  const again = await tool(harness, "orch_report", { verdict: { status: "ok", summary: "twice" } }, roleCtx(worker));
  expect(again.isError).toBe(true);
  await settle(harness, worker, "idle");
  await settle(harness, worker, "idle");
  const after = await getRun(harness, runId);
  expect(after.steps).toHaveLength(before.steps.length);
  expect(after.events.map((event: any) => event.id)).toEqual(before.events.map((event: any) => event.id));
  expect(workers(after)[0].artifact.sha256).toBe(sha(REPORT_A));
});

test("a run from before snapshots shows the history limit", async () => {
  const harness = await activate();
  const { runId } = await twoAttempts(harness);
  const db = host!.bb.storage.database();
  db.prepare("UPDATE orch_steps SET artifact_text = NULL, artifact_sha256 = NULL WHERE run_id = ?").run(runId);
  const run = await getRun(harness, runId);
  const [one, two] = workers(run);
  expect(one.artifact).toMatchObject({ path: "docs/orch/OR-1/work.md", availability: "overwritten", sha256: null });
  expect(two.artifact).toMatchObject({ path: "docs/orch/OR-1/work.md", availability: "path_only" });
  expect(run.history.limited).toBe(true);
  expect(run.history.note).toContain("worker");
  const old = (await harness.callRpc("orchGetArtifact", { stepId: one.id })) as any;
  expect(old).toMatchObject({ text: null, availability: "overwritten", path: "docs/orch/OR-1/work.md" });
});
