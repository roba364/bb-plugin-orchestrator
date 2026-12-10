import { vi } from "vitest";

import { HANDOFF_BACKOFF_MS } from "../../engine/handoff";
import plugin from "../../server";
import { adopt, getRun, reportRole, spawnRole, startRun, stubSdk, type Harness } from "./engine-harness";

export const START = new Date("2026-12-10T10:00:00Z").getTime();
export const MINUTE = 60_000;

export function clock() {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
}

export function advance(ms: number) {
  vi.setSystemTime(Date.now() + ms);
}

export function managerLine(input: unknown): string {
  const request = input as { threadId: string; input: { text: string }[] };
  return `${request.threadId}\n${request.input.map((part) => part.text).join("")}`;
}

export function brokenLink(harness: Harness, message = "temporarily unavailable") {
  const received: string[] = [];
  harness.sdk.stub("threads.send", (input: unknown) => {
    received.push(managerLine(input));
    throw new Error(message);
  });
  return received;
}

export function workingLink(harness: Harness) {
  const received: string[] = [];
  harness.sdk.stub("threads.send", (input: unknown) => {
    received.push(managerLine(input));
    return {};
  });
  return received;
}

export async function stallDelivery(harness: Harness) {
  const { runId } = await startRun(harness, "research");
  const scout = await spawnRole(harness, runId, "scout");
  const received = brokenLink(harness);
  await reportRole(harness, scout, "scout");
  for (const wait of HANDOFF_BACKOFF_MS) {
    advance(wait);
    await harness.runSchedule("orch-sweep");
  }
  return { runId, received };
}

export async function needsYouCount(harness: Harness): Promise<number> {
  return ((await harness.callRpc("attention")) as { needsYou: number }).needsYou;
}

export async function deliveryOf(harness: Harness, runId: string) {
  return (await getRun(harness, runId)).delivery;
}

export async function reloadHost(harness: Harness, firstThread = 50) {
  const next = await harness.lifecycle.reload(plugin);
  adopt(next);
  stubSdk(next.harness, firstThread);
  return next.harness;
}
