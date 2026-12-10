import { z } from "zod";

export const AB_ROLES = ["manager", "scout", "planner", "worker", "reviewer", "shipper", "watcher", "retro"] as const;
export type AbRole = (typeof AB_ROLES)[number];

const reasoning = z.enum(["low", "medium", "high"]);
const count = z.number().int().nonnegative();
const nullableCount = count.nullable();

export const candidateSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]*$/),
  role: z.enum(AB_ROLES),
  provider: z.string().min(1),
  model: z.string().min(1),
  reasoning,
  service_tier: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/).optional(),
  base: z.boolean().optional(),
  route: z
    .strictObject({ tools: z.array(z.string().min(1)).optional(), skills: z.array(z.string().min(1)).optional() })
    .optional(),
});
export type Candidate = z.infer<typeof candidateSchema>;

export const candidatesFile = z.strictObject({
  runs_per_candidate: z.number().int().min(1),
  candidates: z.array(candidateSchema).min(1),
});

export const caseSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  kind: z.enum(["calibration", "control"]),
  title: z.string().min(1),
  task: z.string().min(1),
});

export const casesFile = z.strictObject({
  base_tree: z.string().regex(/^[0-9a-f]{40}$/),
  cases: z.array(caseSchema).min(1),
});
export type CaseDef = z.infer<typeof caseSchema>;

export const pricesFile = z.strictObject({
  source: z.string().min(1),
  unit: z.string().min(1),
  prices: z.record(
    z.string(),
    z.strictObject({ input: z.number().nonnegative(), cached: z.number().nonnegative().optional(), output: z.number().nonnegative() }),
  ),
});

export const resultRecord = z
  .strictObject({
    schema: z.literal(1),
    role: z.enum(AB_ROLES),
    candidate: z.string().min(1),
    variable: z.enum(["model", "route"]),
    case: z.string().min(1),
    case_kind: z.enum(["calibration", "control"]),
    repeat: z.number().int().min(1),
    provider: z.string().min(1),
    model: z.string().min(1),
    reasoning,
    service_tier: z.string().nullable(),
    snapshot_fingerprint: z.string().min(1),
    profile_version: z.string(),
    input_revision: z.strictObject({ base_sha: z.string().min(1), frozen_sha256: z.string().min(1) }),
    freeze_commit: z.string().min(1).nullable(),
    run_id: z.string().min(1),
    quality: z.strictObject({
      accepted: z.boolean(),
      score: z.number().nullable(),
      details: z.array(z.string()),
    }),
    rework: z.strictObject({ steps: count, rejected_reports: count, rejected_transitions: count }),
    time: z.strictObject({ wall_ms: z.number().nonnegative(), compute_ms: z.number().nonnegative().nullable() }),
    usage: z.strictObject({
      input_tokens: nullableCount,
      output_tokens: nullableCount,
      cached_input_tokens: nullableCount,
      source: z.enum(["thread_events", "unknown"]),
    }),
    cost: z.strictObject({ usd: z.number().nonnegative().nullable(), source: z.string().min(1) }),
    intervention: z.boolean(),
    peeked: z.boolean(),
    writes_violation: z.boolean(),
  })
  .superRefine((value, context) => {
    if (value.case_kind === "control" && value.freeze_commit === null) {
      context.addIssue({ code: "custom", path: ["freeze_commit"], message: "a control result carries the freeze commit" });
    }
    if (value.cost.usd === null && value.cost.source !== "unknown") {
      context.addIssue({ code: "custom", path: ["cost"], message: "a null cost has the source unknown" });
    }
    if (value.cost.usd !== null && value.cost.source === "unknown") {
      context.addIssue({ code: "custom", path: ["cost"], message: "a known cost has a price source" });
    }
  });
export type ResultRecord = z.infer<typeof resultRecord>;

export function reworkTotal(record: Pick<ResultRecord, "rework">): number {
  return record.rework.steps + record.rework.rejected_reports + record.rework.rejected_transitions;
}
