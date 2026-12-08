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

type Harness = Awaited<ReturnType<typeof activate>>;

afterEach(async () => {
  await host?.harness.lifecycle.dispose();
  host = undefined;
});

async function ok(harness: Harness, argv: string[]) {
  const result = await harness.runCli(argv);
  expect(result.exitCode, `${argv.join(" ")}: ${result.stderr}`).toBe(0);
  return result;
}

async function createProject(harness: Harness, prefix: string) {
  await ok(harness, ["task", "project", "create", "--name", `Project ${prefix}`, "--prefix", prefix]);
}

async function createTask(harness: Harness, project: string, title: string, parent?: string) {
  const argv = ["task", "create", "--project", project, "--title", title, "--json"];
  if (parent) argv.push("--parent", parent);
  const result = await ok(harness, argv);
  return JSON.parse(result.stdout).task as { id: string; key: string; status: string };
}

test("task created through the plugin CLI shows on the plugin board", async () => {
  const harness = await activate();
  await createProject(harness, "OT");
  await createTask(harness, "OT", "Visible on board");
  expect(await harness.callRpc("board")).toMatchObject({
    cards: expect.arrayContaining([
      expect.objectContaining({ kind: "task", title: "Visible on board" }),
    ]),
  });
});

test("epic subtasks come back in sort order", async () => {
  const harness = await activate();
  await createProject(harness, "OT");
  const epic = await createTask(harness, "OT", "Epic");
  const s1 = await createTask(harness, "OT", "S1", epic.key);
  const s2 = await createTask(harness, "OT", "S2", epic.key);
  const s3 = await createTask(harness, "OT", "S3", epic.key);
  await harness.callRpc("boardMove", { taskId: s3.id, status: s3.status, afterTaskId: s1.id });
  const shown = JSON.parse((await ok(harness, ["task", "show", epic.key, "--json"])).stdout);
  expect(shown.subtasks.map((subtask: { key: string }) => subtask.key)).toEqual([s3.key, s1.key, s2.key]);
});

test("tracker CLI lives under bb orchestrator task", async () => {
  const harness = await activate();
  const cli = harness.inspection.registrations.cli;
  expect(cli?.name).toBe("orchestrator");
  expect(cli?.commands.some((command) => command.usage.startsWith("bb orchestrator task "))).toBe(true);

  const outputs: string[] = [];
  const help = await harness.runCli(["task", "--help"]);
  expect(help.exitCode).toBe(0);
  expect(help.stdout).toContain("bb orchestrator task");
  outputs.push(help.stdout, help.stderr);

  const group = await harness.runCli(["task", "project"]);
  expect(group.stdout + group.stderr).toContain("bb orchestrator task project");
  outputs.push(group.stdout, group.stderr);

  const unknown = await harness.runCli(["task", "project", "nope"]);
  expect(unknown.exitCode).not.toBe(0);
  expect(unknown.stdout + unknown.stderr).toContain("bb orchestrator task project --help");
  outputs.push(unknown.stdout, unknown.stderr);

  expect(outputs.join("\n")).not.toContain("bb tasks");
});

test("registers no agent tools and no mention provider; tracker RPC sits next to the board RPC", async () => {
  const harness = await activate();
  const { agentTools, agentConfigurationProvider, rpcMethods } = harness.inspection.registrations;
  expect(agentTools).toEqual([]);
  expect(agentConfigurationProvider).toBeNull();
  expect(rpcMethods).toEqual(expect.arrayContaining(["board", "listTasks", "createTask", "boardMove"]));
  expect(rpcMethods).not.toContain("installTasksPlugin");
});

test("dispatch and wake briefs point at bb orchestrator task", async () => {
  const harness = await activate();
  harness.sdk.stub("projects.list", () => [{ id: "proj-1", name: "Project One" }]);
  harness.sdk.stub("threads.spawn", () => ({ id: "thr-original" }));
  harness.sdk.stub("threads.archive", () => undefined);
  await createProject(harness, "T");
  const task = await createTask(harness, "T", "Do X");
  await ok(harness, ["task", "update", task.key, "--status", "in_progress"]);
  const { id } = rpcContract.addRequest.output.parse(
    await harness.callRpc("addRequest", { title: "Do X", projectId: "proj-1" }),
  );
  expect(await harness.callRpc("dispatchRequest", { id })).toMatchObject({ ok: true });
  await ok(harness, ["ack", id, "--task-key", task.key]);
  harness.sdk.stub("threads.spawn", () => ({ id: "thr-replacement" }));
  expect(await harness.callRpc("wakeTask", { cardId: id })).toMatchObject({ ok: true });
  const prompts = harness.sdk.callsTo("threads.spawn").map((call) => String((call[0] as { prompt: string }).prompt));
  expect(prompts).toHaveLength(2);
  for (const prompt of prompts) {
    expect(prompt).toContain("bb orchestrator task");
    expect(prompt).not.toContain("bb tasks");
  }
});
