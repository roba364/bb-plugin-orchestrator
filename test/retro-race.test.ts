import { expect, test } from "vitest";

import { createRunStore } from "../engine/store/runs";
import {
  activate,
  host,
  LAUNCHER_PROJECT,
  seedProject,
  tool,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { CARD, enrollRetroThread, insertRun, RETRO_CTX } from "./support/retro-thread";

useEngineHarness();

type Listed = { id: string; key: string; title: string; description: string | null; status: string; parentTaskId: string | null };

async function tasks(harness: Harness): Promise<Listed[]> {
  const { projects } = (await harness.callRpc("listProjects", {})) as { projects: { id: string }[] };
  const all: Listed[] = [];
  for (const project of projects) {
    const { tasks: listed } = (await harness.callRpc("listAllTasks", { projectId: project.id, activeOnly: false, sort: "manual" })) as { tasks: Listed[] };
    all.push(...listed);
  }
  return all;
}

async function comments(harness: Harness, taskId: string): Promise<string[]> {
  return ((await harness.callRpc("listComments", { taskId })) as any).comments.map((entry: { body: string }) => entry.body);
}

async function setup(withEpic: boolean) {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  enrollRetroThread();
  if (withEpic) {
    const { projects } = (await harness.callRpc("listProjects", {})) as any;
    await harness.callRpc("createTask", { projectId: projects[0].id, title: "ORCH-RETRO", description: "canonical" });
  }
  return harness;
}

function fileAll(harness: Harness, count: number, key = CARD.dedupKey) {
  return Promise.all(
    Array.from({ length: count }, (_, index) =>
      tool(harness, "orch_retro_file", { ...CARD, dedupKey: key, runId: insertRun(`OR-${10 + index}`), observation: `case ${index}` }, RETRO_CTX),
    ),
  );
}

for (const [label, withEpic] of [["a clean install", false], ["an existing epic", true]] as const) {
  for (const count of [2, 5]) {
    test(`${count} concurrent calls with one key leave one epic and one open card on ${label}`, async () => {
      const harness = await setup(withEpic);
      const results = await fileAll(harness, count);
      expect(results.every((entry) => !entry.isError), results.map((entry) => entry.text).join("\n")).toBe(true);
      const statuses = results.map((entry) => JSON.parse(entry.text).status as string).sort();
      expect(statuses.filter((status) => status === "created")).toHaveLength(1);
      expect(statuses.filter((status) => status === "commented")).toHaveLength(count - 1);
      const all = await tasks(harness);
      expect(all.filter((entry) => entry.title === "ORCH-RETRO")).toHaveLength(1);
      const cards = all.filter((entry) => entry.parentTaskId !== null);
      expect(cards).toHaveLength(1);
      expect((await comments(harness, cards[0]!.id)).filter((body) => body.startsWith("Retro · new case"))).toHaveLength(count - 1);
    });
  }
}

test("concurrent calls with different keys still leave one epic", async () => {
  const harness = await setup(false);
  const results = await Promise.all(
    ["worker:a", "reviewer:b", "planner:c"].map((key) =>
      tool(harness, "orch_retro_file", { ...CARD, dedupKey: key, runId: insertRun("OR-9") }, RETRO_CTX),
    ),
  );
  expect(results.every((entry) => !entry.isError)).toBe(true);
  const all = await tasks(harness);
  expect(all.filter((entry) => entry.title === "ORCH-RETRO")).toHaveLength(1);
  expect(all.filter((entry) => entry.parentTaskId !== null)).toHaveLength(3);
});

test("a stale claim whose task was created is adopted instead of duplicated", async () => {
  const harness = await setup(true);
  const first = JSON.parse((await tool(harness, "orch_retro_file", { ...CARD, runId: insertRun("OR-9") }, RETRO_CTX)).text);
  expect(first.status).toBe("created");
  const store = createRunStore(host!.bb.storage.database());
  const filed = store.cardByKey(CARD.dedupKey)!;
  host!.bb.storage.database().prepare("UPDATE orch_retro_cards SET state = 'creating', task_id = NULL, created_at = 1 WHERE id = ?").run(filed.id);
  const again = JSON.parse((await tool(harness, "orch_retro_file", { ...CARD, runId: insertRun("OR-11"), observation: "later" }, RETRO_CTX)).text);
  expect(again).toMatchObject({ status: "commented", cardKey: first.cardKey });
  expect((await tasks(harness)).filter((entry) => entry.parentTaskId !== null)).toHaveLength(1);
});

test("a stale claim without a task is dropped and the card is created", async () => {
  const harness = await setup(true);
  const store = createRunStore(host!.bb.storage.database());
  store.claimCard({ id: "ghost", dedupKey: CARD.dedupKey, fieldsJson: "{}", profileVersion: "v", baselineJson: "{}" });
  host!.bb.storage.database().prepare("UPDATE orch_retro_cards SET created_at = 1 WHERE id = 'ghost'").run();
  const result = JSON.parse((await tool(harness, "orch_retro_file", { ...CARD, runId: insertRun("OR-9") }, RETRO_CTX)).text);
  expect(result.status).toBe("created");
  expect((await tasks(harness)).filter((entry) => entry.parentTaskId !== null)).toHaveLength(1);
});

test("a fresh claim blocks a second creation", async () => {
  const harness = await setup(true);
  const store = createRunStore(host!.bb.storage.database());
  store.claimCard({ id: "inflight", dedupKey: CARD.dedupKey, fieldsJson: "{}", profileVersion: "v", baselineJson: "{}" });
  const refused = await tool(harness, "orch_retro_file", { ...CARD, runId: insertRun("OR-9") }, RETRO_CTX);
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("being created");
  expect((await tasks(harness)).filter((entry) => entry.parentTaskId !== null)).toHaveLength(0);
});

test("a stale claim is not bound to a closed card of the same key", async () => {
  const harness = await setup(true);
  const first = JSON.parse((await tool(harness, "orch_retro_file", { ...CARD, runId: insertRun("OR-9") }, RETRO_CTX)).text);
  const { task } = (await harness.callRpc("getTaskByKey", { taskKey: first.cardKey })) as any;
  await harness.callRpc("updateTask", { taskId: task.id, status: "done" });
  const second = JSON.parse((await tool(harness, "orch_retro_file", { ...CARD, runId: insertRun("OR-10") }, RETRO_CTX)).text);
  expect(second).toMatchObject({ status: "created" });
  expect(second.cardKey).not.toBe(first.cardKey);
  const store = createRunStore(host!.bb.storage.database());
  const open = store.cardByKey(CARD.dedupKey)!;
  host!.bb.storage.database().prepare("UPDATE orch_retro_cards SET state = 'creating', task_id = NULL, created_at = 1 WHERE id = ?").run(open.id);
  const third = JSON.parse((await tool(harness, "orch_retro_file", { ...CARD, runId: insertRun("OR-11"), observation: "later" }, RETRO_CTX)).text);
  expect(third).toMatchObject({ status: "commented", cardKey: second.cardKey });
  expect((await tasks(harness)).filter((entry) => entry.parentTaskId !== null)).toHaveLength(2);
});
