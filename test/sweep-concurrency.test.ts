import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { expect, test } from "vitest";

import {
  activate,
  allComments,
  getRun,
  reportRole,
  settle,
  spawnRole,
  startRun,
  tick,
  useEngineHarness,
} from "./support/engine-harness";
import { SPAWN_RESOLVE_AFTER_MS } from "../engine/spawns";
import { advance, clock, managerLine, MINUTE } from "./support/handoff";

useEngineHarness();

const failed = (run: { events: { kind: string }[] }) => run.events.filter((event) => event.kind === "step_failed");

test("an ordinary failed event and the sweep settle the step once", async () => {
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  const received: string[] = [];
  h.sdk.stub("threads.send", (input: unknown) => {
    received.push(managerLine(input));
    return {};
  });
  h.sdk.stub("threads.get", ({ threadId }: { threadId: string }) =>
    makeThreadResponse({ id: threadId, status: threadId === "thr-1" ? "active" : "error" }),
  );
  await Promise.all([settle(h, scout, "failed", "boom"), h.runSchedule("orch-sweep"), h.runService("orch-reconcile").done]);
  const run = await getRun(h, runId);
  expect(failed(run)).toHaveLength(1);
  expect(run.reworks).toMatchObject([{ loop: "scout>scout", count: 1 }]);
  expect(received).toHaveLength(1);
});

test("an early event and the orphan adoption settle the step once", async () => {
  clock();
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const created: { id: string; parentThreadId: string; metadata: unknown }[] = [];
  h.sdk.stub("threads.spawn", (input: { parentThreadId: string; pluginMetadata: unknown }) => {
    created.push({ id: "thr-early", parentThreadId: input.parentThreadId, metadata: input.pluginMetadata });
    throw new Error("connection reset");
  });
  h.sdk.stub("threads.list", () => created.map((entry) => makeThreadResponse({ id: entry.id, parentThreadId: entry.parentThreadId })));
  h.sdk.stub("threads.experimental_listPluginMetadata", () => ({
    threads: created.map((entry) => ({ threadId: entry.id, metadata: entry.metadata })),
  }));
  h.sdk.stub("threads.getPluginMetadata", () => created[0]!.metadata);
  h.sdk.stub("threads.get", ({ threadId }: { threadId: string }) =>
    makeThreadResponse({ id: threadId, status: threadId === "thr-1" ? "active" : "error" }),
  );
  const received: string[] = [];
  h.sdk.stub("threads.send", (input: unknown) => {
    received.push(managerLine(input));
    return {};
  });
  const lost = await h.callAgentTool("orch_spawn_role", { runId, role: "scout" }, { threadId: "thr-1", projectId: "proj_launcher" });
  expect(JSON.stringify(lost)).toContain("could not start");
  advance(SPAWN_RESOLVE_AFTER_MS + MINUTE);
  await Promise.all([
    settle(h, "thr-early", "failed", "provider startup failed", { parentThreadId: "thr-1" }),
    h.runSchedule("orch-sweep"),
    h.runService("orch-reconcile").done,
  ]);
  const run = await getRun(h, runId);
  expect(run.steps).toMatchObject([{ threadId: "thr-early", status: "failed" }]);
  expect(failed(run)).toHaveLength(1);
  expect(received).toHaveLength(1);
});

test("a report and the sweep delivery send one message and add one comment", async () => {
  const h = await activate();
  const { runId } = await startRun(h, "research");
  const scout = await spawnRole(h, runId, "scout");
  const received: string[] = [];
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  h.sdk.stub("threads.send", async (input: unknown) => {
    received.push(managerLine(input));
    await gate;
    return {};
  });
  const reporting = reportRole(h, scout, "scout");
  while (received.length === 0) await tick();
  await h.runSchedule("orch-sweep");
  open();
  expect((await reporting).isError).toBe(false);
  expect(received).toHaveLength(1);
  expect((await allComments(h)).filter((body) => body.startsWith("**scout · attempt 1"))).toHaveLength(1);
});
