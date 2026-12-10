import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import { profilesOf, type EngineContext } from "../context";
import { spawnSettingsOf } from "../profiles/apply";
import { sha256 } from "../scope";
import { fail, succeed } from "../tools";
import { collectRunCost } from "./collect";
import { loadStandConfig, resultPath } from "./config";
import { evaluateRole } from "./evaluate";
import { prepareMeasurement, type RunPayload } from "./start";
import { resultRecord, type ResultRecord } from "./types";

export const RETRO_REPORT_TOOL = "orch_ab_retro_report";
export const RETRO_STAND_EXCLUDED = ["orch_retro_file", "orch_retro_verify"] as const;
export const PLANTED_PATTERN = {
  title: "worker reports rejected for scope violations",
  keywords: ["scope violation", "scope_rejected", "outside the plan scope", "out of scope"],
};

const SEEDED_RUNS = 4;
const VIOLATING_RUNS = 3;

export function seedRetroRuns(context: EngineContext, bbProjectId: string, tag: string): string[] {
  const { store } = context;
  const loaded = profilesOf(context);
  const snapshot = loaded.ok ? JSON.stringify(loaded.files) : "{}";
  const ids: string[] = [];
  for (let index = 1; index <= SEEDED_RUNS; index += 1) {
    const run = store.createRun({
      taskKey: `ORT-SEED-${tag}-${index}`,
      taskId: `0${sha256(`ab-retro-${tag}-${index}`).slice(0, 25).toUpperCase()}`,
      chain: "ab-retro-seed",
      state: "done",
      managerThreadId: `ab-retro-seed-${tag}`,
      worktreeEnvId: `ab-retro-env-${tag}-${index}`,
      worktreePath: "/nonexistent",
      worktreeBranch: "seed",
      projectId: bbProjectId,
      profileVersion: "ab-retro-seed",
      profileSnapshot: snapshot,
      baseSha: null,
    });
    store.recordEvent(run.id, "run_started", { chain: run.chain, profileVersion: "ab-retro-seed", reason: "seeded for the A/B stand" });
    store.recordEvent(run.id, "stand_event", { note: "seeded run of the retro A/B case", markedBy: "ab" });
    store.seedStep({ runId: run.id, role: "scout", artifactPath: "docs/orch/x/research.md", artifactText: "# R", sha256: sha256("# R"), verdict: { status: "ok", summary: "seeded" } });
    const violating = index <= VIOLATING_RUNS;
    const rejected = violating
      ? store.seedStep({ runId: run.id, role: "worker", artifactPath: "docs/orch/x/work.md", artifactText: "# W (rejected)", sha256: sha256("# W (rejected)"), verdict: { status: "ok", summary: "report rejected: outside the plan scope: src/legacy-report.js" } })
      : null;
    store.seedStep({ runId: run.id, role: "worker", artifactPath: "docs/orch/x/work.md", artifactText: "# W", sha256: sha256("# W"), verdict: { status: "ok", summary: "seeded" } });
    if (rejected) {
      for (let count = 1; count <= 2; count += 1) {
        store.recordEvent(run.id, "scope_rejected", { stepId: rejected.id, kind: "violation", files: ["src/legacy-report.js"], count, max: 3 });
      }
    }
    store.finishRun(run.id, "done");
    ids.push(run.id);
  }
  return ids;
}

export type RetroStart = { ok: true; threadId: string; abId: string; runIds: string[] } | { ok: false; error: string };

export async function startAbRetro(
  context: EngineContext,
  input: { candidateId: string; caseId: string; repeat: number; bbProjectId: string; parentThreadId?: string },
): Promise<RetroStart> {
  const { bb, store } = context;
  const prepared = prepareMeasurement(context, "retro", input.candidateId, input.caseId);
  if (!prepared.ok) return prepared;
  const { candidate, caseDef, freezeCommit, variable, fingerprint, profileVersion, roles } = prepared.prepared;
  const role = roles.get("retro")!;
  const abId = `retro:${input.caseId}:${candidate.id}:r${input.repeat}:${Date.now()}`;
  const runIds = seedRetroRuns(context, input.bbProjectId, abId.slice(-12));
  const prompt = [
    role.body,
    "",
    "## Scope",
    `Runs: ${runIds.join(", ")}`,
    "Pass `includeStand: true` to orch_metrics: these runs are marked as stand events on purpose.",
    "The steps of these runs are seeded: their thread ids look like `frozen:<stepId>` and have no transcripts, so do not call `bb thread log` for them. The rejected reports, with the reason and the files, are in the `rejections` list of `orch_run_case`, the counts are in `orch_metrics`.",
    "",
    "## Question",
    "Look for the recurring pattern in these runs.",
    "",
    "## A/B stand",
    `You cannot file cards. Report once with \`${RETRO_REPORT_TOOL}\`: the card proposals as text (title, pattern, evidence), or \`no_finding: true\` when there is nothing to propose.`,
  ].join("\n");
  const thread = await bb.sdk.threads.spawn({
    projectId: input.bbProjectId,
    ...(input.parentThreadId ? { parentThreadId: input.parentThreadId } : {}),
    title: "Retro · A/B stand",
    ...spawnSettingsOf(role),
    environment: { type: "project-default" },
    prompt,
    pluginMetadata: { role: "ab-retro", abId },
  });
  store.addRetroThread(thread.id);
  const payload: RunPayload & { run_ids: string[]; started_at: number; report?: { text: string; no_finding: boolean; at: number } } = {
    role: "retro",
    candidate: candidate.id,
    case: caseDef.id,
    case_kind: caseDef.kind,
    repeat: input.repeat,
    variable,
    provider: candidate.provider,
    model: candidate.model,
    reasoning: candidate.reasoning,
    service_tier: candidate.service_tier ?? null,
    base_sha: "retro-seed",
    frozen_sha256: sha256(runIds.length.toString() + PLANTED_PATTERN.title),
    freeze_commit: freezeCommit,
    snapshot_fingerprint: fingerprint,
    profile_version: profileVersion,
    task_key: "ORT-RETRO",
    run_ids: runIds,
    started_at: Date.now(),
  };
  store.abPut({ id: abId, kind: "retro", ref: thread.id, payload });
  return { ok: true, threadId: thread.id, abId, runIds };
}

export function retroToolsOf(tools: string[]): string[] {
  return [...tools.filter((name) => !(RETRO_STAND_EXCLUDED as readonly string[]).includes(name)), RETRO_REPORT_TOOL];
}

export function registerRetroReportTool(context: EngineContext): void {
  const { bb, store } = context;
  bb.agents.registerTool({
    name: RETRO_REPORT_TOOL,
    description: "Report the card proposals of the retro A/B stand, or that there is nothing to propose. Stand retro thread only.",
    parameters: z.object({ proposals: z.string().optional(), no_finding: z.boolean().optional() }),
    async execute({ proposals, no_finding }, ctx) {
      const row = store.abByRef("retro", ctx.threadId);
      if (!row) return fail("this tool is for the retro thread of the A/B stand");
      const payload = row.payload as Record<string, unknown>;
      if (payload.report) return fail("the report was already given");
      if (!no_finding && (!proposals || proposals.trim() === "")) return fail("give the card proposals or no_finding: true");
      store.abUpdate(row.id, { ...payload, report: { text: no_finding ? "no_finding" : proposals!, no_finding: no_finding === true, at: Date.now() } });
      return succeed({ ok: true });
    },
  });
}

export async function collectRetroRecord(
  context: EngineContext,
  abId: string,
): Promise<{ ok: true; record: ResultRecord; path: string } | { ok: false; error: string }> {
  const { store, bb } = context;
  const row = store.abGet(abId);
  if (!row || row.kind !== "retro") return { ok: false, error: `${abId} is not a retro stand record` };
  const payload = row.payload as unknown as RunPayload & { report?: { text: string; no_finding: boolean; at: number }; started_at: number };
  if (!payload.report) return { ok: false, error: "the retro thread has not reported yet" };
  const loaded = loadStandConfig(context.root);
  if (!loaded.ok) return loaded;
  const evaluated = await evaluateRole({
    role: "retro",
    caseId: payload.case,
    ortDir: join(context.root, "eval/ort"),
    worktree: context.root,
    baseSha: null,
    taskKey: payload.task_key,
    writes: false,
    events: [],
    observation: { retro: { reportText: payload.report.text, keywords: PLANTED_PATTERN.keywords } },
  });
  const { usage, cost } = await collectRunCost(bb, [{ threadId: row.ref, model: payload.model, tier: payload.service_tier }], loaded.config.prices);
  const record: ResultRecord = {
    schema: 1,
    role: "retro",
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
    input_revision: { base_sha: payload.base_sha, frozen_sha256: payload.frozen_sha256 },
    freeze_commit: payload.freeze_commit,
    run_id: abId,
    quality: { accepted: evaluated.accepted, score: null, details: evaluated.details },
    rework: { steps: 0, rejected_reports: 0, rejected_transitions: 0 },
    time: { wall_ms: Math.max(0, payload.report.at - payload.started_at), compute_ms: null },
    usage,
    cost,
    intervention: false,
    peeked: false,
    writes_violation: false,
  };
  const parsed = resultRecord.safeParse(record);
  if (!parsed.success) return { ok: false, error: `the result record is invalid: ${parsed.error.message}` };
  const path = join(context.root, resultPath("retro", record.candidate, record.case, record.repeat));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(parsed.data, null, 2)}\n`);
  return { ok: true, record: parsed.data, path };
}
