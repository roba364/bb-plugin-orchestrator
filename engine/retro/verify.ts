import type { PluginAgentToolResult } from "@get-bb/plugin-sdk";

import { findTask, getTaskById, type EngineContext, type TrackerTask } from "../context";
import type { RetroCardRow, RunRow } from "../store/runs";
import { fail, succeed } from "../tools";
import type { TargetMetric } from "./card";
import { loadBundles } from "./feed";
import { buildMetrics } from "./metrics";
import { timeToMerge } from "./timing";

export const OUTCOMES = ["confirmed", "worsened", "insufficient_data"] as const;
export const DECISIONS = ["keep", "revert", "iterate"] as const;

const EVIDENCE_OUTCOMES = new Set<string>(["confirmed", "worsened"]);
const IN_REVIEW_OR_DONE = new Set(["in_review", "done"]);
const MAX_TIME = Number.MAX_SAFE_INTEGER;

export type MetricValue = { value: number | null; n: number; runIds: string[] };

type Baseline = { text: string; targetMetric: TargetMetric; profileVersion: string };

function baselineOf(card: RetroCardRow): Baseline {
  return JSON.parse(card.baseline_json) as Baseline;
}

async function metricValue(context: EngineContext, runs: RunRow[], target: TargetMetric): Promise<MetricValue> {
  const runIds = runs.map((run) => run.id);
  if (runs.length === 0) return { value: null, n: 0, runIds };
  const bundles = await loadBundles(context, runs);
  if (target.metric === "timeToMerge") {
    const merged = runs.map((run) => timeToMerge(run).ms).filter((ms): ms is number => ms !== null);
    return { value: merged.length === 0 ? null : merged.reduce((sum, ms) => sum + ms, 0) / merged.length, n: merged.length, runIds };
  }
  const metrics = buildMetrics({ bundles, from: 0, to: MAX_TIME, includeStand: true });
  const role = metrics.roles.find((entry) => entry.role === target.role);
  if (!role) return { value: null, n: 0, runIds };
  if (target.metric === "computeMsMean") return { value: role.computeMs.mean, n: role.computeMs.n, runIds };
  return { value: role[target.metric] as number | null, n: role.observations, runIds };
}

function comparableRuns(context: EngineContext, card: RetroCardRow): RunRow[] {
  const { store } = context;
  const target = baselineOf(card).targetMetric;
  const chains = new Set(
    store.listCases(card.id).map((entry) => store.getRun(entry.run_id)?.chain).filter((chain): chain is string => !!chain),
  );
  return store
    .listRunsInWindow(card.created_at + 1, MAX_TIME)
    .filter(
      (run) =>
        run.profile_version !== card.profile_version &&
        (chains.size === 0 || chains.has(run.chain)) &&
        !store.latestEvent(run.id, "stand_event") &&
        (target.role === null || store.listSteps(run.id).some((step) => step.role === target.role)),
    );
}

async function cardTask(context: EngineContext, card: RetroCardRow): Promise<TrackerTask | null> {
  return card.task_id ? getTaskById(context, card.task_id) : null;
}

async function original(context: EngineContext, card: RetroCardRow): Promise<MetricValue> {
  const runs = context.store
    .listCases(card.id)
    .map((entry) => context.store.getRun(entry.run_id))
    .filter((run): run is RunRow => !!run);
  return metricValue(context, runs, baselineOf(card).targetMetric);
}

export async function listCards(context: EngineContext) {
  const { store } = context;
  const cards = [];
  for (const card of store.listCards()) {
    const task = await cardTask(context, card);
    cards.push({
      cardKey: task?.key ?? null,
      dedupKey: card.dedup_key,
      state: card.state,
      status: task?.status ?? null,
      profileVersion: card.profile_version,
      targetMetric: baselineOf(card).targetMetric,
      cases: store.listCases(card.id).map((entry) => entry.run_id),
      checks: store.listChecks(card.id).map((check) => ({
        outcome: check.outcome,
        decision: check.decision,
        runIds: JSON.parse(check.run_ids_json) as string[],
        at: check.created_at,
      })),
    });
  }
  return cards;
}

export async function pendingChecks(context: EngineContext) {
  const { store } = context;
  const pending = [];
  for (const card of store.listCards()) {
    const task = await cardTask(context, card);
    if (!task || !IN_REVIEW_OR_DONE.has(task.status)) continue;
    if (store.listChecks(card.id).some((check) => EVIDENCE_OUTCOMES.has(check.outcome))) continue;
    const baseline = baselineOf(card);
    const comparable = comparableRuns(context, card);
    const before = await original(context, card);
    pending.push({
      cardKey: task.key,
      dedupKey: card.dedup_key,
      status: task.status,
      profileVersion: card.profile_version,
      targetMetric: baseline.targetMetric,
      baseline: { text: baseline.text, ...before },
      current: await metricValue(context, comparable, baseline.targetMetric),
      comparableRuns: comparable.map((run) => ({
        runId: run.id,
        taskKey: run.task_key,
        profileVersion: run.profile_version,
        createdAt: run.created_at,
      })),
    });
  }
  return pending;
}

export type VerifyInput = {
  cardKey?: string;
  dedupKey?: string;
  outcome: (typeof OUTCOMES)[number];
  runIds: string[];
  decision: (typeof DECISIONS)[number];
  evidence: string;
};

function show(value: MetricValue): string {
  return `${value.value === null ? "no value" : value.value} (n=${value.n})`;
}

export async function retroVerify(context: EngineContext, input: VerifyInput): Promise<PluginAgentToolResult> {
  const { store, tracker } = context;
  if (typeof input.evidence !== "string" || input.evidence.trim() === "") return fail("evidence is required");
  let card: RetroCardRow | undefined;
  let task: TrackerTask | null = null;
  if (input.cardKey) {
    task = await findTask(context, input.cardKey);
    card = task ? store.cardOfTask(task.id) : undefined;
    if (!card) return fail(`${input.cardKey} is not a retro card filed by the orchestrator`);
  } else if (input.dedupKey) {
    card = store.listCards().filter((entry) => entry.dedup_key === input.dedupKey!.trim().toLowerCase()).at(-1);
    if (!card) return fail(`no retro card with dedup key ${input.dedupKey}`);
    task = await cardTask(context, card);
  } else {
    return fail("cardKey or dedupKey is required");
  }
  if (!task) return fail(`the task of card ${card.dedup_key} no longer exists in the tracker`);

  const given = [...new Set(input.runIds)];
  const missing = given.filter((id) => !store.getRun(id));
  if (missing.length > 0) return fail(`unknown run ids: ${missing.join(", ")}`);
  const comparableIds = new Set(comparableRuns(context, card).map((run) => run.id));
  const used = given.filter((id) => comparableIds.has(id)).map((id) => store.getRun(id)!);
  const ignored = given.filter((id) => !comparableIds.has(id));
  if (EVIDENCE_OUTCOMES.has(input.outcome) && used.length === 0) {
    return fail(
      `merge alone does not confirm an effect: ${input.outcome} needs at least one run created after the card on another profile version (card version ${card.profile_version}); record insufficient_data or wait for a comparable run`,
    );
  }
  const key = JSON.stringify([...given].sort());
  if (store.listChecks(card.id).some((check) => check.run_ids_json === key)) {
    return succeed({ status: "already_recorded", cardKey: task.key, runIds: given });
  }

  const target = baselineOf(card).targetMetric;
  const before = await original(context, card);
  const now = await metricValue(context, used, target);
  const versions = [...new Set(used.map((run) => run.profile_version))];
  const body = [
    "Retro · check",
    `Outcome: ${input.outcome} · decision: ${input.decision}`,
    `Profile version: ${card.profile_version} → ${versions.length === 0 ? "none" : versions.join(", ")}`,
    `Runs: ${used.length === 0 ? "none" : used.map((run) => `\`${run.id}\``).join(", ")}${ignored.length > 0 ? ` (ignored, not comparable: ${ignored.join(", ")})` : ""}`,
    `${target.role ? `${target.role} · ` : ""}${target.metric}: ${show(before)} → ${show(now)}`,
    "",
    input.evidence.trim(),
  ].join("\n");
  await tracker.call("createComment", { taskId: task.id, body, notify: false });
  store.addCheck({ cardId: card.id, outcome: input.outcome, decision: input.decision, runIds: given, evidence: input.evidence.trim() });
  return succeed({
    status: "recorded",
    cardKey: task.key,
    outcome: input.outcome,
    decision: input.decision,
    original: before,
    current: now,
    ignoredRunIds: ignored,
  });
}
