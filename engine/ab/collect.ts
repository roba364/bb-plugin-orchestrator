import type { BbPluginApi } from "@get-bb/plugin-sdk";

import { readThreadUsage } from "../usage";
import { costOf, type Cost, type Prices } from "./cost";
import type { ResultRecord } from "./types";

export type UsageRecord = ResultRecord["usage"];

const UNKNOWN_USAGE: UsageRecord = { input_tokens: null, output_tokens: null, cached_input_tokens: null, source: "unknown" };

export async function collectThreadUsage(bb: BbPluginApi, threadIds: string[]): Promise<UsageRecord> {
  let input = 0;
  let output = 0;
  let cached = 0;
  for (const threadId of threadIds) {
    const usage = await readThreadUsage(bb, threadId);
    if (!usage) return UNKNOWN_USAGE;
    input += usage.inputTokens;
    output += usage.outputTokens;
    cached += usage.cachedInputTokens;
  }
  if (threadIds.length === 0) return UNKNOWN_USAGE;
  return { input_tokens: input, output_tokens: output, cached_input_tokens: cached, source: "thread_events" };
}

export type PricedThread = { threadId: string; model: string; tier: string | null };

export async function collectRunCost(
  bb: BbPluginApi,
  threads: PricedThread[],
  prices: Prices,
): Promise<{ usage: UsageRecord; cost: Cost }> {
  const usage = await collectThreadUsage(bb, threads.map((thread) => thread.threadId));
  if (usage.source === "unknown") return { usage, cost: { usd: null, source: "unknown" } };
  let total = 0;
  let source = "price_table";
  for (const thread of threads) {
    const own = await collectThreadUsage(bb, [thread.threadId]);
    const cost = costOf(
      { input_tokens: own.input_tokens ?? 0, output_tokens: own.output_tokens ?? 0, cached_input_tokens: own.cached_input_tokens ?? 0 },
      thread.model,
      thread.tier,
      prices,
    );
    if (cost.usd === null) return { usage, cost: { usd: null, source: "unknown" } };
    total += cost.usd;
    if (cost.source !== "price_table") source = cost.source;
  }
  return { usage, cost: { usd: total, source } };
}
