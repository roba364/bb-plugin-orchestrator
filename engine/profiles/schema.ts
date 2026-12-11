import { z } from "zod";

export const FIELD_TYPES = ["string", "number", "boolean", "string[]"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];

export type VerdictSpec = {
  status: string[];
  fields: Record<string, { type: FieldType; required: boolean }>;
};

export type Selection =
  | { status: "pending" }
  | { status: "excluded"; reason: string }
  | { status: "selected" | "tie"; results: string; freeze_commit: string; runs: number };

export type RoleDef = {
  id: string;
  providerId: string;
  model: string;
  reasoningLevel: "low" | "medium" | "high";
  serviceTier: string | null;
  skills: string[];
  tools: string[];
  writes: boolean;
  selection: Selection;
  parent: string | null;
  longLived: boolean;
  artifact: string | null;
  verdictSpec: VerdictSpec | null;
  verdict: z.ZodType | null;
  body: string;
};

export type ChainDef = {
  id: string;
  initial: string;
  states: string[];
  terminals: string[];
  transitions: Record<string, string[]>;
  conditions: Record<string, string>;
  maxRework: number;
  fixPushBudget: number | null;
};

const fieldSpec = z.strictObject({
  type: z.enum(FIELD_TYPES),
  required: z.boolean().default(true),
});

const verdictShape = z.strictObject({
  status: z.array(z.string().min(1)).min(1),
  fields: z.record(z.string(), fieldSpec),
});

export const roleFrontmatter = z.strictObject({
  long_lived: z.boolean().default(false),
  artifact: z.string().min(1).optional(),
  verdict: verdictShape.optional(),
});

export const legacyRoleFrontmatter = roleFrontmatter.extend({
  provider: z.string().min(1),
  model: z.string().min(1),
  reasoning: z.enum(["low", "medium", "high"]),
  skills: z.array(z.string()).default([]),
  writes: z.boolean().default(false),
});

export const selectionSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("pending") }),
  z.strictObject({ status: z.literal("excluded"), reason: z.string().trim().min(1, "reason must not be empty") }),
  z.strictObject({
    status: z.enum(["selected", "tie"]),
    results: z.string().min(1),
    freeze_commit: z.string().min(1),
    runs: z.number().int().min(1),
  }),
]);

export const profileFile = z.strictObject({
  provider: z.string().min(1),
  model: z.string().min(1),
  reasoning: z.enum(["low", "medium", "high"]),
  service_tier: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]*$/)
    .optional(),
  skills: z.array(z.string().min(1)),
  tools: z.array(z.string().min(1)),
  writes: z.boolean(),
  selection: selectionSchema,
});

export const chainSpec = z.strictObject({
  initial: z.string().min(1),
  states: z.array(z.string().min(1)).min(1),
  terminals: z.array(z.string()),
  max_rework: z.number().int().min(0),
  fix_push_budget: z.number().int().min(1).optional(),
  transitions: z.record(
    z.string(),
    z.array(
      z.union([
        z.string(),
        z.strictObject({
          to: z.string().min(1),
          when: z.strictObject({ status: z.string().min(1) }),
        }),
      ]),
    ),
  ),
});

export const profilesFrontmatter = z.strictObject({
  chains: z.record(z.string(), z.unknown()),
});

const fieldSchemas: Record<FieldType, () => z.ZodType> = {
  string: () => z.string(),
  number: () => z.number(),
  boolean: () => z.boolean(),
  "string[]": () => z.array(z.string()),
};

export function hasSummary(spec: VerdictSpec): boolean {
  const summary = spec.fields.summary;
  return summary !== undefined && summary.type === "string" && summary.required;
}

export function compileVerdict(spec: VerdictSpec): z.ZodType {
  const shape: Record<string, z.ZodType> = {
    status: z.enum(spec.status as [string, ...string[]]),
  };
  for (const [name, field] of Object.entries(spec.fields)) {
    const base = fieldSchemas[field.type]();
    shape[name] = field.required ? base : base.optional();
  }
  return z.strictObject(shape);
}

export function describeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join(".");
      if (issue.code === "invalid_type" && /received undefined/.test(issue.message)) {
        return `${path} is required`;
      }
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}
