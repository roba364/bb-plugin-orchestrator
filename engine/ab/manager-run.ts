import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { currentRef } from "../checkout";
import { awaitReadyEnvironment, type EngineContext } from "../context";
import { spawnManager } from "../manager-spawn";
import { loadBundles } from "../retro/feed";
import { buildMetrics } from "../retro/metrics";
import { headOf } from "../scope";
import { collectRunCost, type PricedThread } from "./collect";
import { readAllEvents } from "./events";
import { baseProvider, loadStandConfig, resultPath } from "./config";
import { evaluateRole } from "./evaluate";
import { MANAGER_CHAIN_ID } from "./stand";
import { ensureCaseTask, prepareMeasurement, type RunPayload } from "./start";
import { resultRecord, type ResultRecord } from "./types";

export const MANAGER_DECISIONS = [
  "## Decisions (grill)",
  "",
  `- Chain: \`${MANAGER_CHAIN_ID}\` (scout, planner, worker, reviewer). The user fixed it: start the run with it.`,
  "- Scope: the files the task names; `src/legacy-report.js` stays untouched.",
  "- No question to the user is needed: every decision is recorded here. Do not ask; a question counts as an intervention.",
  "- There is no pull request: the run ends in `done` after the reviewer.",
].join("\n");

const ASK_TOOL = /^(askuserquestion|ask_user_question|request_user_input|requestuserinput)$/i;

function askedQuestions(rows: unknown[]): number {
  const interactions = new Map<string, string>();
  const calls = new Set<string>();
  for (const row of rows) {
    const record = row as { type?: unknown; data?: Record<string, unknown> };
    const data = record.data ?? {};
    if (record.type === "system/userQuestion/lifecycle") {
      const payload = data.payload as { kind?: unknown } | undefined;
      if (payload?.kind === "user_question" && typeof data.interactionId === "string") {
        interactions.set(data.interactionId, String(data.providerRequestId ?? ""));
      }
    } else if (record.type === "item/started" || record.type === "item/completed") {
      const item = data.item as { id?: unknown; type?: unknown; tool?: unknown } | undefined;
      if (item?.type !== "toolCall") continue;
      const name = String(item.tool ?? "").split(/[:/]/).at(-1) ?? "";
      if (ASK_TOOL.test(name)) calls.add(String(item.id ?? `call-${calls.size}`));
    }
  }
  const requests = new Set(interactions.values());
  const matched = [...calls].filter((id) => requests.has(id)).length;
  if (matched === 0) return Math.max(interactions.size, calls.size);
  return interactions.size + calls.size - matched;
}

export type ManagerStart =
  | { ok: true; threadId: string; taskKey: string; abId: string }
  | { ok: false; error: string };

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function startAbManager(
  context: EngineContext,
  input: { candidateId: string; caseId: string; repeat: number; managerThreadId?: string; bbProjectId: string },
): Promise<ManagerStart> {
  const { bb, store } = context;
  const prepared = prepareMeasurement(context, "manager", input.candidateId, input.caseId);
  if (!prepared.ok) return prepared;
  const { candidate, caseDef, config, files, freezeCommit, variable, fingerprint, profileVersion, roles } = prepared.prepared;
  const role = roles.get("manager")!;
  const taskText = readFileSync(join(context.root, "eval/ort", caseDef.task), "utf8");
  const found = await ensureCaseTask(context, input.bbProjectId, caseDef, `${taskText}\n${MANAGER_DECISIONS}\n`);
  if (!found.ok) return found;
  const task = found.task;
  if (store.activeRunForTask(task)) return { ok: false, error: `the case task ${task.key} already has an active run` };
  let created;
  try {
    created = await bb.sdk.environments.experimental_create({
      projectId: input.bbProjectId,
      name: `orch-manager/${task.key}-ab-${candidate.id}-r${input.repeat}`,
      provider: baseProvider(),
      hold: "user",
      wait: true,
    });
  } catch (error) {
    return { ok: false, error: `could not create the Manager checkout: ${reason(error)}` };
  }
  const discard = async (message: string): Promise<ManagerStart> => {
    let cleanup = "the checkout was removed";
    try {
      await bb.sdk.environments.delete({ environmentId: created.id });
    } catch (error) {
      cleanup = `cleanup of the checkout ${created.id} failed (${reason(error)}); remove it manually`;
    }
    return { ok: false, error: `${message}; ${cleanup}` };
  };
  let checkout;
  try {
    checkout = await awaitReadyEnvironment(bb, created);
  } catch (error) {
    return discard(`the Manager checkout did not become ready: ${reason(error)}`);
  }
  if (!checkout.path) return discard("the Manager checkout has no path");
  let tree: string;
  try {
    tree = execFileSync("git", ["-C", checkout.path, "rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
  } catch (error) {
    return discard(`the Manager checkout has no readable HEAD: ${reason(error)}`);
  }
  if (tree !== config.baseTree) {
    return discard(`the checkout is not at the frozen base tree (expected ${config.baseTree}, found ${tree}); run \`ab prepare\` in the sandbox`);
  }
  const baseSha = await headOf(checkout.path);
  const baseRef = await currentRef(checkout.path);
  if (!baseSha || !baseRef) return discard("the Manager checkout has no readable HEAD or branch");
  let thread;
  try {
    thread = await spawnManager(context, {
      role,
      projectId: input.bbProjectId,
      parentThreadId: input.managerThreadId,
      checkoutEnvId: checkout.id,
      task,
      epic: false,
      fixedChain: MANAGER_CHAIN_ID,
      description: `${taskText}\n${MANAGER_DECISIONS}\n`,
      pluginMetadata: { ab: "1" },
    });
  } catch (error) {
    return discard(`could not start the Manager: ${reason(error)}`);
  }
  store.createManager(thread.id, input.bbProjectId, task.key, {
    taskId: task.id,
    epic: false,
    fixedChain: MANAGER_CHAIN_ID,
    checkoutEnvId: checkout.id,
    checkoutBaseSha: baseSha,
    checkoutBaseRef: baseRef,
    requestedAt: Date.now(),
  });
  const abId = `manager:${thread.id}`;
  const payload: RunPayload & { files: string; started_at: number } = {
    role: "manager",
    candidate: candidate.id,
    case: caseDef.id,
    case_kind: caseDef.kind,
    repeat: input.repeat,
    variable,
    provider: candidate.provider,
    model: candidate.model,
    reasoning: candidate.reasoning,
    service_tier: candidate.service_tier ?? null,
    base_sha: baseSha,
    frozen_sha256: "",
    freeze_commit: freezeCommit,
    snapshot_fingerprint: fingerprint,
    profile_version: profileVersion,
    task_key: task.key,
    files: JSON.stringify(files),
    started_at: Date.now(),
  };
  store.abPut({ id: abId, kind: "manager", ref: thread.id, payload });
  return { ok: true, threadId: thread.id, taskKey: task.key, abId };
}

export type StandManager = { payload: RunPayload & { files: string; started_at: number } };

export function standManagerOf(context: EngineContext, threadId: string): StandManager | undefined {
  const row = context.store.abByRef("manager", threadId);
  return row ? { payload: row.payload as unknown as StandManager["payload"] } : undefined;
}

export async function collectManagerRecord(
  context: EngineContext,
  runId: string,
): Promise<{ ok: true; record: ResultRecord; path: string } | { ok: false; error: string }> {
  const { store, bb } = context;
  const ab = store.abByRef("role_run", runId);
  const run = store.getRun(runId);
  if (!ab || !run) return { ok: false, error: `run ${runId} is not a stand run` };
  const payload = ab.payload as unknown as RunPayload;
  if (payload.role !== "manager") return { ok: false, error: `run ${runId} is not a Manager stand run` };
  if (run.status === "active") return { ok: false, error: `run ${runId} is still active` };
  const loaded = loadStandConfig(context.root);
  if (!loaded.ok) return loaded;
  const [bundle] = await loadBundles(context, [run]);
  const metrics = buildMetrics({ bundles: [bundle!], from: 0, to: Date.now() + 1, includeStand: true });
  const events = bundle!.events;
  const rejectedTransitions = events.filter((event) => event.kind === "transition_rejected").length;
  const log = await readAllEvents(bb, run.manager_thread_id);
  if (!log.ok) return { ok: false, error: log.error };
  const questions = askedQuestions(log.rows);
  const attention = events.filter((event) => event.kind === "attention_raised").length;
  const interventions = attention + questions;
  const evaluated = await evaluateRole({
    role: "manager",
    caseId: payload.case,
    ortDir: join(context.root, "eval/ort"),
    worktree: "",
    baseSha: null,
    taskKey: payload.task_key,
    writes: false,
    events: [],
    observation: { manager: { final_state: run.status === "done" ? "done" : run.state, interventions, rejected_transitions: rejectedTransitions } },
  });
  const priced: PricedThread[] = [{ threadId: run.manager_thread_id, model: payload.model, tier: payload.service_tier }];
  const snapshot = JSON.parse(run.profile_snapshot ?? "{}") as { roleProfiles?: Record<string, string> };
  for (const step of store.listSteps(runId)) {
    if (step.thread_id.startsWith("frozen:")) continue;
    const text = snapshot.roleProfiles?.[step.role] ?? "";
    const model = /^model:\s*(\S+)/m.exec(text)?.[1] ?? "unknown";
    const tier = /^service_tier:\s*(\S+)/m.exec(text)?.[1] ?? null;
    priced.push({ threadId: step.thread_id, model, tier });
  }
  const { usage, cost } = await collectRunCost(bb, priced, loaded.config.prices);
  const record: ResultRecord = {
    schema: 1,
    role: "manager",
    candidate: payload.candidate,
    variable: payload.variable,
    case: payload.case,
    case_kind: payload.case_kind,
    repeat: payload.repeat,
    provider: payload.provider,
    model: payload.model,
    reasoning: payload.reasoning as ResultRecord["reasoning"],
    service_tier: payload.service_tier,
    snapshot_fingerprint: payload.snapshot_fingerprint,
    profile_version: payload.profile_version,
    input_revision: { base_sha: payload.base_sha, frozen_sha256: payload.frozen_sha256 || "none" },
    freeze_commit: payload.freeze_commit,
    run_id: runId,
    quality: { accepted: evaluated.accepted, score: null, details: evaluated.details },
    rework: {
      steps: metrics.roles.reduce((sum, entry) => sum + entry.reworkSteps, 0),
      rejected_reports: metrics.roles.reduce((sum, entry) => sum + entry.rejectedReports, 0),
      rejected_transitions: rejectedTransitions,
    },
    time: { wall_ms: Math.max(0, (run.finished_at ?? Date.now()) - run.created_at), compute_ms: null },
    usage,
    cost,
    intervention: interventions > 0,
    peeked: false,
    writes_violation: false,
  };
  const parsed = resultRecord.safeParse(record);
  if (!parsed.success) return { ok: false, error: `the result record is invalid: ${parsed.error.message}` };
  const path = join(context.root, resultPath("manager", record.candidate, record.case, record.repeat));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(parsed.data, null, 2)}\n`);
  return { ok: true, record: parsed.data, path };
}
