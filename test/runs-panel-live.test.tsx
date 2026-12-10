// @vitest-environment jsdom

import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";

import { activate, useEngineHarness } from "./support/engine-harness";
import { clock, stallDelivery, workingLink } from "./support/handoff";
import { advanceRun, buildLimitedFeed, hostRpc, lastSignal, type Feed } from "./support/runs-feed";

useEngineHarness();

const app = await loadPluginApp(() => import("../app"));

afterEach(cleanup);

function panel() {
  const registered = app.navPanels.find((entry) => entry.id === "runs");
  if (!registered) throw new Error("runs panel missing");
  return registered;
}

function open(feed: Pick<Feed, "harness">, subPath = "") {
  return renderSlot(panel(), { subPath }, { rpc: hostRpc(feed.harness) });
}

const calls = (slot: ReturnType<typeof open>, method: string) =>
  slot.inspection.rpcCalls.filter((call) => call.method === method);

async function stepsOf(feed: Pick<Feed, "harness">, runId: string) {
  return ((await feed.harness.callRpc("orchGetRun", { runId })) as any).steps as any[];
}

test("the card catches up with the journal after a lost connection", async () => {
  const feed = await buildLimitedFeed();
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
  const feed = await buildLimitedFeed();
  const slot = open(feed, feed.limited);
  const before = (await stepsOf(feed, feed.limited)).length;
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before));
  slot.lifecycle.unmount();
  await advanceRun(feed.harness, feed.limited);
  const again = open(feed, feed.limited);
  await waitFor(() => expect(again.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before + 1));
});

test("a repeated signal does not double a step", async () => {
  const feed = await buildLimitedFeed();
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
  const feed = await buildLimitedFeed();
  const slot = open(feed, feed.limited);
  const before = (await stepsOf(feed, feed.limited)).length;
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before));
  const loads = calls(slot, "orchGetRun").length;
  await advanceRun(feed.harness, feed.limited);
  await slot.emitRealtime("orch-runs", lastSignal(feed.harness));
  await waitFor(() => expect(slot.getAllByTestId(/^step-[0-9a-f-]+$/)).toHaveLength(before + 1));
  expect(calls(slot, "orchGetRun").length).toBeGreaterThan(loads);
});

test("the card shows why the Manager cannot be reached and one button", async () => {
  clock();
  const harness = await activate();
  const { runId } = await stallDelivery(harness);
  const feed = { harness };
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
