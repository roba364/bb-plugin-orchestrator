import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import {
  activate,
  gh,
  getRun,
  pass,
  spawnRole,
  startRun,
  driveTo,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { completeFixRounds, openPullRequest } from "./support/rounds";

useEngineHarness();

const PHRASE = "only push; do not run gh pr edit and do not change the title or the body";

function spawnPrompts(harness: Harness, role: string): string[] {
  return harness.inspection.sdk
    .callsTo("threads.spawn")
    .map((call) => call[0] as { prompt: string; pluginMetadata?: { role?: string } })
    .filter((request) => request.pluginMetadata?.role === role)
    .map((request) => request.prompt);
}

async function eventsOf(harness: Harness, runId: string, kind: string) {
  const run = await getRun(harness, runId);
  return run.events.filter((event: { kind: string }) => event.kind === kind).map((event: any) => event.payload);
}

test("a full update round never edits the pull request", async () => {
  const harness = await activate();
  const { runId, watcher } = await openPullRequest(harness);
  await pass(harness);
  await completeFixRounds(harness, runId, watcher, 1);
  await pass(harness);
  const calls = gh.calls();
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    expect(["pr view", "api graphql"]).toContain(call.slice(0, 2).join(" "));
    for (const word of ["edit", "create", "--title", "--body", "ready", "comment"]) expect(call).not.toContain(word);
  }
});

test("the brief of an updating shipper forbids editing the title and body", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness, "oneshot");
  await driveTo(harness, runId, "shipper");
  await spawnRole(harness, runId, "shipper");
  const first = spawnPrompts(harness, "shipper").at(-1)!;
  expect(first).not.toContain("\n## Pull request\n");
  expect(first).toContain("write the title and body once");
});

test("the brief of an updating shipper has the Pull request section", async () => {
  const harness = await activate();
  const { runId, watcher } = await openPullRequest(harness);
  await completeFixRounds(harness, runId, watcher, 1);
  const update = spawnPrompts(harness, "shipper").at(-1)!;
  expect(update).toContain("\n## Pull request\n");
  expect(update.slice(update.indexOf("\n## Pull request\n"))).toContain(PHRASE);
  expect(update).not.toContain("write the title and body once");
  expect(readFileSync("roles/shipper.md", "utf8")).toContain(PHRASE);
  expect(spawnPrompts(harness, "worker").at(-1)).not.toContain("only push");
});

test("a changed title or body is recorded", async () => {
  const harness = await activate();
  const { runId } = await openPullRequest(harness);
  gh.pr({ title: "Add export", body: "first body" });
  await pass(harness);
  expect(await eventsOf(harness, runId, "pr_text_edited")).toEqual([]);
  await pass(harness);
  expect(await eventsOf(harness, runId, "pr_text_edited")).toEqual([]);
  gh.pr({ title: "Add export", body: "second body" });
  await pass(harness);
  expect(await eventsOf(harness, runId, "pr_text_edited")).toHaveLength(1);
  await pass(harness);
  expect(await eventsOf(harness, runId, "pr_text_edited")).toHaveLength(1);
  const before = await getRun(harness, runId);
  expect(before.status).toBe("active");
  expect(before.state).toBe("watcher");
});
