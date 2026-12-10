import { expect, test } from "vitest";

import {
  activate,
  allComments,
  LAUNCHER,
  seedEpic,
  seedTask,
  spawnRole,
  taskByKey,
  tool,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

const record = (harness: Harness, taskKey: string, decisions: string, ctx?: { threadId: string; projectId: string }) =>
  tool(harness, "orch_record_decisions", { taskKey, decisions }, ctx);

test("orch_record_decisions appends the grill decisions to the task and comments", async () => {
  const harness = await activate();
  await seedTask(harness);
  expect((await harness.runCli(["start", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  const before = (await taskByKey(harness, "OR-1")).description ?? "";
  const recorded = await record(harness, "OR-1", "- scope: export only\n- no new dependency");
  expect(recorded.isError).toBe(false);
  const after = (await taskByKey(harness, "OR-1")).description ?? "";
  expect(after.startsWith(before)).toBe(true);
  expect(after).toContain("## Decisions (grill)\n- scope: export only\n- no new dependency");
  expect((await allComments(harness)).some((body) => body.includes("no new dependency"))).toBe(true);
});

test("orch_record_decisions refuses empty text, a stranger thread and a foreign key", async () => {
  const harness = await activate();
  await seedTask(harness);
  await seedEpic(harness, { children: 1 });
  expect((await harness.runCli(["start", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  const before = (await taskByKey(harness, "OR-1")).description;
  expect((await record(harness, "OR-1", "   ").catch(() => ({ isError: true }))).isError).toBe(true);
  expect((await record(harness, "OR-1", "x", { threadId: "stranger", projectId: "proj_launcher" })).isError).toBe(true);
  expect((await record(harness, "OR-2", "x")).isError).toBe(true);
  expect((await record(harness, "OR-77", "x")).isError).toBe(true);
  expect((await taskByKey(harness, "OR-1")).description).toBe(before);
});

test("an epic Manager records decisions on the sub-task it is about to start", async () => {
  const harness = await activate();
  const { epic, children } = await seedEpic(harness, { children: 2 });
  await seedEpic(harness, { children: 1, prefix: "OT" });
  expect((await harness.runCli(["start", epic], LAUNCHER)).exitCode).toBe(0);
  expect((await record(harness, children[0]!, "first answer")).isError).toBe(false);
  expect((await record(harness, children[0]!, "second answer")).isError).toBe(false);
  const description = (await taskByKey(harness, children[0]!)).description ?? "";
  expect(description.match(/## Decisions \(grill\)/g)).toHaveLength(2);
  expect(description.indexOf("first answer")).toBeLessThan(description.indexOf("second answer"));
  expect((await record(harness, "OT-2", "x")).isError).toBe(true);
  expect((await record(harness, epic, "on the epic itself")).isError).toBe(false);
});

test("a sub-task brief carries the decisions and its epic", async () => {
  const harness = await activate();
  const { epic, children } = await seedEpic(harness, { children: 1 });
  expect((await harness.runCli(["start", epic], LAUNCHER)).exitCode).toBe(0);
  await record(harness, children[0]!, "use the cache");
  const started = await tool(harness, "orch_start_run", { taskKey: children[0]!, chain: "research", reason: "test" });
  const runId = JSON.parse(started.text).runId as string;
  await spawnRole(harness, runId, "scout");
  const brief = (harness.inspection.sdk.callsTo("threads.spawn").at(-1)?.[0] as { prompt: string }).prompt;
  expect(brief).toContain("## Decisions (grill)\nuse the cache");
  expect(brief).toContain(`## Epic\nKey: ${epic}\nTitle: OR epic\n\nOR epic body`);
  expect(brief.indexOf("## Epic")).toBeLessThan(brief.indexOf("## Worktree"));
});

test("a task without a parent has no Epic section in the brief", async () => {
  const harness = await activate();
  await seedTask(harness);
  expect((await harness.runCli(["start", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  const started = await tool(harness, "orch_start_run", { taskKey: "OR-1", chain: "research", reason: "test" });
  await spawnRole(harness, JSON.parse(started.text).runId, "scout");
  const brief = (harness.inspection.sdk.callsTo("threads.spawn").at(-1)?.[0] as { prompt: string }).prompt;
  expect(brief).not.toContain("## Epic");
});
