import { expect, test } from "vitest";

import {
  activate,
  comments,
  driveTo,
  gh,
  getRun,
  PR_URL,
  reportRole,
  spawnRole,
  startRun,
  tool,
  transition,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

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

function sent(harness: Harness): string[] {
  return harness.inspection.sdk.callsTo("threads.send").map((call) => JSON.stringify(call[0]));
}

test("the PR URL of the report is stored as is", async () => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  const url = "https://github.com/acme/widgets/pull/12";
  const reported = await reportRole(harness, shipper, "shipper", { status: "ok", summary: "PR is ready", pr_url: url });
  expect(reported.isError).toBe(false);
  expect((await getRun(harness, runId)).prUrl).toBe(url);
  expect((await comments(harness)).join("\n")).toContain(url);
  expect(sent(harness).at(-1)).toContain("Allowed next: watcher");
  expect(gh.calls()).toEqual([]);
});

const BAD_URLS: [string, Record<string, unknown>][] = [
  ["no pr_url", {}],
  ["empty string", { pr_url: "" }],
  ["http", { pr_url: "https://github.com/acme/widgets/pull/7".replace("https", "http") }],
  ["other host", { pr_url: "https://gitlab.com/acme/widgets/pull/7" }],
  ["issue url", { pr_url: "https://github.com/acme/widgets/issues/7" }],
  ["non numeric number", { pr_url: "https://github.com/acme/widgets/pull/abc" }],
  ["files tail", { pr_url: "https://github.com/acme/widgets/pull/7/files" }],
  ["trailing slash", { pr_url: "https://github.com/acme/widgets/pull/7/" }],
  ["query", { pr_url: "https://github.com/acme/widgets/pull/7?diff=split" }],
  ["spaces", { pr_url: "https://github.com/acme/widgets/pull/7 " }],
  ["inner spaces", { pr_url: "https://github.com/acme/wid gets/pull/7" }],
];

test.each(BAD_URLS)("an ok report without a GitHub PR URL is refused in the shipper thread: %s", async (_name, extra) => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  const messages = sent(harness).length;
  const commentsBefore = (await comments(harness)).length;
  const refused = await reportRole(harness, shipper, "shipper", { status: "ok", summary: "PR is ready", ...extra });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("https://github.com/<owner>/<repo>/pull/<number>");
  const run = await getRun(harness, runId);
  expect(run.prUrl).toBeNull();
  expect(run.steps.at(-1)).toMatchObject({ role: "shipper", status: "running" });
  expect(await eventsOf(harness, runId, "report_invalid")).toHaveLength(1);
  expect((await comments(harness)).length).toBe(commentsBefore);
  expect(sent(harness)).toHaveLength(messages);
  expect(gh.calls()).toEqual([]);
  const fixed = await reportRole(harness, shipper, "shipper", { status: "ok", summary: "PR is ready", pr_url: PR_URL });
  expect(fixed.isError).toBe(false);
  expect((await getRun(harness, runId)).prUrl).toBe(PR_URL);
});

test("a blocked shipper cannot move to the watcher", async () => {
  const harness = await activate();
  const { runId, shipper } = await atShipper(harness);
  const blocked = await reportRole(harness, shipper, "shipper", { status: "blocked", summary: "wiki guard fails" });
  expect(blocked.isError).toBe(false);
  const refused = await transition(harness, runId, "watcher");
  expect(refused.isError).toBe(true);
  expect(await eventsOf(harness, runId, "transition_rejected")).toMatchObject([
    { reason: "condition_not_met", required: "ok", actual: "blocked" },
  ]);
  expect((await getRun(harness, runId)).prUrl).toBeNull();
  expect((await tool(harness, "orch_finish", { runId, status: "blocked", reason: "wiki guard fails" })).isError).toBe(false);
  expect(await getRun(harness, runId)).toMatchObject({ status: "blocked" });
});
