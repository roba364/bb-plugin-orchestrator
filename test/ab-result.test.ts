import { expect, test } from "vitest";

import { costOf, type Prices } from "../engine/ab/cost";
import { collectRunCost, collectThreadUsage } from "../engine/ab/collect";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { stubUsage, usageRow } from "./support/usage";

const prices: Prices = {
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "gpt-6.2-sol": { input: 2, cached: 0.5, output: 10 },
};

test("tokens times tariff give the cost", () => {
  const cost = costOf({ input_tokens: 1_000_000, output_tokens: 500_000, cached_input_tokens: 0 }, "claude-sonnet-5-5", null, prices);
  expect(cost).toEqual({ usd: 7, source: "price_table" });
});

test("a cached rate is used when the table has one", () => {
  const cost = costOf({ input_tokens: 0, output_tokens: 0, cached_input_tokens: 1_000_000 }, "gpt-6.2-sol", null, prices);
  expect(cost).toEqual({ usd: 0.5, source: "price_table" });
});

test("a missing cached rate bills cached tokens at the input rate and says so", () => {
  const cost = costOf({ input_tokens: 0, output_tokens: 0, cached_input_tokens: 1_000_000 }, "claude-sonnet-5-5", null, prices);
  expect(cost).toEqual({ usd: 2, source: "price_table_cached_at_input_rate" });
});

test("cost is unknown without a price", () => {
  expect(costOf({ input_tokens: 1, output_tokens: 1, cached_input_tokens: 0 }, "gpt-9", null, prices)).toEqual({ usd: null, source: "unknown" });
});

test("cost is unknown for a tier without its own price", () => {
  expect(costOf({ input_tokens: 1, output_tokens: 1, cached_input_tokens: 0 }, "gpt-6.2-sol", "fast", prices)).toEqual({ usd: null, source: "unknown" });
});

test("cost is unknown without usage", () => {
  expect(costOf(null, "claude-sonnet-5-5", null, prices)).toEqual({ usd: null, source: "unknown" });
});

test("usage source is recorded", async () => {
  const host = createFakePluginHost({ pluginId: "orchestrator" });
  const rows = stubUsage(host.harness);
  rows["thr-a"] = [usageRow("thr-a", { inputTokens: 100, outputTokens: 20, cachedInputTokens: 5 })];
  const bb = host.bb;
  expect(await collectThreadUsage(bb, ["thr-a"])).toEqual({ input_tokens: 100, output_tokens: 20, cached_input_tokens: 5, source: "thread_events" });
  expect(await collectThreadUsage(bb, ["thr-missing"])).toEqual({ input_tokens: null, output_tokens: null, cached_input_tokens: null, source: "unknown" });
  expect(await collectThreadUsage(bb, ["thr-a", "thr-missing"])).toMatchObject({ source: "unknown" });
  await host.harness.lifecycle.dispose();
});

test("a run costs the sum over its threads at their own prices, unknown if any is unknown", async () => {
  const host = createFakePluginHost({ pluginId: "orchestrator" });
  const rows = stubUsage(host.harness);
  rows["m"] = [usageRow("m", { inputTokens: 1_000_000, outputTokens: 0, cachedInputTokens: 0 })];
  rows["w"] = [usageRow("w", { inputTokens: 0, outputTokens: 1_000_000, cachedInputTokens: 0 })];
  const known = await collectRunCost(host.bb, [{ threadId: "m", model: "claude-sonnet-5-5", tier: null }, { threadId: "w", model: "claude-sonnet-5-5", tier: null }], prices);
  expect(known.cost).toEqual({ usd: 12, source: "price_table" });
  expect(known.usage).toMatchObject({ input_tokens: 1_000_000, output_tokens: 1_000_000, source: "thread_events" });
  const unknown = await collectRunCost(host.bb, [{ threadId: "m", model: "gpt-9", tier: null }], prices);
  expect(unknown.cost).toEqual({ usd: null, source: "unknown" });
  await host.harness.lifecycle.dispose();
});
