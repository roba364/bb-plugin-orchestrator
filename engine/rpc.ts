import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

import { findTask, profilesOf, profilesOfRun, type EngineContext } from "./context";
import { profilesView, profilesViewSchema } from "./profiles/view";
import { artifactView, historyOf, type ArtifactAvailability } from "./run-view";
import { sumUsage } from "./usage";

const json = z.json();

const nullableCount = z.number().nullable();

const availabilitySchema = z.enum(["stored", "path_only", "overwritten"]);

export const engineRpcContract = defineRpcContract({
  orchGetProfiles: { input: z.null(), output: profilesViewSchema },
  orchGetRun: {
    input: z.object({ runId: z.string().min(1) }).strict(),
    output: z
      .object({
        id: z.string(),
        taskKey: z.string(),
        taskTitle: z.string().nullable(),
        chain: z.string(),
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
        usage: z.object({
          inputTokens: nullableCount,
          outputTokens: nullableCount,
          cachedInputTokens: nullableCount,
          knownSteps: z.number(),
          unknownSteps: z.number(),
        }),
        history: z.object({ limited: z.boolean(), note: z.string().nullable() }),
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
              .object({ provider: z.string(), model: z.string(), reasoning: z.string() })
              .nullable(),
            startedAt: z.number(),
            endedAt: z.number().nullable(),
          }),
        ),
        events: z.array(
          z.object({ id: z.number(), ts: z.number(), kind: z.string(), payload: json }),
        ),
      })
      .nullable(),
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
  bb.rpc.register(engineRpcContract, {
    orchGetProfiles: () => profilesView(profilesOf(context)),
    async orchGetRun({ runId }) {
      const run = store.getRun(runId);
      if (!run) return null;
      const steps = store.listSteps(run.id);
      const profiles = profilesOfRun(run);
      const taskTitle = await findTask(context, run.task_key)
        .then((task) => task?.title ?? null)
        .catch(() => null);
      return {
        id: run.id,
        taskKey: run.task_key,
        taskTitle,
        chain: run.chain,
        state: run.state,
        status: run.status,
        managerThreadId: run.manager_thread_id,
        worktreeEnvironmentId: run.worktree_env_id,
        worktreePath: run.worktree_path,
        worktreeBranch: run.worktree_branch,
        profileVersion: run.profile_version,
        prUrl: run.pr_url,
        mergedAt: run.merged_at,
        createdAt: run.created_at,
        finishedAt: run.finished_at,
        usage: sumUsage(steps),
        history: historyOf(steps),
        steps: steps.map((step) => ({
          id: step.id,
          role: step.role,
          threadId: step.thread_id,
          attempt: step.attempt,
          status: step.status,
          verdict: step.verdict_json === null ? null : JSON.parse(step.verdict_json),
          artifactPath: step.artifact_path,
          artifact: artifactView(step, steps),
          usage:
            step.input_tokens === null || step.output_tokens === null || step.cached_input_tokens === null || step.usage_at === null
              ? null
              : {
                  inputTokens: step.input_tokens,
                  outputTokens: step.output_tokens,
                  cachedInputTokens: step.cached_input_tokens,
                  readAt: step.usage_at,
                },
          settings: profiles.ok
            ? ((role) =>
                role ? { provider: role.providerId, model: role.model, reasoning: role.reasoningLevel } : null)(
                profiles.roles.get(step.role),
              )
            : null,
          startedAt: step.started_at,
          endedAt: step.ended_at,
        })),
        events: store.listEvents(run.id).map((event) => ({
          id: event.id,
          ts: event.ts,
          kind: event.kind,
          payload: JSON.parse(event.payload_json),
        })),
      };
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
