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

test("gives threads no plugin tools or skills", async () => {
  const { inspection } = await activate();
  expect(inspection.registrations).toMatchObject({
    agentTools: [],
    agentConfigurationProvider: null,
  });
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
