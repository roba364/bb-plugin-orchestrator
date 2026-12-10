import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

import { profilesOf, type EngineContext } from "./context";
import { profilesView, profilesViewSchema } from "./profiles/view";

const json = z.json();

export const engineRpcContract = defineRpcContract({
  orchGetProfiles: { input: z.null(), output: profilesViewSchema },
  orchGetRun: {
    input: z.object({ runId: z.string().min(1) }).strict(),
    output: z
      .object({
        id: z.string(),
        taskKey: z.string(),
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
        steps: z.array(
          z.object({
            id: z.string(),
            role: z.string(),
            threadId: z.string(),
            attempt: z.number(),
            status: z.string(),
            verdict: json.nullable(),
            artifactPath: z.string().nullable(),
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
});

export function registerRpc(context: EngineContext): void {
  const { bb, store } = context;
  bb.rpc.register(engineRpcContract, {
    orchGetProfiles: () => profilesView(profilesOf(context)),
    orchGetRun({ runId }) {
      const run = store.getRun(runId);
      if (!run) return null;
      return {
        id: run.id,
        taskKey: run.task_key,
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
        steps: store.listSteps(run.id).map((step) => ({
          id: step.id,
          role: step.role,
          threadId: step.thread_id,
          attempt: step.attempt,
          status: step.status,
          verdict: step.verdict_json === null ? null : JSON.parse(step.verdict_json),
          artifactPath: step.artifact_path,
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
  });
}
