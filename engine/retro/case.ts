import { splitFrontmatter } from "../profiles/load";
import { artifactView } from "../run-view";
import type { GateRow } from "../store/runs";
import { parseEvents } from "./types";
import { ciStatOf, type CiStat } from "./metrics";
import { computeRunTiming, requestTimes } from "./timing";
import type { RunBundle } from "./types";

export type CaseOutcome = "success" | "blocked" | "acceptance_unverified" | "stand_event";

export type CaseInput = {
  bundle: RunBundle;
  task: { key: string; title: string | null; description: string | null };
  epic: { key: string; title: string | null } | null;
  gate: GateRow | null;
  comments: { author: string | null; createdAt: string | null; body: string }[];
};

export type RunCase = {
  runId: string;
  task: { key: string; title: string | null; description: string | null; request: string | null; descriptionAtStart: false };
  epic: { key: string; title: string | null } | null;
  attempts: {
    stepId: string;
    threadId: string;
    role: string;
    attempt: number;
    status: string;
    verdict: Record<string, unknown> | null;
    artifact: { path: string; availability: string } | null;
  }[];
  versions: { profile: string; baseSha: string | null; pushedHead: string | null };
  quality: {
    acceptance: string[] | null;
    reviewer: { status: string; summary: string | null; findings: unknown } | null;
    gate: { state: string; head: string; command: string; exitCode: number | null; onPushedHead: boolean } | null;
    ci: CiStat | null;
  };
  evidence: {
    prUrl: string | null;
    artifacts: { stepId: string; role: string; attempt: number; path: string; availability: string }[];
    comments: CaseInput["comments"];
  };
  rejections: { eventId: number; kind: string; stepId: string | null; role: string | null; reason: string; files: string[]; count: number | null; max: number | null }[];
  timing: Omit<ReturnType<typeof requestTimes>, "gaps"> & { compute: ReturnType<typeof computeRunTiming> };
  outcome: CaseOutcome | null;
  gaps: string[];
};

function verdictOf(json: string | null): Record<string, unknown> | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function acceptanceOf(bundle: RunBundle, gaps: string[]): string[] | null {
  const planner = [...bundle.steps].reverse().find((step) => step.role === "planner");
  if (!planner) return null;
  if (planner.artifact_text === null) {
    gaps.push("planner artifact snapshot is missing; acceptance criteria are unknown");
    return null;
  }
  const split = splitFrontmatter(planner.artifact_text);
  const list = "error" in split ? null : (split.data as { acceptance?: unknown } | null)?.acceptance;
  if (!Array.isArray(list)) {
    gaps.push("planner artifact has no readable acceptance list");
    return null;
  }
  return list.map((entry) =>
    typeof entry === "string" ? entry : String((entry as { criterion?: unknown } | null)?.criterion ?? JSON.stringify(entry)),
  );
}

export function buildRunCase(input: CaseInput): RunCase {
  const { bundle, task, epic, gate, comments } = input;
  const { run } = bundle;
  const gaps: string[] = ["task description at the start of the run is not stored; the current text is shown"];
  const acceptance = acceptanceOf(bundle, gaps);
  const reviewerStep = [...bundle.steps].reverse().find((step) => step.role === "reviewer" && step.status === "reported");
  const reviewerVerdict = reviewerStep ? verdictOf(reviewerStep.verdict_json) : null;
  const reviewer = reviewerVerdict
    ? {
        status: String(reviewerVerdict.status),
        summary: typeof reviewerVerdict.summary === "string" ? reviewerVerdict.summary : null,
        findings: reviewerVerdict.findings ?? null,
      }
    : null;
  const ci = ciStatOf(bundle);
  if (run.pr_url && !ci) gaps.push("CI runs snapshot of the pull request is missing");
  const onPushedHead = !!gate && !!run.pushed_head && gate.head === run.pushed_head;
  const ciGreen = !!bundle.ci?.ok && !!run.pushed_head &&
    bundle.ci.runs.some((entry) => entry.status === "completed" && entry.conclusion === "success" && entry.head_sha === run.pushed_head);
  const positive = reviewer?.status === "ok" || (onPushedHead && gate!.state === "green") || ciGreen;
  const timing = computeRunTiming(bundle);
  const times = requestTimes({ request: bundle.request, runs: [bundle] });
  gaps.push(...times.gaps, ...timing.gaps);
  const attempts = bundle.steps.map((step) => {
    const view = artifactView(step, bundle.steps);
    if (view && view.availability !== "stored") gaps.push(`artifact snapshot of ${step.role}#${step.attempt} is not stored (${view.availability})`);
    if (step.status !== "running" && step.input_tokens === null) gaps.push(`usage of ${step.role}#${step.attempt} is unknown`);
    return {
      stepId: step.id,
      threadId: step.thread_id,
      role: step.role,
      attempt: step.attempt,
      status: step.status,
      verdict: verdictOf(step.verdict_json),
      artifact: view ? { path: view.path, availability: view.availability } : null,
    };
  });
  const roleOf = new Map(bundle.steps.map((step) => [step.id, step.role]));
  const rejections = parseEvents(bundle.events)
    .filter((event) => event.kind === "scope_rejected" || event.kind === "report_invalid" || event.kind === "transition_rejected")
    .map((event) => {
      const stepId = typeof event.payload.stepId === "string" ? event.payload.stepId : null;
      const files = Array.isArray(event.payload.files) ? event.payload.files.map(String) : [];
      const kind = String(event.payload.kind ?? "");
      const reason =
        event.kind === "scope_rejected"
          ? kind === "violation"
            ? `outside the plan scope: ${files.join(", ")}`
            : `scope check ${kind}: ${String(event.payload.message ?? "")}`.trim()
          : event.kind === "report_invalid"
            ? String(Array.isArray(event.payload.problems) ? event.payload.problems.join("; ") : event.payload.problems ?? "")
            : `transition from ${String(event.payload.from ?? "?")} refused`;
      return {
        eventId: event.id,
        kind: event.kind,
        stepId,
        role: stepId ? roleOf.get(stepId) ?? null : event.kind === "transition_rejected" ? String(event.payload.from ?? "") || null : null,
        reason,
        files,
        count: typeof event.payload.count === "number" ? event.payload.count : null,
        max: typeof event.payload.max === "number" ? event.payload.max : null,
      };
    });
  let outcome: CaseOutcome | null;
  if (bundle.events.some((event) => event.kind === "stand_event")) outcome = "stand_event";
  else if (run.status === "blocked" || run.status === "failed") outcome = "blocked";
  else if (run.status === "active") outcome = null;
  else outcome = acceptance && acceptance.length > 0 && !positive ? "acceptance_unverified" : "success";
  const { gaps: _ignored, ...timingTimes } = times;
  return {
    runId: run.id,
    task: { ...task, request: task.description, descriptionAtStart: false },
    epic,
    attempts,
    versions: { profile: run.profile_version, baseSha: run.base_sha, pushedHead: run.pushed_head },
    quality: {
      acceptance,
      reviewer,
      gate: gate ? { state: gate.state, head: gate.head, command: gate.command, exitCode: gate.exit_code, onPushedHead } : null,
      ci,
    },
    evidence: {
      prUrl: run.pr_url,
      artifacts: attempts
        .filter((entry) => entry.artifact)
        .map((entry) => ({ stepId: entry.stepId, role: entry.role, attempt: entry.attempt, ...entry.artifact! })),
      comments,
    },
    rejections,
    timing: { ...timingTimes, compute: timing },
    outcome,
    gaps: [...new Set(gaps)],
  };
}
