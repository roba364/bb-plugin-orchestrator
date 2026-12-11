import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { EngineContext } from "../context";
import { loadBundles } from "../retro/feed";
import { buildMetrics } from "../retro/metrics";
import { computeRunTiming } from "../retro/timing";
import { collectRunCost } from "./collect";
import { loadStandConfig, resultPath } from "./config";
import { readAllEvents } from "./events";
import { evaluateRole, type Observation } from "./evaluate";
import { gradeOfRun, gradesOfRun, GRADED_ROLES } from "./grade";
import type { RunPayload } from "./start";
import { resultRecord, type AbRole, type ResultRecord } from "./types";

const INTERVENTION_KINDS = new Set(["attention_raised", "resumed_by_owner"]);

function endReasons(context: EngineContext, runId: string): string[] {
  const out: string[] = [];
  for (const event of context.store.listEvents(runId)) {
    const payload = JSON.parse(event.payload_json) as Record<string, unknown>;
    if (event.kind === "scope_rejected") {
      const files = Array.isArray(payload.files) && payload.files.length > 0 ? `: ${payload.files.join(", ")}` : "";
      out.push(`scope_rejected (${String(payload.kind ?? "")})${files}${payload.message ? ` ${String(payload.message)}` : ""}`);
    } else if (event.kind === "report_invalid") {
      out.push(`report_invalid: ${Array.isArray(payload.problems) ? payload.problems.join("; ") : String(payload.problems ?? "")}`);
    } else if (event.kind === "run_finished" && payload.status !== "done") {
      out.push(`run ${String(payload.status)}: ${String(payload.reason ?? "no reason")} (${String(payload.cause ?? "unknown cause")})`);
    }
  }
  return out;
}

export async function collectRecord(
  context: EngineContext,
  runId: string,
  options: { observation?: Observation } = {},
): Promise<{ ok: true; record: ResultRecord; path: string } | { ok: false; error: string }> {
  const { store } = context;
  const ab = store.abByRef("role_run", runId);
  if (!ab) return { ok: false, error: `run ${runId} is not a stand run` };
  const payload = ab.payload as unknown as RunPayload;
  const run = store.getRun(runId);
  if (!run) return { ok: false, error: `run ${runId} not found` };
  if (run.status === "active") return { ok: false, error: `run ${runId} is still active: wait for the report` };
  const loaded = loadStandConfig(context.root);
  if (!loaded.ok) return loaded;
  const steps = store.listSteps(runId);
  const step = steps.filter((entry) => entry.role === payload.role && !entry.thread_id.startsWith("frozen:")).at(-1);
  if (!step) return { ok: false, error: `run ${runId} has no ${payload.role} step` };
  const log = await readAllEvents(context.bb, step.thread_id);
  if (!log.ok) return { ok: false, error: log.error };
  const events = log.rows.map((row) => JSON.stringify((row as { data?: unknown }).data ?? row));
  const graded = (GRADED_ROLES as readonly string[]).includes(payload.role);
  const grade = graded ? gradeOfRun(context, runId) : undefined;
  if (graded && step.status === "reported" && (!grade || grade.payload.status !== "graded")) {
    return { ok: false, error: `the ${payload.role} artifact is not graded yet: run \`ab grade ${runId}\` and wait for the grader` };
  }
  const profilesRole = (() => {
    const snapshot = JSON.parse(run.profile_snapshot ?? "{}") as { roleProfiles?: Record<string, string> };
    return /^writes:\s*true/m.test(snapshot.roleProfiles?.[payload.role] ?? "");
  })();
  const evaluated =
    step.status === "reported"
      ? await evaluateRole({
          role: payload.role as AbRole,
          caseId: payload.case,
          ortDir: join(context.root, "eval/ort"),
          worktree: run.worktree_path ?? "",
          baseSha: run.base_sha,
          taskKey: payload.task_key,
          writes: profilesRole,
          events,
          observation: options.observation,
        })
      : { accepted: false, score: null, details: ["the step ended without a report", ...endReasons(context, runId)], peeked: false, writes_violation: false };
  const details = [...evaluated.details];
  let accepted = evaluated.accepted;
  let score = evaluated.score;
  if (grade) {
    score = grade.payload.total ?? null;
    if (!grade.payload.passed) {
      accepted = false;
      details.push(`the grader rubric score ${grade.payload.total?.toFixed(2)} is below the pass mark or a critical item failed`);
    }
  }
  const finished = graded ? gradesOfRun(context, runId).filter((entry) => entry.payload.status === "graded") : [];
  if (finished.length > 1) {
    const totals = finished.map((entry) => entry.payload.total ?? 0);
    details.push(`${finished.length} grades (${totals.map((total) => total.toFixed(2)).join(", ")}), spread ${(Math.max(...totals) - Math.min(...totals)).toFixed(2)}; the first grade decides`);
  }
  const [bundle] = await loadBundles(context, [run]);
  const metrics = buildMetrics({ bundles: [bundle!], from: 0, to: Date.now() + 1, includeStand: true });
  const roleMetrics = metrics.roles.find((entry) => entry.role === payload.role);
  const timing = computeRunTiming(bundle!);
  const { usage, cost } = await collectRunCost(
    context.bb,
    [{ threadId: step.thread_id, model: payload.model, tier: payload.service_tier }],
    loaded.config.prices,
  );
  const record: ResultRecord = {
    schema: 1,
    role: payload.role as AbRole,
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
    run_id: runId,
    quality: { accepted, score, details },
    rework: {
      steps: roleMetrics?.reworkSteps ?? 0,
      rejected_reports: roleMetrics?.rejectedReports ?? 0,
      rejected_transitions: roleMetrics?.rejectedTransitions ?? 0,
    },
    time: {
      wall_ms: Math.max(0, (step.ended_at ?? Date.now()) - step.started_at),
      compute_ms: timing.roles[payload.role]?.computeMs ?? null,
    },
    usage,
    cost,
    intervention: bundle!.events.some((event) => INTERVENTION_KINDS.has(event.kind)),
    peeked: evaluated.peeked,
    writes_violation: evaluated.writes_violation,
  };
  const parsed = resultRecord.safeParse(record);
  if (!parsed.success) return { ok: false, error: `the result record is invalid: ${parsed.error.message}` };
  const path = join(context.root, resultPath(record.role, record.candidate, record.case, record.repeat));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(parsed.data, null, 2)}\n`);
  return { ok: true, record: parsed.data, path };
}

export function readRecords(root: string, role?: string): ResultRecord[] {
  const out: ResultRecord[] = [];
  const base = join(root, "eval/results");
  if (!existsSync(base)) return out;
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".json")) {
        const parsed = resultRecord.safeParse(JSON.parse(readFileSync(full, "utf8")));
        if (parsed.success && (!role || parsed.data.role === role)) out.push(parsed.data);
      }
    }
  };
  walk(base);
  return out;
}
