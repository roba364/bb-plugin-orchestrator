import { expect, test } from "vitest";

import { failedCheck } from "./support/fake-gh";
import {
  activate,
  gh,
  getRun,
  git,
  origin,
  pass,
  reportRole,
  roleCtx,
  ship,
  spawnRole,
  tool,
  transition,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { FINDINGS, openPullRequest } from "./support/rounds";

useEngineHarness();

const thread = (id: string) => ({
  id,
  isResolved: false,
  path: "src/a.ts",
  line: 3,
  comments: [{ author: "bot", body: `problem ${id}`, url: `https://github.com/acme/widgets/pull/7#${id}` }],
});

function sentTo(harness: Harness, threadId: string): string[] {
  return harness.inspection.sdk
    .callsTo("threads.send")
    .map((call) => call[0] as { threadId: string; input: { text: string }[] })
    .filter((call) => call.threadId === threadId)
    .map((call) => call.input.map((part) => part.text).join("\n"));
}

function spawns(harness: Harness): { role?: string }[] {
  return harness.inspection.sdk
    .callsTo("threads.spawn")
    .map((call) => (call[0] as { pluginMetadata?: { role?: string } }).pluginMetadata ?? {});
}

test("one round of watcher findings is exactly one push", async () => {
  const harness = await activate();
  const { runId, watcher } = await openPullRequest(harness);
  const pushesBefore = origin!.pushes().length;
  const spawnsBefore = spawns(harness).length;
  gh.threads([thread("PRRT_1"), thread("PRRT_2")]);
  gh.pr({ statusCheckRollup: [failedCheck("ci")] });
  await pass(harness);
  expect(sentTo(harness, watcher)).toHaveLength(1);
  const reported = await reportRole(harness, watcher, "watcher", { status: "fix", summary: "three findings", findings: FINDINGS });
  expect(reported.isError).toBe(false);
  expect((await transition(harness, runId, "worker", "fix the findings")).isError).toBe(false);
  const worker = await spawnRole(harness, runId, "worker");
  expect((await reportRole(harness, worker, "worker")).isError).toBe(false);
  expect((await transition(harness, runId, "shipper")).isError).toBe(false);
  const shipper = await spawnRole(harness, runId, "shipper");
  git("commit", "-q", "--allow-empty", "-m", "address findings");
  await ship(harness, shipper);
  const url = (await getRun(harness, runId)).prUrl;
  const accepted = await reportRole(harness, shipper, "shipper", { status: "ok", summary: "pushed", pr_url: url }, "OR-1", { prepared: false });
  expect(accepted.isError).toBe(false);
  expect(origin!.pushes()).toHaveLength(pushesBefore + 1);
  expect((await getRun(harness, runId)).fixPushes.used).toBe(1);
  const again = await tool(harness, "orch_report", { verdict: { status: "ok", summary: "pushed", pr_url: url } }, roleCtx(shipper));
  expect(again.isError).toBe(true);
  expect(again.text).toContain("step already reported");
  const second = await tool(harness, "orch_spawn_role", { runId, role: "shipper" });
  expect(second.isError).toBe(true);
  expect((await transition(harness, runId, "watcher")).isError).toBe(false);
  await spawnRole(harness, runId, "watcher");
  expect(spawns(harness).slice(spawnsBefore).map((entry) => entry.role)).toEqual(["worker", "shipper", "watcher"]);
  expect(gh.calls().some((call) => call.includes("edit"))).toBe(false);
});

test("a second push in one round is not counted and its report is refused", async () => {
  const harness = await activate();
  const { runId, watcher } = await openPullRequest(harness);
  await reportRole(harness, watcher, "watcher", { status: "fix", summary: "fix", findings: FINDINGS });
  await transition(harness, runId, "worker", "fix the findings");
  const worker = await spawnRole(harness, runId, "worker");
  await reportRole(harness, worker, "worker");
  await transition(harness, runId, "shipper");
  const shipper = await spawnRole(harness, runId, "shipper");
  git("commit", "-q", "--allow-empty", "-m", "first");
  await ship(harness, shipper);
  const url = (await getRun(harness, runId)).prUrl;
  const ok = { status: "ok", summary: "pushed", pr_url: url };
  expect((await reportRole(harness, shipper, "shipper", ok, "OR-1", { prepared: false })).isError).toBe(false);
  git("commit", "-q", "--allow-empty", "-m", "second");
  await ship(harness, shipper);
  const refused = await reportRole(harness, shipper, "shipper", ok, "OR-1", { prepared: false });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("step already reported");
  expect((await getRun(harness, runId)).fixPushes.used).toBe(1);
});
