import { z } from "zod";

import { findTask, getTaskById, type EngineContext } from "../context";
import { fail, succeed } from "../tools";
import { buildRunCase } from "./case";
import { backfillCiSnapshots } from "./ci";
import { loadBundles } from "./feed";
import { retroFile } from "./file";
import { buildMetrics } from "./metrics";
import { DECISIONS, listCards, OUTCOMES, pendingChecks, retroVerify } from "./verify";
import { CARD_METRICS } from "./card";

const DEFAULT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const COMMENT_LIMIT = 20;
const COMMENT_BODY_LIMIT = 500;

const NOT_RETRO = "this tool is for the retro thread; start one with `bb orchestrator retro`";

export function registerRetroTools(context: EngineContext): void {
  const { bb, store, tracker } = context;

  bb.agents.registerTool({
    name: "orch_metrics",
    description:
      "Metrics of orchestrator runs over a period: per-role rework share, rejected reports, back-edge threads, rejected transitions, steps without a report, model time, usage, request-to-ready/merge times, time to merge, pushes and CI runs of PRs. Runs are taken by creation time in [from, to); the default is the last 30 days. Retro thread only.",
    parameters: z.object({
      from: z.number().optional(),
      to: z.number().optional(),
      roles: z.array(z.string()).optional(),
      chain: z.string().optional(),
      groupBy: z.literal("profile_version").optional(),
      includeStand: z.boolean().optional(),
    }),
    async execute(input, ctx) {
      if (!store.isRetroThread(ctx.threadId)) return fail(NOT_RETRO);
      const to = input.to ?? Date.now();
      const from = input.from ?? to - DEFAULT_WINDOW_MS;
      if (from >= to) return fail("from must be earlier than to");
      const runs = store.listRunsInWindow(from, to);
      await backfillCiSnapshots(context, runs);
      const bundles = await loadBundles(context, runs);
      const metrics = buildMetrics({ bundles, from, to, roles: input.roles, chain: input.chain, groupBy: input.groupBy, includeStand: input.includeStand });
      return succeed({ ...metrics, pendingChecks: await pendingChecks(context), cards: await listCards(context) });
    },
  });

  bb.agents.registerTool({
    name: "orch_run_case",
    description:
      "Restore the context of one run for analysis: the task and request, epic, attempts with step and thread ids, profile and code versions, acceptance criteria, reviewer verdict, gate and CI, evidence, timing, outcome (success, blocked, acceptance_unverified, stand_event) and the gaps of old data. Retro thread only.",
    parameters: z.object({ runId: z.string().min(1) }),
    async execute({ runId }, ctx) {
      if (!store.isRetroThread(ctx.threadId)) return fail(NOT_RETRO);
      const run = store.getRun(runId);
      if (!run) return fail(`run ${runId} not found`);
      await backfillCiSnapshots(context, [run]);
      const [bundle] = await loadBundles(context, [store.getRun(runId)!]);
      const task = run.task_id ? await getTaskById(context, run.task_id) : await findTask(context, run.task_key);
      const parent = task?.parentTaskId ? await getTaskById(context, task.parentTaskId) : null;
      let comments: { author: string | null; createdAt: string | null; body: string }[] = [];
      if (task) {
        try {
          const listed = (await tracker.call("listComments", { taskId: task.id })) as {
            comments: { author?: string | null; createdAt?: string | null; body: string }[];
          };
          comments = listed.comments.slice(-COMMENT_LIMIT).map((comment) => ({
            author: comment.author ?? null,
            createdAt: comment.createdAt ?? null,
            body: comment.body.length > COMMENT_BODY_LIMIT ? `${comment.body.slice(0, COMMENT_BODY_LIMIT)}…` : comment.body,
          }));
        } catch {
          comments = [];
        }
      }
      const view = buildRunCase({
        bundle: bundle!,
        task: { key: run.task_key, title: task?.title ?? null, description: task?.description ?? null },
        epic: parent ? { key: parent.key, title: parent.title } : null,
        gate: store.latestGate(run.id) ?? null,
        comments,
      });
      if (!task) view.gaps.push(`task ${run.task_key} no longer exists in the tracker`);
      return succeed(view);
    },
  });

  bb.agents.registerTool({
    name: "orch_retro_file",
    description:
      "File a retro card in the ORCH-RETRO epic (created if missing, found by its stable link otherwise). One card is one mechanism and one changed variable. An open card with the same dedupKey gets a comment instead of a new task; the same run never adds a second case. Pass { runId, outcome: 'no_finding', note } when the analysis found nothing. Retro thread only.",
    parameters: z.object({
      runId: z.string().min(1),
      stepId: z.string().optional(),
      dedupKey: z.string().optional(),
      title: z.string().optional(),
      observation: z.string().optional(),
      cause: z.string().optional(),
      alternatives: z.array(z.string()).optional(),
      change: z.string().optional(),
      baseline: z.string().optional(),
      targetMetric: z.object({ role: z.string().optional(), metric: z.enum(CARD_METRICS) }).optional(),
      qualityGuard: z.string().optional(),
      controlExample: z.string().optional(),
      nextComparable: z.string().optional(),
      outcome: z.string().optional(),
      note: z.string().optional(),
    }),
    async execute(input, ctx) {
      if (!store.isRetroThread(ctx.threadId)) return fail(NOT_RETRO);
      return retroFile(context, input, { projectId: ctx.projectId });
    },
  });

  bb.agents.registerTool({
    name: "orch_retro_verify",
    description:
      "Record the check of an implemented retro card: confirmed, worsened or insufficient_data, with the comparable run ids, the decision on the version (keep, revert, iterate) and the evidence. confirmed and worsened need a run created after the card on another profile version; a merge alone confirms nothing. Returns the original and the new value of the card's target metric. Retro thread only.",
    parameters: z.object({
      cardKey: z.string().optional(),
      dedupKey: z.string().optional(),
      outcome: z.enum(OUTCOMES),
      runIds: z.array(z.string()),
      decision: z.enum(DECISIONS),
      evidence: z.string(),
    }),
    async execute(input, ctx) {
      if (!store.isRetroThread(ctx.threadId)) return fail(NOT_RETRO);
      try {
        return await retroVerify(context, input);
      } catch (error) {
        return fail(`orch_retro_verify failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  });
}
