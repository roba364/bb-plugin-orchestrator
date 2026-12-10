import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

import type { EngineContext } from "./context";

export type ThreadUsage = { inputTokens: number; outputTokens: number; cachedInputTokens: number };

const count = z.number().int().nonnegative();
const usageEventSchema = z.object({
  data: z.object({
    tokenUsage: z.object({
      total: z.object({ inputTokens: count, outputTokens: count, cachedInputTokens: count }),
    }),
  }),
});

export async function readThreadUsage(bb: BbPluginApi, threadId: string): Promise<ThreadUsage | null> {
  try {
    const rows = await bb.sdk.threads.events.list({
      threadId,
      types: ["thread/tokenUsage/updated"],
      order: "desc",
      limit: 1,
    });
    const parsed = usageEventSchema.safeParse(rows[0]);
    if (!parsed.success) return null;
    const { inputTokens, outputTokens, cachedInputTokens } = parsed.data.data.tokenUsage.total;
    return { inputTokens, outputTokens, cachedInputTokens };
  } catch {
    return null;
  }
}

export async function collectUsage(context: EngineContext, threadId: string): Promise<void> {
  const { store, bb } = context;
  const step = store.stepByThread(threadId);
  if (!step) return;
  const usage = await readThreadUsage(bb, threadId);
  if (!usage) return;
  if (!store.setStepUsage(step.id, usage)) return;
  store.recordEvent(step.run_id, "usage_recorded", {
    stepId: step.id,
    role: step.role,
    attempt: step.attempt,
    ...usage,
  });
}

export type UsageSum = {
  inputTokens: number | null;
  outputTokens: number | null;
  cachedInputTokens: number | null;
  knownSteps: number;
  unknownSteps: number;
};

export function sumUsage(
  rows: { input_tokens: number | null; output_tokens: number | null; cached_input_tokens: number | null }[],
): UsageSum {
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedInputTokens = 0;
  let knownSteps = 0;
  for (const row of rows) {
    if (row.input_tokens === null || row.output_tokens === null || row.cached_input_tokens === null) continue;
    inputTokens += row.input_tokens;
    outputTokens += row.output_tokens;
    cachedInputTokens += row.cached_input_tokens;
    knownSteps += 1;
  }
  const unknownSteps = rows.length - knownSteps;
  if (knownSteps === 0) {
    return { inputTokens: null, outputTokens: null, cachedInputTokens: null, knownSteps, unknownSteps };
  }
  return { inputTokens, outputTokens, cachedInputTokens, knownSteps, unknownSteps };
}

export async function backfillUsage(context: EngineContext): Promise<void> {
  for (const step of context.store.listStepsWithoutUsage(100)) {
    try {
      await collectUsage(context, step.thread_id);
    } catch {
      continue;
    }
  }
}
