import { appendFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { expect, test, vi } from "vitest";

import { MANAGER_GRACE_MS } from "../engine/manager-recovery";

import {
  activate,
  allComments,
  envDir,
  getRun,
  host,
  launch,
  managerDir,
  managerGit,
  reportRole,
  runCreates,
  seedEpic,
  seedTask,
  spawnRole,
  startRun,
  tool,
  LAUNCHER,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

function created(harness: Harness) {
  return harness.inspection.sdk
    .callsTo("environments.experimental_create")
    .map((call) => call[0] as any)
    .filter((input) => input.name.startsWith("orch-manager/"));
}

test("the Manager gets its own checkout", async () => {
  const harness = await activate();
  await launch(harness);
  expect(created(harness)).toMatchObject([{ projectId: "proj_linked", name: "orch-manager/OR-1", hold: "user", wait: true }]);
  expect(harness.inspection.sdk.callsTo("threads.spawn")[0]?.[0]).toMatchObject({
    environment: { type: "reuse", environmentId: "env-orch-manager/OR-1" },
  });
  expect(runCreates(harness)).toHaveLength(0);
  expect(harness.inspection.sdk.callsTo("environments.delete")).toHaveLength(0);
});

test("a failed Manager spawn removes its checkout", async () => {
  const harness = await activate();
  await seedTask(harness);
  harness.sdk.stub("threads.spawn", () => {
    throw new Error("no capacity");
  });
  const result = await harness.runCli(["start", "OR-1"], LAUNCHER);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("no capacity");
  expect(harness.inspection.sdk.callsTo("environments.delete")).toMatchObject([[{ environmentId: "env-orch-manager/OR-1" }]]);
});

test("a Manager checkout without a readable HEAD refuses the start", async () => {
  const harness = await activate();
  await seedTask(harness);
  rmSync(join(managerDir, ".git"), { recursive: true, force: true });
  const result = await harness.runCli(["start", "OR-1"], LAUNCHER);
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr).toContain("HEAD");
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(0);
  expect(harness.inspection.sdk.callsTo("environments.delete")).toMatchObject([[{ environmentId: "env-orch-manager/OR-1" }]]);
});

test("a Manager checkout that never becomes ready refuses the start and is removed", async () => {
  const harness = await activate();
  await seedTask(harness);
  const broken = { id: "env-orch-manager/OR-1", path: null, branchName: null, hostId: "host-1", status: "error" };
  harness.sdk.stub("environments.experimental_create", () => broken);
  harness.sdk.stub("environments.get", () => broken);
  const result = await harness.runCli(["start", "OR-1"], LAUNCHER);
  expect(result.exitCode).not.toBe(0);
  expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(0);
  expect(harness.inspection.sdk.callsTo("environments.delete")).toHaveLength(1);
});

const FILE = "src/index.ts";

type Edit = { name: string; apply: () => void; paths: string[] };

const EDITS: Edit[] = [
  { name: "a modified tracked file", apply: () => writeFileSync(join(managerDir, FILE), "export const a = 99;\n"), paths: [FILE] },
  {
    name: "a staged change",
    apply: () => {
      writeFileSync(join(managerDir, FILE), "export const a = 5;\n");
      managerGit("add", FILE);
    },
    paths: [FILE],
  },
  { name: "a deleted file", apply: () => rmSync(join(managerDir, "src/util.ts")), paths: ["src/util.ts"] },
  { name: "a renamed file", apply: () => managerGit("mv", "src/util.ts", "src/helper.ts"), paths: ["src/helper.ts"] },
  { name: "a new untracked file", apply: () => writeFileSync(join(managerDir, "scratch.ts"), "x\n"), paths: ["scratch.ts"] },
  { name: "a commit on the branch", apply: () => void managerGit("commit", "-q", "--allow-empty", "-m", "sneaky"), paths: [] },
  { name: "a branch switch", apply: () => void managerGit("switch", "-q", "-c", "elsewhere"), paths: [] },
];

const MANAGER = { threadId: "thr-1", projectId: "proj_launcher" };

async function attention(harness: Harness): Promise<number> {
  return ((await harness.callRpc("attention")) as { needsYou: number }).needsYou;
}

async function events(harness: Harness, runId: string, kind: string) {
  return (await getRun(harness, runId)).events.filter((event: any) => event.kind === kind).map((event: any) => event.payload);
}

for (const edit of EDITS) {
  test(`a change in the Manager checkout blocks the run: ${edit.name}`, async () => {
    const harness = await activate();
    const { runId } = await startRun(harness);
    expect((await tool(harness, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(false);
    const cards = await attention(harness);
    const spawns = harness.inspection.sdk.callsTo("threads.spawn").length;
    edit.apply();
    const refused = await tool(harness, "orch_transition", { runId, to: "done" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("Manager checkout");
    for (const path of edit.paths) expect(refused.text).toContain(path);
    expect(await getRun(harness, runId)).toMatchObject({ status: "blocked", state: "blocked" });
    expect(await attention(harness)).toBe(cards + 1);
    expect((await allComments(harness)).join("\n")).toContain("Run blocked");
    const [dirty] = await events(harness, runId, "manager_checkout_dirty");
    expect(dirty).toMatchObject({ headChanged: edit.paths.length === 0 });
    expect(dirty.files).toEqual(edit.paths);
    const after = await tool(harness, "orch_spawn_role", { runId, role: "scout" });
    expect(after.isError).toBe(true);
    expect(harness.inspection.sdk.callsTo("threads.spawn")).toHaveLength(spawns);
    expect(await attention(harness)).toBe(cards + 1);
  });
}

async function everyTool(harness: Harness, runId: string, epic: string) {
  return [
    await tool(harness, "orch_start_run", { taskKey: "OR-2", chain: "research", reason: "x" }),
    await tool(harness, "orch_next_task", { epicKey: epic }),
    await tool(harness, "orch_get_task", { taskKey: "OR-2" }),
    await tool(harness, "orch_record_decisions", { taskKey: "OR-2", decisions: "x" }),
    await tool(harness, "orch_spawn_role", { runId, role: "scout" }),
    await tool(harness, "orch_transition", { runId, to: "done" }),
    await tool(harness, "orch_finish", { runId, status: "blocked", reason: "x" }),
  ];
}

test("a clean checkout lets every Manager tool through", async () => {
  const harness = await activate();
  const { epic } = await seedEpic(harness, { children: 2 });
  expect((await harness.runCli(["start", epic], LAUNCHER)).exitCode).toBe(0);
  const first = await tool(harness, "orch_start_run", { taskKey: "OR-2", chain: "research", reason: "x" });
  const runId = JSON.parse(first.text).runId as string;
  for (const result of await everyTool(harness, runId, epic)) expect(result.text).not.toContain("Manager checkout");
});

test("every Manager tool refuses a dirty checkout", async () => {
  const harness = await activate();
  const { epic } = await seedEpic(harness, { children: 2 });
  expect((await harness.runCli(["start", epic], LAUNCHER)).exitCode).toBe(0);
  const first = await tool(harness, "orch_start_run", { taskKey: "OR-2", chain: "research", reason: "x" });
  const runId = JSON.parse(first.text).runId as string;
  writeFileSync(join(managerDir, "scratch.ts"), "x\n");
  for (const result of await everyTool(harness, runId, epic)) {
    expect(result.isError).toBe(true);
    expect(result.text).toContain("Manager checkout");
  }
});

test("a dirty checkout without an active run refuses the call and raises one card", async () => {
  const harness = await activate();
  const { epic } = await seedEpic(harness, { children: 2 });
  expect((await harness.runCli(["start", epic], LAUNCHER)).exitCode).toBe(0);
  const cards = await attention(harness);
  writeFileSync(join(managerDir, "scratch.ts"), "x\n");
  for (const call of [
    () => tool(harness, "orch_start_run", { taskKey: "OR-2", chain: "research", reason: "x" }),
    () => tool(harness, "orch_next_task", { epicKey: epic }),
    () => tool(harness, "orch_record_decisions", { taskKey: "OR-2", decisions: "x" }),
  ]) {
    const refused = await call();
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("scratch.ts");
  }
  expect(runCreates(harness)).toHaveLength(0);
  expect(await attention(harness)).toBe(cards + 1);
  writeFileSync(join(managerDir, "second.ts"), "y\n");
  expect((await tool(harness, "orch_next_task", { epicKey: epic })).isError).toBe(true);
  expect(await attention(harness)).toBe(cards + 2);
  rmSync(join(managerDir, "scratch.ts"));
  rmSync(join(managerDir, "second.ts"));
  expect((await tool(harness, "orch_next_task", { epicKey: epic })).isError).toBe(false);
  writeFileSync(join(managerDir, "scratch.ts"), "x\n");
  expect((await tool(harness, "orch_next_task", { epicKey: epic })).isError).toBe(true);
  expect(await attention(harness)).toBe(cards + 3);
});

test("an ignored file is not a change", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  appendFileSync(join(managerDir, ".git/info/exclude"), "ignored.log\n");
  writeFileSync(join(managerDir, "ignored.log"), "noise\n");
  expect((await tool(harness, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(false);
});

test("a git failure fails closed and the call passes again after the repair", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  const cards = await attention(harness);
  const before = await getRun(harness, runId);
  harness.sdk.stub("environments.get", () => {
    throw new Error("environment service down");
  });
  const refused = await tool(harness, "orch_spawn_role", { runId, role: "scout" });
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain("environment service down");
  const after = await getRun(harness, runId);
  expect(after.status).toBe("active");
  expect(after.steps).toEqual(before.steps);
  expect(await events(harness, runId, "manager_check_failed")).toMatchObject([{ reason: expect.stringContaining("environment service down") }]);
  expect(await attention(harness)).toBe(cards);
  harness.sdk.stub("environments.get", ({ environmentId }: { environmentId: string }) => ({
    id: environmentId,
    path: environmentId.startsWith("env-orch-manager/") ? managerDir : envDir,
    branchName: "b",
    hostId: "host-1",
    status: "ready",
  }));
  expect((await tool(harness, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(false);
});

test("an unreadable repository, a missing path and an old Manager row fail closed", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  const stubGet = (path: string | null) =>
    harness.sdk.stub("environments.get", ({ environmentId }: { environmentId: string }) => ({
      id: environmentId,
      path: environmentId.startsWith("env-orch-manager/") ? path : envDir,
      branchName: "b",
      hostId: "host-1",
      status: "ready",
    }));
  stubGet(null);
  expect((await tool(harness, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(true);
  stubGet(managerDir);
  const db = host!.bb.storage.database();
  db.prepare("UPDATE orch_managers SET checkout_env_id = NULL").run();
  const oldRow = await tool(harness, "orch_spawn_role", { runId, role: "scout" });
  expect(oldRow.isError).toBe(true);
  expect(oldRow.text).toContain("start a new Manager");
  db.prepare("UPDATE orch_managers SET checkout_env_id = 'env-orch-manager/OR-1', checkout_base_sha = NULL").run();
  expect((await tool(harness, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(true);
  rmSync(join(managerDir, ".git"), { recursive: true, force: true });
  const unreadable = await tool(harness, "orch_spawn_role", { runId, role: "scout" });
  expect(unreadable.isError).toBe(true);
  expect(await events(harness, runId, "manager_check_failed")).toHaveLength(4);
  expect((await getRun(harness, runId)).status).toBe("active");
});

test("role threads are not checked", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  const scout = await spawnRole(harness, runId, "scout");
  writeFileSync(join(managerDir, "scratch.ts"), "x\n");
  expect((await reportRole(harness, scout, "scout")).isError).toBe(false);
  expect((await getRun(harness, runId)).status).toBe("active");
});

test("the run worktree is never inspected as the Manager checkout", async () => {
  const harness = await activate();
  const { runId } = await startRun(harness);
  writeFileSync(join(envDir, "worktree-edit.ts"), "x\n");
  const spawned = await tool(harness, "orch_spawn_role", { runId, role: "scout" });
  expect(spawned.isError).toBe(false);
  expect((await getRun(harness, runId)).status).toBe("active");
});

test("a failed Needs you card is raised again by the next call with the same changes", async () => {
  const harness = await activate();
  const { epic } = await seedEpic(harness, { children: 2 });
  expect((await harness.runCli(["start", epic], LAUNCHER)).exitCode).toBe(0);
  const cards = await attention(harness);
  writeFileSync(join(managerDir, "scratch.ts"), "x\n");
  const db = host!.bb.storage.database();
  db.exec("ALTER TABLE items RENAME TO items_hidden");
  const failed = await tool(harness, "orch_next_task", { epicKey: epic });
  expect(failed.isError).toBe(true);
  expect(failed.text).toContain("scratch.ts");
  db.exec("ALTER TABLE items_hidden RENAME TO items");
  expect(await attention(harness)).toBe(cards);
  const again = await tool(harness, "orch_next_task", { epicKey: epic });
  expect(again.isError).toBe(true);
  expect(await attention(harness)).toBe(cards + 1);
  expect((await tool(harness, "orch_next_task", { epicKey: epic })).isError).toBe(true);
  expect(await attention(harness)).toBe(cards + 1);
});

test("a replaced Manager with a dirty checkout is refused without a Needs you card", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now());
  const harness = await activate();
  const { runId } = await startRun(harness, "research");
  const lostAt = Date.now();
  harness.sdk.stub("threads.events.list", () => []);
  harness.sdk.stub("threads.interactions.list", () => []);
  harness.sdk.stub("threads.get", ({ threadId }: { threadId: string }) =>
    makeThreadResponse({
      id: threadId,
      status: threadId === "thr-1" ? "error" : "active",
      updatedAt: threadId === "thr-1" ? lostAt : Date.now(),
      parentThreadId: "launcher",
    }),
  );
  vi.setSystemTime(Date.now() + MANAGER_GRACE_MS + 60_000);
  await harness.runSchedule("orch-sweep");
  expect(await getRun(harness, runId)).toMatchObject({ status: "active", managerThreadId: "thr-2" });
  writeFileSync(join(managerDir, "scratch.ts"), "x\n");
  const cards = await attention(harness);
  const calls: [string, unknown][] = [
    ["orch_spawn_role", { runId, role: "scout" }],
    ["orch_start_run", { taskKey: "OR-1", chain: "research", reason: "x" }],
    ["orch_get_task", { taskKey: "OR-1" }],
  ];
  for (const [name, input] of calls) {
    const refused = await tool(harness, name, input);
    expect(refused.isError, name).toBe(true);
    expect(refused.text, name).toContain("not the");
    expect(refused.text, name).not.toContain("Manager checkout");
  }
  expect(await attention(harness)).toBe(cards);
  expect(await events(harness, runId, "manager_checkout_dirty")).toEqual([]);
  expect((await tool(harness, "orch_spawn_role", { runId, role: "scout" })).isError).toBe(true);
  expect(await attention(harness)).toBe(cards);
});
