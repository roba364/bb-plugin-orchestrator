import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, expect, test } from "vitest";
import plugin, { rpcContract } from "../server";

let host: ReturnType<typeof createFakePluginHost> | undefined;

async function activate() {
  host = createFakePluginHost({
    pluginId: "orchestrator",
    settings: { directWorktree: false },
  });
  await plugin(host.bb);
  return host.harness;
}

afterEach(async () => {
  await host?.harness.lifecycle.dispose();
  host = undefined;
});

test("registers no chief_ tools", async () => {
  const { inspection } = await activate();
  const chiefTools = inspection.registrations.agentTools
    .map((tool) => tool.name)
    .filter((name) => name.startsWith("chief_"));
  expect(chiefTools).toEqual([]);
});

test("registers the orchestrator tools and a configuration provider", async () => {
  const { inspection } = await activate();
  expect(inspection.registrations.agentTools.map((tool) => tool.name).sort()).toEqual([
    "orch_ab_grade",
    "orch_ab_retro_report",
    "orch_finish",
    "orch_gate",
    "orch_get_task",
    "orch_metrics",
    "orch_next_task",
    "orch_record_decisions",
    "orch_report",
    "orch_retro_file",
    "orch_retro_verify",
    "orch_run_case",
    "orch_spawn_role",
    "orch_start_run",
    "orch_transition",
  ]);
  expect(inspection.registrations.agentConfigurationProvider).not.toBeNull();
});

test("registers the orchestrator CLI without chief", async () => {
  const { inspection } = await activate();
  const cli = inspection.registrations.cli;
  expect(cli?.name).toBe("orchestrator");
  expect(cli?.commands.map((command) => command.name)).not.toContain("chief");
  expect(cli?.commands.map((command) => command.usage).join("\n")).not.toContain("command-center");
});

test("exposes no Chief RPC and keeps the board", async () => {
  const { inspection } = await activate();
  const { rpcMethods } = inspection.registrations;
  const removed = ["workflows", "state", "ensureChief", "adoptChief", "setRetired", "dispatchPreference"];
  expect(rpcMethods.filter((method) => removed.includes(method))).toEqual([]);
  expect(rpcMethods).toEqual(expect.arrayContaining([
    "board", "list", "answer", "dismiss", "snooze", "attention", "moveCard",
    "addRequest", "dispatchRequest", "wakeTask", "archiveCard",
  ]));
});

test("ask lands in Needs you", async () => {
  const harness = await activate();
  const before = rpcContract.attention.output.parse(await harness.callRpc("attention"));
  const result = await harness.runCli(["ask", "--task", "T-1", "--question", "Ship it?"]);
  expect(result.exitCode).toBe(0);
  expect(await harness.callRpc("attention")).toMatchObject({ needsYou: before.needsYou + 1 });
  expect(await harness.callRpc("board")).toMatchObject({
    cards: expect.arrayContaining([
      expect.objectContaining({ lane: "needs_you", question: expect.objectContaining({ question: "Ship it?" }) }),
    ]),
  });
});

test("review lands in the review lane", async () => {
  const harness = await activate();
  const result = await harness.runCli([
    "review", "--task", "T-1", "--question", "Look", "--url", "https://example.com/pr/1",
  ]);
  expect(result.exitCode).toBe(0);
  expect(await harness.callRpc("board")).toMatchObject({
    cards: expect.arrayContaining([
      expect.objectContaining({
        lane: "in_review",
        question: expect.objectContaining({ question: "Look", reviewUrl: "https://example.com/pr/1" }),
      }),
    ]),
  });
});

test("dispatch spawns one worker with an orchestrator brief", async () => {
  const harness = await activate();
  harness.sdk.stub("projects.list", () => [{ id: "proj-1", name: "Project One" }]);
  harness.sdk.stub("threads.spawn", () => ({ id: "thr-worker" }));
  const { id } = rpcContract.addRequest.output.parse(
    await harness.callRpc("addRequest", { title: "Do X", projectId: "proj-1" }),
  );
  expect(await harness.callRpc("dispatchRequest", { id })).toMatchObject({ ok: true, threadId: "thr-worker" });
  const calls = harness.sdk.callsTo("threads.spawn");
  expect(calls).toHaveLength(1);
  expect(calls[0]?.[0]).toMatchObject({
    prompt: expect.stringContaining("bb orchestrator ack"),
  });
  expect(calls[0]?.[0]).toMatchObject({
    prompt: expect.not.stringMatching(/command-center|chief|graph_studio/i),
  });
});

async function dispatchedCard(harness: Awaited<ReturnType<typeof activate>>) {
  const task = { title: "Do X", key: "T-1" };
  harness.sdk.stub("projects.list", () => [{ id: "proj-1", name: "Project One" }]);
  for (const argv of [
    ["task", "project", "create", "--name", "Tasks", "--prefix", "T"],
    ["task", "create", "--project", "T", "--title", task.title],
    ["task", "update", task.key, "--status", "in_progress"],
  ]) {
    expect(await harness.runCli(argv)).toMatchObject({ exitCode: 0 });
  }
  harness.sdk.stub("threads.get", ({ threadId }: { threadId: string }) => ({
    id: threadId,
    title: threadId,
    titleFallback: null,
    providerId: "claude-code",
    status: "idle",
    environmentId: null,
    deletedAt: null,
  }));
  harness.sdk.stub("threads.spawn", () => ({ id: "thr_original" }));
  harness.sdk.stub("threads.archive", () => undefined);
  const { id } = rpcContract.addRequest.output.parse(
    await harness.callRpc("addRequest", { title: task.title, projectId: "proj-1" }),
  );
  expect(await harness.callRpc("dispatchRequest", { id })).toMatchObject({ ok: true, threadId: "thr_original" });
  expect(await harness.runCli(["ack", id, "--task-key", task.key])).toMatchObject({ exitCode: 0 });
  expect(await harness.runCli(["task", "attach", task.key, "--thread", "thr_original"])).toMatchObject({ exitCode: 0 });
  harness.sdk.stub("threads.spawn", () => ({ id: "thr_replacement" }));
  return { cardId: id, taskKey: task.key };
}

async function attachThread(harness: Awaited<ReturnType<typeof activate>>, taskKey: string, threadId: string) {
  expect(await harness.runCli(["task", "attach", taskKey, "--thread", threadId])).toMatchObject({ exitCode: 0 });
}

async function detachThread(harness: Awaited<ReturnType<typeof activate>>, taskKey: string, threadId: string) {
  expect(await harness.runCli(["task", "detach", taskKey, "--thread", threadId])).toMatchObject({ exitCode: 0 });
}

test("wake archives the previous Orchestrator worker and leaves the foreign task thread alone", async () => {
  const harness = await activate();
  const { cardId, taskKey } = await dispatchedCard(harness);
  await attachThread(harness, taskKey, "thr_external");

  expect(await harness.callRpc("wakeTask", { cardId })).toMatchObject({ ok: true, threadId: "thr_replacement" });
  expect(harness.sdk.callsTo("threads.archive")).toMatchObject([
    [{ threadId: "thr_original" }],
  ]);
});

test("archive only archives the Orchestrator worker spawned by wake", async () => {
  const harness = await activate();
  const { cardId, taskKey } = await dispatchedCard(harness);
  expect(await harness.callRpc("wakeTask", { cardId })).toMatchObject({ ok: true, threadId: "thr_replacement" });
  await attachThread(harness, taskKey, "thr_external");

  const callsAfterWake = harness.sdk.callsTo("threads.archive").length;
  expect(await harness.callRpc("archiveCard", { cardId })).toMatchObject({
    ok: true,
    archivedThreadIds: ["thr_replacement"],
  });
  expect(harness.sdk.callsTo("threads.archive").slice(callsAfterWake)).toMatchObject([
    [{ threadId: "thr_replacement" }],
  ]);
});

test("wake leaves a detached Orchestrator worker alone", async () => {
  const harness = await activate();
  const { cardId, taskKey } = await dispatchedCard(harness);
  await detachThread(harness, taskKey, "thr_original");
  await attachThread(harness, taskKey, "thr_external");

  expect(await harness.callRpc("wakeTask", { cardId })).toMatchObject({
    ok: true,
    threadId: "thr_replacement",
  });
  expect(harness.sdk.callsTo("threads.archive")).toEqual([]);
});

test("archive leaves a detached Orchestrator worker alone", async () => {
  const harness = await activate();
  const { cardId, taskKey } = await dispatchedCard(harness);
  await detachThread(harness, taskKey, "thr_original");
  await attachThread(harness, taskKey, "thr_external");

  expect(await harness.callRpc("archiveCard", { cardId })).toMatchObject({
    ok: true,
    archivedThreadIds: [],
  });
  expect(harness.sdk.callsTo("threads.archive")).toEqual([]);
});

test("archiving a standalone question dismisses it and leaves the asking thread alone", async () => {
  const harness = await activate();
  harness.sdk.stub("threads.archive", () => undefined);
  const result = await harness.runCli([
    "ask", "--task", "T-1", "--question", "Ship it?", "--ask-thread", "thr_external", "--json",
  ]);
  expect(result.exitCode).toBe(0);
  const { id } = JSON.parse(result.stdout);
  expect(await harness.callRpc("archiveCard", { cardId: id })).toMatchObject({
    ok: true,
    dismissedQuestion: true,
    archivedThreadIds: [],
  });
  expect(harness.sdk.callsTo("threads.archive")).toEqual([]);
});
