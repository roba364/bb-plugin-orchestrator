import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

import { findRunTask, profilesOf, profilesOfRun, type EngineContext } from "./context";
import type { RunRow } from "./store/runs";
import { profilesView, profilesViewSchema } from "./profiles/view";
import { clearAttention } from "./attention";
import { sweepRun } from "./sweep";
import { artifactView, buildRunSummary, buildRunView, type ArtifactAvailability } from "./run-view";

const json = z.json();

const nullableCount = z.number().nullable();

const availabilitySchema = z.enum(["stored", "path_only", "overwritten"]);

const usageSumSchema = z.object({
  inputTokens: nullableCount,
  outputTokens: nullableCount,
  cachedInputTokens: nullableCount,
  knownSteps: z.number(),
  unknownSteps: z.number(),
});

const runViewSchema = z.object({
  id: z.string(),
  taskKey: z.string(),
  taskTitle: z.string().nullable(),
  chain: z.string(),
  fixPushes: z.object({ used: z.number(), max: z.number().nullable() }),
  gate: z
    .object({
      state: z.enum(["running", "green", "red", "lost"]),
      head: z.string(),
      exitCode: z.number().nullable(),
      command: z.string(),
      tail: z.string(),
      endedAt: z.number().nullable(),
    })
    .nullable(),
  state: z.string(),
  status: z.string(),
  managerThreadId: z.string(),
  worktreeEnvironmentId: z.string(),
  worktreePath: z.string().nullable(),
  worktreeBranch: z.string().nullable(),
  profileVersion: z.string(),
  prUrl: z.string().nullable(),
  mergedAt: z.number().nullable(),
  createdAt: z.number(),
  finishedAt: z.number().nullable(),
  usage: usageSumSchema,
  delivery: z.object({
    state: z.enum(["ok", "retrying", "stalled"]),
    attempts: z.number(),
    lastError: z.string().nullable(),
    nextAttemptAt: z.number().nullable(),
    ownerAction: z.string().nullable(),
  }),
  recovery: z.object({ count: z.number(), max: z.number() }),
  attention: z
    .object({ kind: z.string(), reason: z.string(), action: z.string(), at: z.number() })
    .nullable(),
  history: z.object({ limited: z.boolean(), note: z.string().nullable() }),
  reworks: z.array(z.object({ loop: z.string(), count: z.number(), max: z.number().nullable() })),
  steps: z.array(
    z.object({
      id: z.string(),
      role: z.string(),
      threadId: z.string(),
      attempt: z.number(),
      status: z.string(),
      verdict: json.nullable(),
      artifactPath: z.string().nullable(),
      artifact: z
        .object({
          path: z.string(),
          sha256: z.string().nullable(),
          bytes: z.number().nullable(),
          availability: availabilitySchema,
        })
        .nullable(),
      usage: z
        .object({
          inputTokens: z.number(),
          outputTokens: z.number(),
          cachedInputTokens: z.number(),
          readAt: z.number(),
        })
        .nullable(),
      settings: z
        .object({ provider: z.string(), model: z.string(), reasoning: z.string(), serviceTier: z.string().nullable() })
        .nullable(),
      rework: z.object({ loop: z.string(), reason: z.string() }).nullable(),
      startedAt: z.number(),
      endedAt: z.number().nullable(),
    }),
  ),
  events: z.array(z.object({ id: z.number(), ts: z.number(), kind: z.string(), payload: json })),
});

const runSummarySchema = z.object({
  id: z.string(),
  taskKey: z.string(),
  taskTitle: z.string().nullable(),
  chain: z.string(),
  state: z.string(),
  status: z.string(),
  createdAt: z.number(),
  finishedAt: z.number().nullable(),
  mergedAt: z.number().nullable(),
  prUrl: z.string().nullable(),
  managerThreadId: z.string(),
  reworkTotal: z.number(),
  usage: usageSumSchema,
  needsAttention: z.boolean(),
});

export type RunViewDto = z.infer<typeof runViewSchema>;
export type RunSummaryDto = z.infer<typeof runSummarySchema>;
export type UsageSumDto = z.infer<typeof usageSumSchema>;

const LIST_LIMIT = 100;
const TITLE_TTL_MS = 60_000;

export const engineRpcContract = defineRpcContract({
  orchGetProfiles: { input: z.null(), output: profilesViewSchema },
  orchGetRun: {
    input: z.object({ runId: z.string().min(1) }).strict(),
    output: runViewSchema.nullable(),
  },
  orchListRuns: {
    input: z.object({ limit: z.number().int().min(1).max(LIST_LIMIT).optional() }).strict(),
    output: z.object({ runs: z.array(runSummarySchema) }),
  },
  orchResumeRun: {
    input: z.object({ runId: z.string().min(1) }).strict(),
    output: z.object({ ok: z.boolean(), reason: z.string().nullable() }),
  },
  orchGetArtifact: {
    input: z.object({ stepId: z.string().min(1) }).strict(),
    output: z
      .object({
        stepId: z.string(),
        path: z.string().nullable(),
        sha256: z.string().nullable(),
        text: z.string().nullable(),
        availability: availabilitySchema.or(z.literal("none")),
      })
      .nullable(),
  },
});

export function registerRpc(context: EngineContext): void {
  const { bb, store } = context;
  const titles = new Map<string, { title: string; at: number }>();
  const identityOf = (run: RunRow): string => run.task_id ?? run.task_key;
  const titleOf = async (run: RunRow): Promise<string | null> => {
    const identity = identityOf(run);
    const cached = titles.get(identity);
    if (cached && Date.now() - cached.at < TITLE_TTL_MS) return cached.title;
    const title = await findRunTask(context, run)
      .then((found) => (found.ok ? found.task.title : null))
      .catch(() => null);
    if (title !== null) titles.set(identity, { title, at: Date.now() });
    return title;
  };
  bb.rpc.register(engineRpcContract, {
    orchGetProfiles: () => profilesView(profilesOf(context)),
    async orchGetRun({ runId }) {
      const run = store.getRun(runId);
      if (!run) return null;
      return buildRunView({
        run,
        steps: store.listSteps(run.id),
        events: store.listEvents(run.id),
        reworks: store.listReworks(run.id),
        profiles: profilesOfRun(run),
        gate: store.latestGate(run.id),
        title: await titleOf(run),
      });
    },
    async orchListRuns({ limit }) {
      const rows = store.listRuns(limit ?? LIST_LIMIT);
      const resolved = new Map<string, string | null>();
      for (const run of rows) {
        if (!resolved.has(identityOf(run))) resolved.set(identityOf(run), await titleOf(run));
      }
      const runs = rows.map((run) =>
        buildRunSummary(run, store.listSteps(run.id), store.listReworks(run.id), resolved.get(identityOf(run)) ?? null),
      );
      return { runs };
    },
    async orchResumeRun({ runId }) {
      const run = store.getRun(runId);
      if (!run) return { ok: false, reason: "run not found" };
      if (run.status !== "active") return { ok: false, reason: `run is ${run.status}` };
      for (const step of store.listUndeliveredHandoffs().filter((entry) => entry.run_id === run.id)) {
        store.resetHandoff(step.id);
      }
      store.resetRecovery(run.id);
      clearAttention(context, run.id);
      store.recordEvent(run.id, "resumed_by_owner", {});
      await sweepRun(context, run.id);
      return { ok: true, reason: null };
    },
    orchGetArtifact({ stepId }) {
      const step = store.getStep(stepId);
      if (!step) return null;
      const view = artifactView(step, store.listSteps(step.run_id));
      return {
        stepId: step.id,
        path: view?.path ?? null,
        sha256: view?.sha256 ?? null,
        text: step.artifact_text,
        availability: (view?.availability ?? "none") as ArtifactAvailability | "none",
      };
    },
  });
}
