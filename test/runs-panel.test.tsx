// @vitest-environment jsdom

import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";

import { activate, useEngineHarness } from "./support/engine-harness";
import { clock, stallDelivery, workingLink } from "./support/handoff";
import { advanceRun, buildFeed, hostRpc, lastSignal, REPORT_A, REPORT_B, type Feed } from "./support/runs-feed";

useEngineHarness();

const app = await loadPluginApp(() => import("../app"));

afterEach(cleanup);

function panel() {
  const registered = app.navPanels.find((entry) => entry.id === "runs");
  if (!registered) throw new Error("runs panel missing");
  return registered;
}

function open(feed: Feed, subPath = "") {
  return renderSlot(panel(), { subPath }, { rpc: hostRpc(feed.harness) });
}

const calls = (slot: ReturnType<typeof open>, method: string) =>
  slot.inspection.rpcCalls.filter((call) => call.method === method);

async function stepsOf(feed: Feed, runId: string) {
  return ((await feed.harness.callRpc("orchGetRun", { runId })) as any).steps as any[];
}

test("registers a Runs nav panel next to Profiles", async () => {
  expect(app.navPanels.map((entry) => [entry.id, entry.path])).toEqual(
    expect.arrayContaining([
      ["inbox", "inbox"],
      ["profiles", "profiles"],
      ["runs", "runs"],
      ["tasks", "tasks"],
    ]),
  );
  expect(panel().title).toBe("Runs");
});

test("the list shows task, chain, state, status and tokens", async () => {
  const feed = await buildFeed();
  const slot = open(feed);
  const row = await slot.findByTestId(`run-${feed.limited}`);
  expect(row.textContent).toContain("OR-1");
  expect(row.textContent).toContain("Why does export hang");
  expect(row.textContent).toContain("implement");
  expect(row.textContent).toContain("worker");
  expect(row.textContent).toContain("active");
  const blocked = slot.getByTestId(`run-${feed.shipped}`);
  expect(blocked.textContent).toContain("blocked");
  expect(blocked.textContent).toContain("rework");
  const rows = slot.getAllByTestId(/^run-[0-9a-f-]+$/).map((entry) => entry.getAttribute("data-testid"));
  expect(rows).toEqual([feed.limited, feed.shipped, feed.research].map((id) => `run-${id}`));
  fireEvent.click(blocked);
  expect(slot.navigateCalls).toContainEqual({ method: "toPluginPanel", path: "runs", options: { subPath: feed.shipped } });
});

test("unknown usage is shown as unknown, never as 0", async () => {
  const feed = await buildFeed();
  const list = open(feed);
  const research = await list.findByTestId(`run-${feed.research}`);
  expect(research.textContent).toContain("tokens unknown");
  expect(research.textContent).not.toMatch(/\b0\b/);
  const partial = list.getByTestId(`run-${feed.shipped}`);
  expect(partial.textContent).toMatch(/6 of 7 steps/);
  cleanup();
  const card = open(feed, feed.research);
  const [step] = await stepsOf(feed, feed.research);
  const text = (await card.findByTestId(`step-${step.id}`)).textContent!;
  expect(text).toContain("unknown");
  expect(text).not.toMatch(/\b0\b/);
});

test("the card shows a timeline row per step with thread link, verdict, artifact, time and tokens", async () => {
  const feed = await buildFeed();
  const slot = open(feed, feed.shipped);
  const steps = await stepsOf(feed, feed.shipped);
  await slot.findByTestId(`step-${steps[0].id}`);
  expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(steps.length);
  const worker = steps.find((step) => step.role === "worker");
  const row = slot.getByTestId(`step-${worker.id}`).textContent!;
  expect(row).toContain("worker");
  expect(row).toContain("attempt 1");
  expect(row).toContain("first attempt");
  expect(row).toContain("docs/orch/OR-1/work.md");
  expect(row).toContain("claude-code");
  expect(row).toMatch(/\d+m \d+s|\d+s/);
  expect(row).toContain("in");
  expect(row).toContain("cached");
  expect(row).toContain("out");
  fireEvent.click(slot.getByTestId(`thread-${worker.id}`));
  expect(slot.navigateCalls).toContainEqual({ method: "toThread", threadId: worker.threadId, options: undefined });
});

test("two attempts of a role are two rows with their own artifacts", async () => {
  const feed = await buildFeed();
  const slot = open(feed, feed.shipped);
  const [one, two] = (await stepsOf(feed, feed.shipped)).filter((step) => step.role === "worker");
  await slot.findByTestId(`step-${one.id}`);
  expect(slot.getByTestId(`step-${two.id}`).textContent).toContain("attempt 2");
  fireEvent.click(slot.getByTestId(`show-artifact-${two.id}`));
  expect((await slot.findByTestId(`artifact-${two.id}`)).textContent).toBe(REPORT_B);
  fireEvent.click(slot.getByTestId(`show-artifact-${one.id}`));
  expect((await slot.findByTestId(`artifact-${one.id}`)).textContent).toBe(REPORT_A);
  expect(calls(slot, "orchGetArtifact").map((call) => (call.input as any).stepId)).toEqual([two.id, one.id]);
});

test("the card shows reworks with their reason", async () => {
  const feed = await buildFeed();
  const slot = open(feed, feed.shipped);
  const reworks = await slot.findByTestId("reworks");
  expect(reworks.textContent).toContain("reviewer>worker");
  expect(reworks.textContent).toContain("1 of 3");
  const [, two] = (await stepsOf(feed, feed.shipped)).filter((step) => step.role === "worker");
  expect(slot.getByTestId(`step-${two.id}`).textContent).toContain("cut the cycle at the root");
});

test("the card shows the PR link", async () => {
  const feed = await buildFeed();
  const slot = open(feed, feed.shipped);
  const link = await slot.findByTestId("pr-link");
  expect(link.getAttribute("href")).toBe(feed.prUrl);
});

test("the card says that earlier attempts are not preserved", async () => {
  const feed = await buildFeed();
  const slot = open(feed, feed.limited);
  const note = await slot.findByTestId("history-note");
  expect(note.textContent).toContain("not preserved");
  expect(note.textContent).toContain("worker");
  const [one] = (await stepsOf(feed, feed.limited)).filter((step) => step.role === "worker");
  fireEvent.click(slot.getByTestId(`show-artifact-${one.id}`));
  expect((await slot.findByTestId(`artifact-${one.id}`)).textContent).toContain("not preserved");
  cleanup();
  const fresh = open(feed, feed.shipped);
  await fresh.findByTestId("reworks");
  expect(fresh.queryByTestId("history-note")).toBeNull();
});

test("the card catches up with the journal after a lost connection", async () => {
  const feed = await buildFeed();
  const slot = open(feed, feed.limited);
  const before = (await stepsOf(feed, feed.limited)).length;
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before));
  await slot.setRealtimeConnectionState("reconnecting");
  await advanceRun(feed.harness, feed.limited);
  expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before);
  await slot.setRealtimeConnectionState("connected");
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before + 1));
});

test("the card catches up with the journal after the card is opened again", async () => {
  const feed = await buildFeed();
  const slot = open(feed, feed.limited);
  const before = (await stepsOf(feed, feed.limited)).length;
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before));
  slot.lifecycle.unmount();
  await advanceRun(feed.harness, feed.limited);
  const again = open(feed, feed.limited);
  await waitFor(() => expect(again.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before + 1));
});

test("a repeated signal does not double a step", async () => {
  const feed = await buildFeed();
  const slot = open(feed, feed.limited);
  const before = (await stepsOf(feed, feed.limited)).length;
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before));
  const seen = (((await feed.harness.callRpc("orchGetRun", { runId: feed.limited })) as any).events as any[]).at(-1);
  const loads = calls(slot, "orchGetRun").length;
  await slot.emitRealtime("orch-runs", { runId: feed.limited, eventId: seen.id, kind: seen.kind });
  await slot.emitRealtime("orch-runs", { runId: feed.limited, eventId: seen.id, kind: seen.kind });
  expect(calls(slot, "orchGetRun")).toHaveLength(loads);
  await advanceRun(feed.harness, feed.limited);
  const fresh = lastSignal(feed.harness);
  await slot.emitRealtime("orch-runs", fresh);
  await slot.emitRealtime("orch-runs", fresh);
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before + 1));
  expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before + 1);
});

test("a signal for an unseen event refreshes the card", async () => {
  const feed = await buildFeed();
  const slot = open(feed, feed.limited);
  const before = (await stepsOf(feed, feed.limited)).length;
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before));
  const loads = calls(slot, "orchGetRun").length;
  await advanceRun(feed.harness, feed.limited);
  await slot.emitRealtime("orch-runs", lastSignal(feed.harness));
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before + 1));
  expect(calls(slot, "orchGetRun").length).toBeGreaterThan(loads);
});

test("a signal for another run only refreshes the list", async () => {
  const feed = await buildFeed();
  const card = open(feed, feed.limited);
  await card.findByTestId("reworks");
  const loads = calls(card, "orchGetRun").length;
  await card.emitRealtime("orch-runs", { runId: feed.research, eventId: 1_000_000, kind: "usage_recorded" });
  expect(calls(card, "orchGetRun")).toHaveLength(loads);
  cleanup();
  const list = open(feed);
  await list.findByTestId(`run-${feed.limited}`);
  const listed = calls(list, "orchListRuns").length;
  await list.emitRealtime("orch-runs", { runId: feed.research, eventId: 1_000_000, kind: "usage_recorded" });
  await waitFor(() => expect(calls(list, "orchListRuns").length).toBeGreaterThan(listed));
  expect(calls(list, "orchGetRun")).toHaveLength(0);
});

test("a failing artifact fetch shows the error next to the button", async () => {
  const feed = await buildFeed();
  const rpc = { ...hostRpc(feed.harness), orchGetArtifact: () => Promise.reject(new Error("artifact store down")) };
  const slot = renderSlot(panel(), { subPath: feed.shipped }, { rpc });
  const [one] = (await stepsOf(feed, feed.shipped)).filter((step) => step.role === "worker");
  await slot.findByTestId(`step-${one.id}`);
  fireEvent.click(slot.getByTestId(`show-artifact-${one.id}`));
  expect((await slot.findByTestId(`artifact-error-${one.id}`)).textContent).toContain("artifact store down");
  expect(slot.queryByTestId(`artifact-${one.id}`)).toBeNull();
});

test("the card shows why the Manager cannot be reached and one button", async () => {
  clock();
  const harness = await activate();
  const { runId } = await stallDelivery(harness);
  const feed = { harness } as Feed;
  const view = (await harness.callRpc("orchGetRun", { runId })) as any;
  const list = open(feed);
  expect((await list.findByTestId(`run-${runId}`)).textContent).toContain("needs you");
  cleanup();
  const slot = open(feed, runId);
  const banner = await slot.findByTestId("attention-banner");
  expect(banner.textContent).toContain(view.attention.reason);
  expect(banner.textContent).toContain(view.attention.action);
  const buttons = banner.querySelectorAll("button");
  expect(buttons).toHaveLength(1);
  expect(buttons[0]!.textContent).toBe("Retry");
  workingLink(harness);
  fireEvent.click(buttons[0]!);
  await waitFor(() => expect(calls(slot, "orchResumeRun")).toHaveLength(1));
  expect(calls(slot, "orchResumeRun")[0]!.input).toEqual({ runId });
  await waitFor(() => expect(slot.queryByTestId("attention-banner")).toBeNull());
});
