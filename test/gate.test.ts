import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const limits = vi.hoisted(() => ({ waitMs: 5_000, timeoutMs: 30_000 }));

vi.mock("../engine/gate", async (original) => ({
  ...(await original<typeof import("../engine/gate")>()),
  gateLimits: () => limits,
}));

import {
  activate,
  comments,
  driveTo,
  envDir,
  gateTool,
  getRun,
  git,
  host,
  origin,
  reportRole,
  ship,
  spawnRole,
  startRun,
  stubRunEnvironment,
  tick,
  transition,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { reloadHost } from "./support/handoff";

useEngineHarness();

const scratch: string[] = [];

beforeEach(() => {
  limits.waitMs = 5_000;
  limits.timeoutMs = 30_000;
});

afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function atShipper(harness: Harness) {
  const { runId } = await startRun(harness, "oneshot");
  await driveTo(harness, runId, "shipper");
  const shipper = await spawnRole(harness, runId, "shipper");
  return { runId, shipper };
}

async function eventsOf(harness: Harness, runId: string, kind: string) {
  const run = await getRun(harness, runId);
  return run.events.filter((event: { kind: string }) => event.kind === kind).map((event: any) => event.payload);
}

function sentCount(harness: Harness): number {
  return harness.inspection.sdk.callsTo("threads.send").length;
}

function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "orch-gate-"));
  scratch.push(dir);
  return dir;
}

function flagGate() {
  const flag = join(scratchDir(), "ok");
  return { command: `test -f ${flag}`, pass: () => writeFileSync(flag, "") };
}

const OK = { status: "ok", summary: "pushed", pr_url: "https://github.com/acme/widgets/pull/7" };
const RED = "sh -c 'echo boom >&2; exit 3'";

test("a red gate is recorded with its exit code and output", async () => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  const answered = await gateTool(harness, shipper, RED);
  expect(answered.gate).toMatchObject({ state: "red", exitCode: 3, head: git("rev-parse", "HEAD").trim() });
  expect(answered.gate!.tail).toContain("boom");
  expect(await eventsOf(harness, runId, "gate_started")).toHaveLength(1);
  expect(await eventsOf(harness, runId, "gate_finished")).toMatchObject([{ state: "red", exitCode: 3 }]);
});

test("an ok report is refused without a green gate at HEAD", async () => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  const sent = sentCount(harness);
  const before = (await comments(harness)).length;
  const refused = async (needle: string) => {
    const head = git("rev-parse", "HEAD").trim();
    const invalid = (await eventsOf(harness, runId, "report_invalid")).length;
    const result = await reportRole(harness, shipper, "shipper", OK, "OR-1", { prepared: false });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(head.slice(0, 7));
    expect(result.text).toContain(needle);
    const run = await getRun(harness, runId);
    expect(run.steps.at(-1).status).toBe("running");
    expect(run.prUrl).toBeNull();
    expect(await eventsOf(harness, runId, "report_invalid")).toHaveLength(invalid + 1);
    expect(await comments(harness)).toHaveLength(before);
    expect(sentCount(harness)).toBe(sent);
  };
  git("push", "-q", "origin", "HEAD");
  await refused("no gate");
  const flagged = flagGate();
  await ship(harness, shipper, { command: flagged.command, push: true });
  await refused("red");
  flagged.pass();
  await ship(harness, shipper, { command: flagged.command });
  git("commit", "-q", "--allow-empty", "-m", "more");
  git("push", "-q", "origin", "HEAD");
  await refused("ran on");
});

test("an ok report is refused when the tree is dirty or HEAD is not pushed", async () => {
  const harness = await activate();
  const { shipper } = await atShipper(harness);
  git("commit", "-q", "--allow-empty", "-m", "local only");
  await ship(harness, shipper, { push: false });
  const unpushed = await reportRole(harness, shipper, "shipper", OK, "OR-1", { prepared: false });
  expect(unpushed.isError).toBe(true);
  expect(unpushed.text).toContain("not pushed");
  git("push", "-q", "origin", "HEAD");
  writeFileSync(join(envDir, "src/stray.ts"), "export const x = 1;\n");
  const dirty = await reportRole(harness, shipper, "shipper", OK, "OR-1", { prepared: false });
  expect(dirty.isError).toBe(true);
  expect(dirty.text).toContain("src/stray.ts");
  rmSync(join(envDir, "src/stray.ts"));
  const accepted = await reportRole(harness, shipper, "shipper", OK, "OR-1", { prepared: false });
  expect(accepted.isError).toBe(false);
});

test("a red gate sends the run back to the worker, never to the watcher", async () => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  const head = git("rev-parse", "HEAD").trim();
  await ship(harness, shipper, { command: RED });
  const reported = await reportRole(
    harness,
    shipper,
    "shipper",
    { status: "gate_failed", summary: "gate is red: boom" },
    "OR-1",
    { prepared: false },
  );
  expect(reported.isError).toBe(false);
  expect(origin!.pushes()).toEqual([]);
  expect(origin!.remoteHead()).toBe(head);
  const sent = harness.inspection.sdk.callsTo("threads.send").map((call) => JSON.stringify(call[0]));
  expect(sent.at(-1)).toContain("worker (rework)");
  const refused = await transition(harness, runId, "watcher");
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("only after shipper reports ok");
  expect(await eventsOf(harness, runId, "transition_rejected")).toMatchObject([{ reason: "condition_not_met" }]);
  const moved = await transition(harness, runId, "worker", "the gate is red");
  expect(moved.isError).toBe(false);
  expect(JSON.parse(moved.text)).toMatchObject({ rework: true, loop: "shipper>worker", count: 1 });
  expect((await getRun(harness, runId)).reworks).toContainEqual(expect.objectContaining({ loop: "shipper>worker", count: 1 }));
  expect((await comments(harness)).join("\n")).toMatch(/shipper · attempt 1 · gate_failed[\s\S]*boom/);
  await spawnRole(harness, runId, "worker");
  const prompt = (harness.inspection.sdk.callsTo("threads.spawn").at(-1)![0] as { prompt: string }).prompt;
  expect(prompt).toContain("## Rollback");
  expect(prompt).toContain("docs/orch/OR-1/ship.md");
});

test("a gate_failed report is refused while the gate is green or missing", async () => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  const failed = { status: "gate_failed", summary: "red" };
  const missing = await reportRole(harness, shipper, "shipper", failed, "OR-1", { prepared: false });
  expect(missing.isError).toBe(true);
  expect(missing.text).toContain("no gate");
  await ship(harness, shipper, { push: false });
  const green = await reportRole(harness, shipper, "shipper", failed, "OR-1", { prepared: false });
  expect(green.isError).toBe(true);
  expect(green.text).toContain("green");
  expect((await getRun(harness, runId)).steps.at(-1).status).toBe("running");
});

test("a dirty tree has no gate", async () => {
  const harness = await activate();
  const { shipper } = await atShipper(harness);
  writeFileSync(join(envDir, "src/index.ts"), "export const a = 99;\n");
  const modified = await gateTool(harness, shipper, "true");
  expect(modified.isError).toBe(true);
  expect(modified.text).toContain("src/index.ts");
  git("checkout", "--", "src/index.ts");
  writeFileSync(join(envDir, "src/new.ts"), "export const n = 1;\n");
  const untracked = await gateTool(harness, shipper, "true");
  expect(untracked.isError).toBe(true);
  expect(untracked.text).toContain("src/new.ts");
  rmSync(join(envDir, "src/new.ts"));
  expect((await gateTool(harness, shipper, "true")).gate?.state).toBe("green");
});

test("a green gate is reused for the same head and command", async () => {
  const harness = await activate();
  const { shipper } = await atShipper(harness);
  const marker = join(scratchDir(), "runs");
  const command = `node -e "require('fs').appendFileSync('${marker}', 'x')"`;
  const first = await gateTool(harness, shipper, command);
  const second = await gateTool(harness, shipper, command);
  expect(first.gate).toMatchObject({ state: "green" });
  expect(second.gate).toMatchObject({ state: "green", gateId: first.gate!.gateId, reused: true });
  expect(readFileSync(marker, "utf8")).toBe("x");
  git("commit", "-q", "--allow-empty", "-m", "next");
  const third = await gateTool(harness, shipper, command);
  expect(third.gate!.gateId).not.toBe(first.gate!.gateId);
  expect(readFileSync(marker, "utf8")).toBe("xx");
});

test("a long gate answers running and is polled", async () => {
  limits.waitMs = 50;
  const harness = await activate();
  const { shipper } = await atShipper(harness);
  const command = `node -e "setTimeout(() => {}, 600)"`;
  const first = await gateTool(harness, shipper, command);
  expect(first.gate).toMatchObject({ state: "running" });
  const other = await gateTool(harness, shipper, "true");
  expect(other.isError).toBe(true);
  expect(other.text).toContain("already running");
  const same = await gateTool(harness, shipper, command);
  expect(same.gate).toMatchObject({ state: "running", gateId: first.gate!.gateId });
  let last = await gateTool(harness, shipper);
  for (let attempt = 0; last.gate?.state === "running" && attempt < 100; attempt += 1) {
    await tick();
    last = await gateTool(harness, shipper);
  }
  expect(last.gate).toMatchObject({ state: "green", gateId: first.gate!.gateId, exitCode: 0 });
});

test("a gate that outlives its timeout is red with a timeout tail", async () => {
  limits.timeoutMs = 150;
  const harness = await activate();
  const { shipper } = await atShipper(harness);
  const answered = await gateTool(harness, shipper, `node -e "setTimeout(() => {}, 5000)"`);
  expect(answered.gate).toMatchObject({ state: "red" });
  expect(answered.gate!.tail).toContain("timeout");
});

test("a lost gate fails closed", async () => {
  limits.waitMs = 50;
  const first = await activate();
  const { runId, shipper } = await atShipper(first);
  const command = `node -e "setTimeout(() => {}, 700)"`;
  expect((await gateTool(first, shipper, command)).gate).toMatchObject({ state: "running" });
  git("push", "-q", "origin", "HEAD");
  const harness = await reloadHost(first);
  stubRunEnvironment(harness, () => ({
    id: "env-orch/OR-1",
    path: envDir,
    branchName: "bb/orch/OR-1",
    hostId: "host-1",
    status: "ready",
  }));
  await harness.runService("orch-reconcile").done;
  const refused = await reportRole(harness, shipper, "shipper", OK, "OR-1", { prepared: false });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("lost");
  const again = await gateTool(harness, shipper, command);
  expect(again.gate).toMatchObject({ state: "running" });
  let last = again;
  for (let attempt = 0; last.gate?.state === "running" && attempt < 100; attempt += 1) {
    await tick();
    last = await gateTool(harness, shipper);
  }
  expect(last.gate!.state).toBe("green");
  expect((await reportRole(harness, shipper, "shipper", OK, "OR-1", { prepared: false })).isError).toBe(false);
  expect(runId).toBeTruthy();
});

test("the fourth gate_failed return to the worker blocks the run by max_rework", async () => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  let current = shipper;
  const failGate = async () => {
    await ship(harness, current, { command: RED });
    const reported = await reportRole(harness, current, "shipper", { status: "gate_failed", summary: "red" }, "OR-1", {
      prepared: false,
    });
    expect(reported.isError).toBe(false);
  };
  await failGate();
  for (let round = 1; round <= 3; round += 1) {
    const moved = await transition(harness, runId, "worker", `round ${round}`);
    expect(JSON.parse(moved.text)).toMatchObject({ loop: "shipper>worker", count: round });
    const worker = await spawnRole(harness, runId, "worker");
    expect((await reportRole(harness, worker, "worker")).isError).toBe(false);
    expect((await transition(harness, runId, "shipper")).isError).toBe(false);
    current = await spawnRole(harness, runId, "shipper");
    await failGate();
  }
  const blocked = await transition(harness, runId, "worker", "again");
  expect(blocked.isError).toBe(true);
  expect(blocked.text).toContain("passed 3 reworks");
  expect((await getRun(harness, runId)).status).toBe("blocked");
});

test("a gate whose descendant keeps the output open is red after the timeout and frees the run", async () => {
  limits.timeoutMs = 150;
  const harness = await activate();
  const { shipper } = await atShipper(harness);
  const command = `node -e "require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 6000)'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] }); setTimeout(() => {}, 6000)"`;
  const started = Date.now();
  const answered = await gateTool(harness, shipper, command);
  expect(Date.now() - started).toBeLessThan(4_000);
  expect(answered.gate).toMatchObject({ state: "red" });
  expect(answered.gate!.tail).toContain("timeout");
  const next = await gateTool(harness, shipper, command);
  expect(next.isError).toBe(false);
  expect(next.gate).toMatchObject({ state: "red" });
  expect(next.gate!.gateId).not.toBe(answered.gate!.gateId);
});

test("the gate command is fixed by the first gate of the run", async () => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  const flagged = flagGate();
  expect((await gateTool(harness, shipper, flagged.command)).gate).toMatchObject({ state: "red" });
  const changed = await gateTool(harness, shipper, "true");
  expect(changed.isError).toBe(true);
  expect(changed.text).toContain(flagged.command);
  expect(changed.text).toContain("fixed");
  git("push", "-q", "origin", "HEAD");
  const refused = await reportRole(harness, shipper, "shipper", OK, "OR-1", { prepared: false });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("red");
  expect((await getRun(harness, runId)).gate).toMatchObject({ command: flagged.command, state: "red" });
});

test("a red gate of another command does not block an ok report", async () => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  await ship(harness, shipper);
  const head = git("rev-parse", "HEAD").trim();
  host!.bb.storage
    .database()
    .prepare(
      "INSERT INTO orch_gates (id, run_id, head, command, state, exit_code, tail, started_at, ended_at) VALUES ('other', ?, ?, 'exit 9', 'red', 9, 'x', ?, ?)",
    )
    .run(runId, head, Date.now() + 1_000, Date.now() + 1_000);
  const accepted = await reportRole(harness, shipper, "shipper", OK, "OR-1", { prepared: false });
  expect(accepted.isError).toBe(false);
});

test("a command that did not run does not fix the gate command", async () => {
  const harness = await activate();
  const { shipper } = await atShipper(harness);
  const typo = await gateTool(harness, shipper, "pnpm-chek-does-not-exist");
  expect(typo.gate).toMatchObject({ state: "red", exitCode: 127 });
  const correct = await gateTool(harness, shipper, "test 1 = 1");
  expect(correct.gate).toMatchObject({ state: "green" });
  const bypass = await gateTool(harness, shipper, "true");
  expect(bypass.isError).toBe(true);
  expect(bypass.text).toContain("test 1 = 1");
});

test("a timed out gate does not fix the gate command", async () => {
  limits.timeoutMs = 150;
  const harness = await activate();
  const { shipper } = await atShipper(harness);
  const slow = await gateTool(harness, shipper, `node -e "setTimeout(() => {}, 3000)"`);
  expect(slow.gate).toMatchObject({ state: "red", exitCode: null });
  const other = await gateTool(harness, shipper, "true");
  expect(other.gate).toMatchObject({ state: "green" });
});
