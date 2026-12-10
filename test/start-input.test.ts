import { expect, test } from "vitest";

import {
  activate,
  allComments,
  LAUNCHER,
  LAUNCHER_PROJECT,
  launch,
  runCreates,
  seedProject,
  seedTask,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

function spawned(harness: Harness) {
  return harness.inspection.sdk.callsTo("threads.spawn").map((call) => call[0] as any);
}

async function taskOf(harness: Harness, taskKey: string) {
  return ((await harness.callRpc("getTaskByKey", { taskKey })) as any).task as {
    key: string;
    title: string;
    description: string | null;
    status: string;
  } | null;
}

async function freeTextWorkspace(harness: Harness) {
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
}

test("free text creates a task before the Manager starts", async () => {
  const harness = await activate();
  await freeTextWorkspace(harness);
  let seenAtSpawn: unknown = "unset";
  harness.sdk.stub("threads.spawn", async () => {
    seenAtSpawn = (await taskOf(harness, "OR-1"))?.key ?? null;
    return { id: "thr-1" };
  });
  const result = await harness.runCli(["start", "Fix the export hang on large boards"], LAUNCHER);
  expect(result.exitCode).toBe(0);
  expect(seenAtSpawn).toBe("OR-1");
  expect(await taskOf(harness, "OR-1")).toMatchObject({
    title: "Fix the export hang on large boards",
    status: "backlog",
  });
  const call = spawned(harness)[0];
  expect(call.prompt).toContain("Key: OR-1");
  expect(call.pluginMetadata).toMatchObject({ role: "manager", taskKey: "OR-1" });
  expect(runCreates(harness)).toHaveLength(0);
});

test("a multi-line text keeps its first line as the title and the whole text as the description", async () => {
  const harness = await activate();
  await freeTextWorkspace(harness);
  const text = "\n  Fix the export hang  \nIt freezes on boards with 5000 cards.\nSteps: open the big board.";
  expect((await harness.runCli(["start", text], LAUNCHER)).exitCode).toBe(0);
  const created = await taskOf(harness, "OR-1");
  expect(created?.title).toBe("Fix the export hang");
  expect(created?.description).toBe(text.trim());
});

test("a text longer than 80 characters gets a truncated title and the full description", async () => {
  const harness = await activate();
  await freeTextWorkspace(harness);
  const text = `Investigate ${"very ".repeat(30)}slow export`;
  expect((await harness.runCli(["start", text], LAUNCHER)).exitCode).toBe(0);
  const created = await taskOf(harness, "OR-1");
  expect(created!.title.length).toBeLessThanOrEqual(80);
  expect(text.startsWith(created!.title.replace(/…$/, ""))).toBe(true);
  expect(created?.description).toBe(text);
});

test("a short single-line text gets the text as the title and no description", async () => {
  const harness = await activate();
  await freeTextWorkspace(harness);
  expect((await harness.runCli(["start", "Why does export hang", "on", "big boards"], LAUNCHER)).exitCode).toBe(0);
  expect(await taskOf(harness, "OR-1")).toMatchObject({ title: "Why does export hang on big boards", description: "" });
});

test("free text in a launcher project with no linked tracker project is refused and creates nothing", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", "proj_elsewhere");
  const result = await harness.runCli(["start", "Fix the export hang"], LAUNCHER);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("bb orchestrator task create");
  expect(await taskOf(harness, "OR-1")).toBeNull();
  expect(spawned(harness)).toHaveLength(0);
});

test("free text with several linked tracker projects is refused and creates nothing", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  await seedProject(harness, "OT", LAUNCHER_PROJECT);
  const result = await harness.runCli(["start", "Fix the export hang"], LAUNCHER);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("several");
  expect(await taskOf(harness, "OR-1")).toBeNull();
  expect(await taskOf(harness, "OT-1")).toBeNull();
  expect(spawned(harness)).toHaveLength(0);
});

test("a key that does not exist is refused and is not turned into a task", async () => {
  const harness = await activate();
  await freeTextWorkspace(harness);
  const result = await harness.runCli(["start", "OR-99"], LAUNCHER);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("OR-99");
  expect(await taskOf(harness, "OR-1")).toBeNull();
  expect(spawned(harness)).toHaveLength(0);
});

test("an empty argument shows usage", async () => {
  const harness = await activate();
  await freeTextWorkspace(harness);
  for (const argv of [["start"], ["start", "   "], ["start", "--chain", "implement"], ["start", "--chain"]]) {
    const result = await harness.runCli(argv, LAUNCHER);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("usage");
  }
  expect(spawned(harness)).toHaveLength(0);
  expect(await taskOf(harness, "OR-1")).toBeNull();
});

test("without --chain the Manager triages", async () => {
  const harness = await activate();
  await launch(harness);
  const prompt = spawned(harness)[0].prompt as string;
  expect(prompt).toContain("Chain: choose by triage");
  expect(prompt).not.toContain("Chain: research");
  expect(prompt).toContain("Mode: task");
});

for (const argv of [
  ["start", "OR-1", "--chain", "implement"],
  ["start", "--chain", "implement", "OR-1"],
]) {
  test(`--chain fixes the chain for the Manager (${argv.slice(1).join(" ")})`, async () => {
    const harness = await activate();
    await launch(harness, argv);
    expect(spawned(harness)[0].prompt).toContain("Chain: implement (fixed by the user)");
  });
}

test("unknown --chain is refused before any Manager starts", async () => {
  const harness = await activate();
  await seedTask(harness);
  for (const argv of [
    ["start", "OR-1", "--chain", "nope"],
    ["start", "--chain", "nope", "OR-1"],
  ]) {
    const result = await harness.runCli(argv, LAUNCHER);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("research");
  }
  expect(spawned(harness)).toHaveLength(0);
  expect(await allComments(harness)).toEqual([]);
});
