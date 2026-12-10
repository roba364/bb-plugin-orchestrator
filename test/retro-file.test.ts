import { expect, test } from "vitest";

import {
  activate,
  allComments,
  LAUNCHER_PROJECT,
  seedProject,
  tool,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";
import { CARD, insertRun, RETRO_CTX, enrollRetroThread } from "./support/retro-thread";

useEngineHarness();

type Listed = { id: string; key: string; title: string; description: string | null; status: string; parentTaskId: string | null; projectId: string };

async function allTasks(harness: Harness): Promise<Listed[]> {
  const { projects } = (await harness.callRpc("listProjects", {})) as { projects: { id: string }[] };
  const all: Listed[] = [];
  for (const project of projects) {
    const { tasks } = (await harness.callRpc("listAllTasks", { projectId: project.id, activeOnly: false, sort: "manual" })) as { tasks: Listed[] };
    all.push(...tasks);
  }
  return all;
}

async function clean() {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  enrollRetroThread();
  return harness;
}

async function file(harness: Harness, patch: Record<string, unknown> = {}, ctx = RETRO_CTX) {
  const runId = (patch.runId as string | undefined) ?? insertRun("OR-9");
  const result = await tool(harness, "orch_retro_file", { ...CARD, runId, ...patch }, ctx);
  return { ...result, body: result.isError ? null : (JSON.parse(result.text) as any), runId };
}

async function setStatus(harness: Harness, key: string, status: string) {
  const found = (await allTasks(harness)).find((entry) => entry.key === key)!;
  const result = (await harness.callRpc("updateTask", { taskId: found.id, status })) as any;
  expect(result.ok).toBe(true);
}

test("a clean install creates the ORCH-RETRO epic once and returns real keys", async () => {
  const harness = await clean();
  const first = await file(harness);
  expect(first.isError, first.text).toBe(false);
  expect(first.body).toMatchObject({ status: "created", epicKey: "OR-1", cardKey: "OR-2" });
  const tasks = await allTasks(harness);
  const epic = tasks.find((entry) => entry.key === "OR-1")!;
  const card = tasks.find((entry) => entry.key === "OR-2")!;
  expect(epic).toMatchObject({ title: "ORCH-RETRO", parentTaskId: null });
  expect(card).toMatchObject({ title: CARD.title, parentTaskId: epic.id });
  expect(card.description).toContain("Dedup key: `worker:retry-loop`");
  expect(card.description).toContain(CARD.change);
  expect(card.description).toContain(CARD.controlExample);
  const second = await file(harness, { dedupKey: "reviewer:skips-gate" });
  expect(second.body).toMatchObject({ status: "created", epicKey: "OR-1", cardKey: "OR-3" });
  expect((await allTasks(harness)).filter((entry) => entry.title === "ORCH-RETRO")).toHaveLength(1);
});

test("the same dedup key from another run comments instead of creating a task", async () => {
  const harness = await clean();
  await file(harness);
  const again = await file(harness, { observation: "Seen again in another run" });
  expect(again.body).toMatchObject({ status: "commented", cardKey: "OR-2" });
  expect((await allTasks(harness)).filter((entry) => entry.parentTaskId !== null)).toHaveLength(1);
  const comments = (await allComments(harness, "OR-2")).filter((body) => body.startsWith("Retro · new case"));
  expect(comments).toHaveLength(1);
  expect(comments[0]).toContain("Seen again in another run");
  expect(comments[0]).toContain(again.runId);
});

test("analysing the same run twice does not add a second case", async () => {
  const harness = await clean();
  const first = await file(harness);
  const repeat = await file(harness, { runId: first.runId });
  expect(repeat.body).toMatchObject({ status: "duplicate_case", cardKey: "OR-2" });
  expect(await allComments(harness, "OR-2")).toHaveLength(0);
});

test("a done or canceled card is closed, an in_review card is still open", async () => {
  const harness = await clean();
  await file(harness);
  await setStatus(harness, "OR-2", "in_review");
  expect((await file(harness)).body).toMatchObject({ status: "commented", cardKey: "OR-2" });
  await setStatus(harness, "OR-2", "done");
  const fresh = await file(harness);
  expect(fresh.body).toMatchObject({ status: "created", cardKey: "OR-3" });
  await setStatus(harness, "OR-3", "canceled");
  expect((await file(harness)).body).toMatchObject({ status: "created", cardKey: "OR-4" });
});

test("an existing ORCH-RETRO epic is reused and survives a prefix rename", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  enrollRetroThread();
  const { projects } = (await harness.callRpc("listProjects", {})) as any;
  const projectId = projects[0].id as string;
  const epic = ((await harness.callRpc("createTask", { projectId, title: "ORCH-RETRO", description: "canonical" })) as any).task;
  await harness.callRpc("createTask", { projectId, title: "Pilot card", description: "by hand", parentTaskId: epic.id });
  const first = await file(harness);
  expect(first.body).toMatchObject({ status: "created", epicKey: epic.key, cardKey: "OR-3" });
  expect((await allTasks(harness)).filter((entry) => entry.title === "ORCH-RETRO")).toHaveLength(1);
  await harness.callRpc("renameProjectPrefix", { projectId, prefix: "ORX" });
  const second = await file(harness, { dedupKey: "reviewer:other" });
  expect(second.body).toMatchObject({ status: "created", epicKey: "ORX-1", cardKey: "ORX-4" });
  expect((await allTasks(harness)).filter((entry) => entry.title === "ORCH-RETRO")).toHaveLength(1);
});

test("two ORCH-RETRO epics without a stored link are refused and nothing is created", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  await seedProject(harness, "AP", null);
  enrollRetroThread();
  const { projects } = (await harness.callRpc("listProjects", {})) as any;
  for (const project of projects) await harness.callRpc("createTask", { projectId: project.id, title: "ORCH-RETRO", description: "" });
  const before = (await allTasks(harness)).length;
  const refused = await file(harness);
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("OR-1");
  expect(refused.text).toContain("AP-1");
  expect((await allTasks(harness)).length).toBe(before);
});

test("a retro thread of an app project writes into the orchestrator epic", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  await seedProject(harness, "APP", "proj_app");
  enrollRetroThread("thr-app-retro");
  const { projects } = (await harness.callRpc("listProjects", {})) as any;
  const orchestrator = projects.find((entry: any) => entry.prefix === "OR");
  await harness.callRpc("createTask", { projectId: orchestrator.id, title: "ORCH-RETRO", description: "" });
  const result = await file(harness, {}, { threadId: "thr-app-retro", projectId: "proj_app" });
  expect(result.body).toMatchObject({ status: "created", epicKey: "OR-1", cardKey: "OR-2" });
  expect((await allTasks(harness)).filter((entry) => entry.key.startsWith("APP-"))).toHaveLength(0);
});

test("without an epic the new one goes into the project linked to the retro thread's bb project", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  await seedProject(harness, "APP", "proj_app");
  enrollRetroThread("thr-app-retro");
  const result = await file(harness, {}, { threadId: "thr-app-retro", projectId: "proj_app" });
  expect(result.body).toMatchObject({ status: "created", epicKey: "APP-1" });
});

test("no linked tracker project refuses with instructions and creates nothing", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", null);
  enrollRetroThread();
  const refused = await file(harness);
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("not linked");
  expect(await allTasks(harness)).toHaveLength(0);
});

test("missing or malformed fields are refused naming the field", async () => {
  const harness = await clean();
  for (const field of ["observation", "cause", "change", "baseline", "targetMetric", "qualityGuard", "controlExample", "nextComparable", "title"]) {
    const refused = await file(harness, { [field]: field === "targetMetric" ? undefined : "  " });
    expect(refused.isError, field).toBe(true);
    expect(refused.text, field).toContain(field);
  }
  const several = await file(harness, { change: "Change the prompt\nand also the model" });
  expect(several.isError).toBe(true);
  expect(several.text).toContain("one variable");
  const empty = await file(harness, { alternatives: [] });
  expect(empty.isError).toBe(true);
  expect(empty.text).toContain("alternatives");
  expect(await allTasks(harness)).toHaveLength(0);
});

test("the dedup key is normalised and malformed keys are refused", async () => {
  const harness = await clean();
  const first = await file(harness, { dedupKey: "  Worker:Retry-Loop " });
  expect(first.body).toMatchObject({ status: "created", dedupKey: "worker:retry-loop" });
  expect((await file(harness, { dedupKey: "worker:retry-loop" })).body.status).toBe("commented");
  expect((await file(harness, { dedupKey: "has space" })).isError).toBe(true);
  expect((await file(harness, { dedupKey: "x".repeat(81) })).isError).toBe(true);
});

test("an outcome without a finding creates no task and no epic, and is idempotent", async () => {
  const harness = await clean();
  const runId = insertRun("OR-9");
  const first = await tool(harness, "orch_retro_file", { runId, outcome: "no_finding", note: "nothing stands out" }, RETRO_CTX);
  expect(JSON.parse(first.text)).toMatchObject({ status: "no_finding", repeat: false });
  const again = await tool(harness, "orch_retro_file", { runId, outcome: "no_finding", note: "nothing stands out" }, RETRO_CTX);
  expect(JSON.parse(again.text)).toMatchObject({ status: "no_finding", repeat: true });
  expect(await allTasks(harness)).toHaveLength(0);
});

test("only the retro thread may file, and the run must exist", async () => {
  const harness = await clean();
  const other = await file(harness, {}, { threadId: "thr-other", projectId: LAUNCHER_PROJECT });
  expect(other.isError).toBe(true);
  expect(other.text).toContain("bb orchestrator retro");
  const unknown = await file(harness, { runId: "no-such-run" });
  expect(unknown.isError).toBe(true);
  expect(unknown.text).toContain("no-such-run");
  expect(await allTasks(harness)).toHaveLength(0);
});

test("a sub-task titled ORCH-RETRO is not taken for the epic", async () => {
  const harness = await activate();
  await seedProject(harness, "OR", LAUNCHER_PROJECT);
  enrollRetroThread();
  const { projects } = (await harness.callRpc("listProjects", {})) as any;
  const projectId = projects[0].id as string;
  const parent = ((await harness.callRpc("createTask", { projectId, title: "Something else", description: "" })) as any).task;
  await harness.callRpc("createTask", { projectId, title: "ORCH-RETRO", description: "pilot", parentTaskId: parent.id });
  const result = await file(harness);
  expect(result.body).toMatchObject({ status: "created", epicKey: "OR-3", cardKey: "OR-4" });
  const epics = (await allTasks(harness)).filter((entry) => entry.title === "ORCH-RETRO" && entry.parentTaskId === null);
  expect(epics.map((entry) => entry.key)).toEqual(["OR-3"]);
});
