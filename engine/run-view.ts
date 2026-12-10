import type { z } from "zod";

import { attentionOf } from "./attention";
import { MAX_MANAGER_RECOVERIES } from "./manager-recovery";
import { HANDOFF_OWNER_ACTION, MAX_HANDOFF_ATTEMPTS } from "./handoff";
import type { LoadResult } from "./profiles/load";
import type { EventRow, GateRow, RunRow, StepRow } from "./store/runs";
import { sumUsage } from "./usage";

type Json = z.infer<ReturnType<typeof z.json>>;

export type ArtifactAvailability = "stored" | "path_only" | "overwritten";

export type ArtifactView = {
  path: string;
  sha256: string | null;
  bytes: number | null;
  availability: ArtifactAvailability;
};

export function artifactView(step: StepRow, steps: StepRow[]): ArtifactView | null {
  if (!step.artifact_path) return null;
  if (step.artifact_text !== null) {
    return {
      path: step.artifact_path,
      sha256: step.artifact_sha256,
      bytes: Buffer.byteLength(step.artifact_text),
      availability: "stored",
    };
  }
  const index = steps.findIndex((entry) => entry.id === step.id);
  const replaced = steps.slice(index + 1).some((later) => later.artifact_path === step.artifact_path);
  return { path: step.artifact_path, sha256: null, bytes: null, availability: replaced ? "overwritten" : "path_only" };
}

export type HistoryView = { limited: boolean; note: string | null };

export function historyOf(steps: StepRow[]): HistoryView {
  const lost = steps.filter((step) => artifactView(step, steps)?.availability === "overwritten");
  if (lost.length === 0) return { limited: false, note: null };
  const roles = [...new Set(lost.map((step) => step.role))].join(", ");
  return {
    limited: true,
    note: `Earlier attempts of ${roles} were reported before artifact snapshots were kept; their files were overwritten by a later attempt, so only the last report can be shown.`,
  };
}

export type ReworkView = { loop: string; reason: string };

export function reworkOfSteps(steps: StepRow[], events: EventRow[]): Map<string, ReworkView> {
  const result = new Map<string, ReworkView>();
  let pending: (ReworkView & { role: string }) | null = null;
  for (const event of events) {
    const payload = JSON.parse(event.payload_json) as Record<string, unknown>;
    if (event.kind === "transition") {
      pending =
        payload.rework === true
          ? { role: String(payload.to), loop: String(payload.loop), reason: String(payload.reason ?? "") }
          : null;
    } else if (event.kind === "step_failed") {
      const cause = String(payload.cause);
      const error = typeof payload.error === "string" && payload.error ? `: ${payload.error}` : "";
      pending = {
        role: String(payload.role),
        loop: String(payload.loop),
        reason: `${payload.role} ended without a report (${cause}${error})`,
      };
    } else if (event.kind === "step_started" && pending && payload.role === pending.role) {
      const step = steps.find((entry) => entry.role === payload.role && entry.attempt === payload.attempt);
      if (step) result.set(step.id, { loop: pending.loop, reason: pending.reason });
      pending = null;
    }
  }
  return result;
}

export function stepUsage(step: StepRow) {
  if (step.input_tokens === null || step.output_tokens === null || step.cached_input_tokens === null || step.usage_at === null) {
    return null;
  }
  return {
    inputTokens: step.input_tokens,
    outputTokens: step.output_tokens,
    cachedInputTokens: step.cached_input_tokens,
    readAt: step.usage_at,
  };
}

export type DeliveryView = {
  state: "ok" | "retrying" | "stalled";
  attempts: number;
  lastError: string | null;
  nextAttemptAt: number | null;
  ownerAction: string | null;
};

export function deliveryOf(steps: StepRow[]): DeliveryView {
  const pending = steps.filter((step) => step.status !== "running" && step.handoff_delivered_at === null).at(-1);
  if (!pending || (pending.handoff_attempts === 0 && pending.handoff_error === null)) {
    return { state: "ok", attempts: 0, lastError: null, nextAttemptAt: null, ownerAction: null };
  }
  const stalled = pending.handoff_attempts >= MAX_HANDOFF_ATTEMPTS;
  return {
    state: stalled ? "stalled" : "retrying",
    attempts: pending.handoff_attempts,
    lastError: pending.handoff_error,
    nextAttemptAt: stalled ? null : pending.handoff_next_at,
    ownerAction: stalled ? HANDOFF_OWNER_ACTION : null,
  };
}

export type RunViewInput = {
  run: RunRow;
  steps: StepRow[];
  events: EventRow[];
  reworks: { loop: string; count: number }[];
  profiles: LoadResult;
  gate?: GateRow | null;
  title: string | null;
};

export function buildRunView({ run, steps, events, reworks, profiles, gate = null, title }: RunViewInput) {
  const reasons = reworkOfSteps(steps, events);
  const max = profiles.ok ? (profiles.chains.get(run.chain)?.maxRework ?? null) : null;
  return {
    id: run.id,
    taskKey: run.task_key,
    taskTitle: title,
    chain: run.chain,
    fixPushes: {
      used: run.fix_pushes,
      max: profiles.ok ? (profiles.chains.get(run.chain)?.fixPushBudget ?? null) : null,
    },
    gate: gate
      ? {
          state: gate.state,
          head: gate.head,
          exitCode: gate.exit_code,
          command: gate.command,
          tail: gate.tail ?? "",
          endedAt: gate.ended_at,
        }
      : null,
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
    delivery: deliveryOf(steps),
    recovery: { count: run.recovery_count, max: MAX_MANAGER_RECOVERIES },
    attention: attentionOf(run),
    history: historyOf(steps),
    reworks: reworks.map(({ loop, count }) => ({ loop, count, max })),
    steps: steps.map((step) => {
      const role = profiles.ok ? profiles.roles.get(step.role) : undefined;
      return {
        id: step.id,
        role: step.role,
        threadId: step.thread_id,
        attempt: step.attempt,
        status: step.status,
        verdict: step.verdict_json === null ? null : (JSON.parse(step.verdict_json) as Json),
        artifactPath: step.artifact_path,
        artifact: artifactView(step, steps),
        usage: stepUsage(step),
        settings: role
          ? { provider: role.providerId, model: role.model, reasoning: role.reasoningLevel, serviceTier: role.serviceTier }
          : null,
        rework: reasons.get(step.id) ?? null,
        startedAt: step.started_at,
        endedAt: step.ended_at,
      };
    }),
    events: events.map((event) => ({
      id: event.id,
      ts: event.ts,
      kind: event.kind,
      payload: JSON.parse(event.payload_json) as Json,
    })),
  };
}

export function buildRunSummary(run: RunRow, steps: StepRow[], reworks: { count: number }[], title: string | null) {
  return {
    id: run.id,
    taskKey: run.task_key,
    taskTitle: title,
    chain: run.chain,
    state: run.state,
    status: run.status,
    createdAt: run.created_at,
    finishedAt: run.finished_at,
    mergedAt: run.merged_at,
    prUrl: run.pr_url,
    managerThreadId: run.manager_thread_id,
    reworkTotal: reworks.reduce((sum, entry) => sum + entry.count, 0),
    usage: sumUsage(steps),
    needsAttention: run.attention_json !== null,
  };
}
