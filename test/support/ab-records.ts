import type { ResultRecord } from "../../engine/ab/types";

export function record(overrides: Partial<ResultRecord> & { candidate: string; repeat?: number }): ResultRecord {
  return {
    schema: 1,
    role: "worker",
    case: "control",
    case_kind: "control",
    repeat: 1,
    variable: "model",
    provider: "claude-code",
    model: "claude-sonnet-5-5",
    reasoning: "medium",
    service_tier: null,
    snapshot_fingerprint: "fp",
    profile_version: "pv",
    input_revision: { base_sha: "base", frozen_sha256: "frozen" },
    freeze_commit: "freeze",
    run_id: "run-1",
    quality: { accepted: true, score: null, details: [] },
    rework: { steps: 0, rejected_reports: 0, rejected_transitions: 0 },
    time: { wall_ms: 1000, compute_ms: 900 },
    usage: { input_tokens: 10, output_tokens: 5, cached_input_tokens: 0, source: "thread_events" },
    cost: { usd: 1, source: "price_table" },
    intervention: false,
    peeked: false,
    writes_violation: false,
    ...overrides,
  };
}

export function runs(
  candidate: string,
  patch: {
    accepted?: boolean[];
    rework?: number[];
    wall?: number[];
    cost?: (number | null)[];
    intervention?: boolean[];
  },
): ResultRecord[] {
  const count = Math.max(patch.accepted?.length ?? 2, patch.rework?.length ?? 0, patch.wall?.length ?? 0, patch.cost?.length ?? 0, patch.intervention?.length ?? 0);
  return Array.from({ length: count }, (_, index) =>
    record({
      candidate,
      repeat: index + 1,
      quality: { accepted: patch.accepted?.[index] ?? true, score: null, details: [] },
      rework: { steps: patch.rework?.[index] ?? 0, rejected_reports: 0, rejected_transitions: 0 },
      time: { wall_ms: patch.wall?.[index] ?? 1000, compute_ms: null },
      cost: { usd: patch.cost ? (patch.cost[index] ?? null) : 1, source: "price_table" },
      intervention: patch.intervention?.[index] ?? false,
    }),
  );
}
