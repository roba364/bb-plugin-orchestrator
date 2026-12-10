import { expect, test } from "vitest";

import {
  activate,
  createTaskText,
  LAUNCHER,
  managerPrompts,
  runCreates,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

async function count(harness: Harness): Promise<number> {
  const { projects } = (await harness.callRpc("listProjects", {})) as { projects: { id: string }[] };
  let total = 0;
  for (const project of projects) {
    total += ((await harness.callRpc("listAllTasks", { projectId: project.id, activeOnly: false, sort: "manual" })) as any).tasks.length;
  }
  return total;
}

async function epicWithCards(harness: Harness, cards = 2) {
  const epic = await createTaskText(harness, { title: "ORCH-RETRO", description: "canonical" });
  for (let index = 0; index < cards; index += 1) {
    await createTaskText(harness, { title: `Card ${index + 1}`, description: "card", parentTaskId: epic.id });
  }
  return epic;
}

const spawnedCount = (harness: Harness) => harness.inspection.sdk.callsTo("threads.spawn").length;

test("the literal ORCH-RETRO starts a Manager on the canonical epic without creating tasks", async () => {
  const harness = await activate();
  await epicWithCards(harness);
  const before = await count(harness);
  const result = await harness.runCli(["start", "ORCH-RETRO"], LAUNCHER);
  expect(result.exitCode, result.stderr).toBe(0);
  const prompt = managerPrompts(harness)[0]!;
  expect(prompt).toContain("Key: OR-1");
  expect(prompt).toContain("Mode: epic");
  expect(await count(harness)).toBe(before);
});

test("two consecutive starts do not add tasks, in any case or spacing", async () => {
  const harness = await activate();
  await epicWithCards(harness);
  const before = await count(harness);
  for (const argv of [["start", "ORCH-RETRO"], ["start", "orch-retro"], ["start", "  ORCH-RETRO  "]]) {
    expect((await harness.runCli(argv, LAUNCHER)).exitCode, argv.join(" ")).toBe(0);
  }
  expect(managerPrompts(harness)).toHaveLength(3);
  for (const prompt of managerPrompts(harness)) expect(prompt).toContain("Key: OR-1");
  expect(await count(harness)).toBe(before);
});

test("the actual key of the epic works the same way", async () => {
  const harness = await activate();
  await epicWithCards(harness);
  const before = await count(harness);
  expect((await harness.runCli(["start", "OR-1"], LAUNCHER)).exitCode).toBe(0);
  expect(managerPrompts(harness)[0]).toContain("Mode: epic");
  expect(await count(harness)).toBe(before);
});

test("without an epic the literal is refused and no task, checkout or Manager is created", async () => {
  const harness = await activate();
  await createTaskText(harness, { title: "Something else", description: "x" });
  const before = await count(harness);
  const result = await harness.runCli(["start", "ORCH-RETRO"], LAUNCHER);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("no ORCH-RETRO epic yet: run /orchestrator-retro first");
  expect(await count(harness)).toBe(before);
  expect(spawnedCount(harness)).toBe(0);
  expect(harness.inspection.sdk.callsTo("environments.experimental_create")).toHaveLength(0);
  expect(runCreates(harness)).toHaveLength(0);
});

test("an epic without cards is refused", async () => {
  const harness = await activate();
  await epicWithCards(harness, 0);
  const result = await harness.runCli(["start", "ORCH-RETRO"], LAUNCHER);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("no cards");
  expect(spawnedCount(harness)).toBe(0);
});

test("two ORCH-RETRO epics are refused with their keys", async () => {
  const harness = await activate();
  await epicWithCards(harness, 1);
  await createTaskText(harness, { title: "ORCH-RETRO", description: "second", prefix: "OR" });
  const result = await harness.runCli(["start", "ORCH-RETRO"], LAUNCHER);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("OR-1");
  expect(result.stderr).toContain("OR-3");
  expect(spawnedCount(harness)).toBe(0);
});

test("a longer text that only mentions ORCH-RETRO is still free text", async () => {
  const harness = await activate();
  await epicWithCards(harness);
  const before = await count(harness);
  const result = await harness.runCli(["start", "Review ORCH-RETRO cards"], LAUNCHER);
  expect(result.exitCode, result.stderr).toBe(1);
  expect(await count(harness)).toBe(before);
});
