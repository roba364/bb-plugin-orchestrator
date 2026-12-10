export type Prices = Record<string, { input: number; cached?: number; output: number }>;
export type TokenCounts = { input_tokens: number; output_tokens: number; cached_input_tokens: number };
export type Cost = { usd: number | null; source: string };

const PER_MILLION = 1_000_000;
const UNKNOWN: Cost = { usd: null, source: "unknown" };

export function priceKey(model: string, tier: string | null): string {
  return tier ? `${model}@${tier}` : model;
}

export function costOf(usage: TokenCounts | null, model: string, tier: string | null, prices: Prices): Cost {
  if (!usage) return UNKNOWN;
  const price = prices[priceKey(model, tier)];
  if (!price) return UNKNOWN;
  const cachedRate = price.cached ?? price.input;
  const usd =
    (usage.input_tokens * price.input + usage.cached_input_tokens * cachedRate + usage.output_tokens * price.output) / PER_MILLION;
  return { usd, source: price.cached === undefined && usage.cached_input_tokens > 0 ? "price_table_cached_at_input_rate" : "price_table" };
}
