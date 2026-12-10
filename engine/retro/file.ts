import { randomUUID } from "node:crypto";
import type { PluginAgentToolResult } from "@get-bb/plugin-sdk";

import { getTaskById, type EngineContext, type TrackerTask } from "../context";
import { epicChildren } from "../epic";
import { fail, succeed } from "../tools";
import { dedupMarker, normalizeKey, renderCard, validateFields, type CardFields, type RawCard } from "./card";
import { resolveRetroEpic } from "./epic";
import { serial } from "./lock";

const CLAIM_STALE_MS = 60_000;
const CLOSED = new Set(["done", "canceled"]);

export type RetroFileInput = RawCard & {
  runId: string;
  stepId?: string;
  dedupKey?: string;
  outcome?: string;
  note?: string;
};

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function caseComment(input: { runId: string; stepId: string | null; profileVersion: string; observation: string }): string {
  return [
    "Retro · new case",
    `Run: \`${input.runId}\`${input.stepId ? ` · step \`${input.stepId}\`` : ""} · profile \`${input.profileVersion}\``,
    "",
    input.observation,
  ].join("\n");
}

async function recoverClaim(context: EngineContext, dedupKey: string): Promise<string | null> {
  const { store } = context;
  const claim = store.cardByKey(dedupKey);
  if (!claim || claim.state !== "creating") return null;
  if (Date.now() - claim.created_at < CLAIM_STALE_MS) return `a card for ${dedupKey} is being created; retry in a minute`;
  const epicId = store.retroEpicId();
  const epic = epicId ? await getTaskById(context, epicId) : null;
  const marker = dedupMarker(dedupKey);
  const recorded = new Set(store.listCards().map((card) => card.task_id));
  const match = epic
    ? (await epicChildren(context, epic))
        .filter((child) => (child.description ?? "").includes(marker) && !CLOSED.has(child.status) && !recorded.has(child.id))
        .at(-1)
    : undefined;
  if (match) store.fileCard(claim.id, match.id);
  else store.dropCard(claim.id);
  return null;
}

async function addCase(
  context: EngineContext,
  cardId: string,
  task: TrackerTask,
  run: { id: string; profile_version: string },
  step: string | null,
  cardFields: CardFields,
  key: string,
): Promise<PluginAgentToolResult> {
  const { store, tracker } = context;
  if (store.hasCase(cardId, run.id)) return succeed({ status: "duplicate_case", cardKey: task.key, dedupKey: key, runId: run.id });
  store.addCase({ cardId, runId: run.id, stepId: step, observation: cardFields.observation });
  try {
    await tracker.call("createComment", {
      taskId: task.id,
      body: caseComment({ runId: run.id, stepId: step, profileVersion: run.profile_version, observation: cardFields.observation }),
      notify: false,
    });
  } catch (error) {
    store.removeCase(cardId, run.id);
    throw error;
  }
  return succeed({ status: "commented", cardKey: task.key, dedupKey: key, runId: run.id });
}

async function createCard(
  context: EngineContext,
  bbProjectId: string,
  run: { id: string; profile_version: string },
  step: string | null,
  cardFields: CardFields,
  key: string,
): Promise<PluginAgentToolResult> {
  const { store, tracker } = context;
  const resolved = await resolveRetroEpic(context, bbProjectId);
  if ("error" in resolved) return fail(resolved.error);
  const { epic } = resolved;
  const id = randomUUID();
  const claimed = store.claimCard({
    id,
    dedupKey: key,
    fieldsJson: JSON.stringify(cardFields),
    profileVersion: run.profile_version,
    baselineJson: JSON.stringify({ text: cardFields.baseline, targetMetric: cardFields.targetMetric, profileVersion: run.profile_version }),
  });
  if (!claimed) return fail(`a card for ${key} is being created; retry`);
  let created: { ok: boolean; task?: TrackerTask; error?: unknown };
  try {
    created = (await tracker.call("createTask", {
      projectId: epic.projectId,
      parentTaskId: epic.id,
      title: cardFields.title,
      description: renderCard({ fields: cardFields, dedupKey: key, runId: run.id, stepId: step, profileVersion: run.profile_version }),
      status: "backlog",
    })) as typeof created;
  } catch (error) {
    store.dropCard(id);
    throw error;
  }
  if (!created.ok || !created.task) {
    store.dropCard(id);
    return fail(`could not create the card: ${JSON.stringify(created.error ?? "unknown error")}`);
  }
  store.fileCard(id, created.task.id);
  store.addCase({ cardId: id, runId: run.id, stepId: step, observation: cardFields.observation });
  return succeed({ status: "created", epicKey: epic.key, cardKey: created.task.key, dedupKey: key, runId: run.id });
}

export async function retroFile(
  context: EngineContext,
  input: RetroFileInput,
  ctx: { projectId: string },
): Promise<PluginAgentToolResult> {
  const { store, tracker } = context;
  const run = store.getRun(input.runId);
  if (!run) return fail(`run ${input.runId} not found in the orchestrator journal`);

  if (input.outcome === "no_finding") {
    if (typeof input.note !== "string" || input.note.trim() === "") return fail("note is required for outcome no_finding");
    return succeed({ status: "no_finding", runId: run.id, repeat: !store.recordNoFinding(run.id) });
  }
  if (input.outcome !== undefined) return fail(`unknown outcome ${input.outcome}; only no_finding is supported`);

  const validated = validateFields(input);
  if (!validated.ok) return fail(validated.message);
  const normalized = normalizeKey(typeof input.dedupKey === "string" ? input.dedupKey : "");
  if (!normalized.ok) return fail(normalized.message);
  const fields = validated.fields;
  const dedupKey = normalized.key;
  const stepId = typeof input.stepId === "string" && input.stepId !== "" ? input.stepId : null;

  return serial(`card:${dedupKey}`, async () => {
    try {
      const refused = await recoverClaim(context, dedupKey);
      if (refused) return fail(refused);
      const existing = store.cardByKey(dedupKey);
      if (existing) {
        const task = existing.task_id ? await getTaskById(context, existing.task_id) : null;
        if (task && !CLOSED.has(task.status)) return await addCase(context, existing.id, task, run, stepId, fields, dedupKey);
        store.closeCard(existing.id);
      }
      return await createCard(context, ctx.projectId, run, stepId, fields, dedupKey);
    } catch (error) {
      return fail(`orch_retro_file failed: ${reasonOf(error)}`);
    }
  });
}
