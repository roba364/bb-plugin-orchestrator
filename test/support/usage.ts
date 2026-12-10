import type { Harness } from "./engine-harness";

export type Total = { inputTokens: number; outputTokens: number; cachedInputTokens: number };

export function usageRow(threadId: string, total: Total, seq = 1) {
  const full = { ...total, reasoningOutputTokens: 0, totalTokens: total.inputTokens + total.outputTokens + total.cachedInputTokens };
  return {
    id: `evt-${threadId}-${seq}`,
    scope: { kind: "turn", turnId: "t" },
    threadId,
    seq,
    createdAt: "2026-12-10T10:00:00Z",
    type: "thread/tokenUsage/updated",
    data: { tokenUsage: { total: full, last: full, modelContextWindow: 1000000 } },
  };
}

export function stubUsage(harness: Harness) {
  const rows: Record<string, unknown[]> = {};
  harness.sdk.stub("threads.events.list", ({ threadId }: { threadId: string }) => rows[threadId] ?? []);
  return rows;
}
