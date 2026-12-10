import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";

import type { EngineContext } from "../context";
import { splitFrontmatter } from "../profiles/load";
import { fail, succeed } from "../tools";
import type { RunPayload } from "./start";

export const GRADER = { providerId: "codex", model: "gpt-6.2-sol", reasoningLevel: "medium" } as const;
export const GRADED_ROLES = ["planner", "reviewer"] as const;
export const GRADE_TOOL = "orch_ab_grade";

const rubricFrontmatter = z.strictObject({
  scale: z.number().int().min(1),
  threshold: z.number().min(0).max(1),
  critical_min: z.number().int().min(0),
  items: z
    .array(z.strictObject({ id: z.string().min(1), title: z.string().min(1), weight: z.number().positive(), critical: z.boolean() }))
    .min(1),
});

export type Rubric = z.infer<typeof rubricFrontmatter> & { body: string };

export function parseRubric(text: string): { ok: true; rubric: Rubric } | { ok: false; error: string } {
  const split = splitFrontmatter(text);
  if ("error" in split) return { ok: false, error: split.error };
  const parsed = rubricFrontmatter.safeParse(split.data);
  if (!parsed.success) return { ok: false, error: parsed.error.message };
  return { ok: true, rubric: { ...parsed.data, body: split.body } };
}

export type ItemScore = { id: string; score: number; note?: string };

export function scoreRubric(rubric: Rubric, scores: ItemScore[]): { total: number; passed: boolean; failedCritical: string[] } {
  const weight = rubric.items.reduce((sum, item) => sum + item.weight, 0);
  let earned = 0;
  const failedCritical: string[] = [];
  for (const item of rubric.items) {
    const score = scores.find((entry) => entry.id === item.id)?.score ?? 0;
    earned += item.weight * score;
    if (item.critical && score < rubric.critical_min) failedCritical.push(item.id);
  }
  const total = earned / (weight * rubric.scale);
  return { total, passed: total >= rubric.threshold && failedCritical.length === 0, failedCritical };
}

const MODEL_WORDS = /\b(claude(?:-code)?|opus|sonnet|haiku|codex|luna|gpt-[\w.]+)\b/gi;

export function anonymize(text: string, forbidden: string[]): string {
  let result = text;
  for (const value of forbidden.filter((entry) => entry.length > 0)) {
    result = result.split(value).join("[redacted]");
  }
  return result.replace(MODEL_WORDS, "[redacted]");
}

export type GradePayload = {
  status: "pending" | "graded";
  runId: string;
  role: string;
  threadId: string;
  scores?: ItemScore[];
  total?: number;
  passed?: boolean;
};

export function gradesOfRun(context: EngineContext, runId: string): { id: string; payload: GradePayload }[] {
  return context.store
    .abList("grade")
    .filter((row) => row.ref === runId)
    .map((row) => ({ id: row.id, payload: row.payload as unknown as GradePayload }));
}

export function gradeOfRun(context: EngineContext, runId: string): { id: string; payload: GradePayload } | undefined {
  return gradesOfRun(context, runId)[0];
}

export async function startGrade(
  context: EngineContext,
  input: { runId: string; parentThreadId?: string; projectId: string; regrade?: boolean },
): Promise<{ ok: true; gradeId: string; threadId: string } | { ok: false; error: string }> {
  const { store, bb } = context;
  const ab = store.abByRef("role_run", input.runId);
  if (!ab) return { ok: false, error: `run ${input.runId} is not a stand run` };
  const payload = ab.payload as unknown as RunPayload;
  if (!(GRADED_ROLES as readonly string[]).includes(payload.role)) {
    return { ok: false, error: `only ${GRADED_ROLES.join(" and ")} are graded; ${payload.role} is accepted by the script` };
  }
  const earlier = gradesOfRun(context, input.runId);
  if (earlier.length > 0) {
    if (!input.regrade) {
      return { ok: false, error: `run ${input.runId} already has a grade ${earlier[0]!.id} (${earlier[0]!.payload.status}); pass --regrade to grade it again (calibration runs only)` };
    }
    if (payload.case_kind !== "calibration") return { ok: false, error: `only calibration runs can be regraded; ${input.runId} is a ${payload.case_kind} run` };
    const waiting = earlier.find((entry) => entry.payload.status !== "graded");
    if (waiting) return { ok: false, error: `grade ${waiting.id} is not graded yet: wait for it before a regrade` };
  }
  const step = store.listSteps(input.runId).filter((entry) => entry.role === payload.role && entry.status === "reported").at(-1);
  if (!step?.artifact_text) return { ok: false, error: `run ${input.runId} has no reported ${payload.role} artifact to grade` };
  const rubricFile = join(context.root, "eval/rubric", `${payload.role}.md`);
  if (!existsSync(rubricFile)) return { ok: false, error: `no rubric for ${payload.role}` };
  const rubric = parseRubric(readFileSync(rubricFile, "utf8"));
  if (!rubric.ok) return { ok: false, error: `the rubric of ${payload.role} is invalid: ${rubric.error}` };
  const task = readFileSync(join(context.root, "eval/ort/tasks", `${payload.case}.md`), "utf8");
  const forbidden = [payload.candidate, payload.model, payload.provider, payload.task_key];
  const gradeId = randomUUID();
  const prompt = [
    rubric.rubric.body,
    "",
    "## Items",
    ...rubric.rubric.items.map((item) => `- \`${item.id}\` (weight ${item.weight}${item.critical ? ", critical" : ""}): ${item.title}`),
    "",
    `Scale: 0 to ${rubric.rubric.scale}. Pass: weighted share of at least ${rubric.rubric.threshold} and every critical item at ${rubric.rubric.critical_min} or more.`,
    "",
    "## Task",
    anonymize(task, forbidden),
    "",
    `## ${payload.role === "planner" ? "Plan" : "Review"} to grade`,
    "",
    anonymize(step.artifact_text, forbidden),
    "",
    `Finish by calling \`${GRADE_TOOL}\` with \`{ scores: [{ id, score, note }] }\`, one entry for every item id.`,
  ].join("\n");
  const thread = await bb.sdk.threads.spawn({
    projectId: input.projectId,
    ...(input.parentThreadId ? { parentThreadId: input.parentThreadId } : {}),
    title: "A/B grade",
    ...GRADER,
    environment: { type: "project-default" },
    prompt,
    parentNotifications: "off",
    pluginMetadata: { role: "ab-grader", gradeId },
  });
  const grade: GradePayload = { status: "pending", runId: input.runId, role: payload.role, threadId: thread.id };
  store.abPut({ id: gradeId, kind: "grade", ref: input.runId, payload: grade });
  store.abPut({ id: `grader:${gradeId}`, kind: "grader", ref: thread.id, payload: { gradeId } });
  return { ok: true, gradeId, threadId: thread.id };
}

export function isGraderThread(context: EngineContext, threadId: string): boolean {
  return context.store.abByRef("grader", threadId) !== undefined;
}

export function registerGradeTool(context: EngineContext): void {
  const { bb, store } = context;
  bb.agents.registerTool({
    name: GRADE_TOOL,
    description: "Record the rubric scores of the artifact you grade. Grader thread of the A/B stand only.",
    parameters: z.object({
      scores: z.array(z.object({ id: z.string().min(1), score: z.number().int().min(0), note: z.string().optional() })).min(1),
    }),
    async execute({ scores }, ctx) {
      const grader = store.abByRef("grader", ctx.threadId);
      if (!grader) return fail("this tool is for the grader thread of the A/B stand");
      const gradeId = String((grader.payload as { gradeId: string }).gradeId);
      const grade = store.abGet(gradeId);
      if (!grade) return fail("the grade record is missing");
      const payload = grade.payload as unknown as GradePayload;
      if (payload.status === "graded") return fail("this artifact is already graded");
      const ab = store.abByRef("role_run", payload.runId);
      const file = join(context.root, "eval/rubric", `${payload.role}.md`);
      const rubric = parseRubric(readFileSync(file, "utf8"));
      if (!ab || !rubric.ok) return fail("the rubric is unreadable");
      const ids = rubric.rubric.items.map((item) => item.id).sort();
      const given = scores.map((entry) => entry.id).sort();
      if (JSON.stringify(ids) !== JSON.stringify(given)) {
        return fail(`give exactly one score for every item: ${ids.join(", ")}`);
      }
      const high = scores.find((entry) => entry.score > rubric.rubric.scale);
      if (high) return fail(`score of ${high.id} is above the scale ${rubric.rubric.scale}`);
      const result = scoreRubric(rubric.rubric, scores);
      store.abUpdate(gradeId, { ...payload, status: "graded", scores, total: result.total, passed: result.passed });
      return succeed({ ok: true, total: result.total, passed: result.passed });
    },
  });
}
