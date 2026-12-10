import { reworkOfSteps } from "../run-view";
import { sumUsage, type UsageSum } from "../usage";
import { computeRunTiming, requestTimes, timeToMerge, type TimeToMerge } from "./timing";
import { parseEvents, type RunBundle, type StartSource } from "./types";

export const LOW_SAMPLE = 3;
export const WINDOW_BASIS = "orch_runs.created_at, from inclusive, to exclusive";
const FAILED_CONCLUSIONS = new Set(["failure", "timed_out", "startup_failure"]);

export type MetricsInput = {
  bundles: RunBundle[];
  from: number;
  to: number;
  roles?: string[];
  chain?: string;
  groupBy?: "profile_version";
  includeStand?: boolean;
};

export type RoleMetrics = {
  role: string;
  observations: number;
  reworkSteps: number;
  reworkShare: number | null;
  rejectedReports: number;
  backEdgeThreads: number;
  rejectedTransitions: number;
  stepsWithoutReport: number;
  stepsWithoutReportShare: number | null;
  failedCauses: Record<string, number>;
  computeMs: { mean: number | null; median: number | null; n: number };
  usage: UsageSum;
  lowSample: boolean;
};

export type CiStat = {
  completed: number;
  success: number;
  failed: number;
  cancelled: number;
  inProgress: number;
  failedShare: number | null;
  cancelledShare: number | null;
  workflowMs: number;
};

export type Summary = {
  runs: { total: number; byStatus: Record<string, number> };
  roles: RoleMetrics[];
  ranking: { role: string; reworkShare: number | null; observations: number; lowSample: boolean }[];
  tops: {
    computeMs: { role: string; mean: number }[];
    stepsWithoutReportShare: { role: string; share: number; observations: number }[];
    rejectedTransitions: { role: string; count: number }[];
  };
  waits: { humanMs: number; handoffMs: number; mergeWaitMs: number };
  prs: {
    pushesSource: "accepted ship reports";
    pushes: number;
    runs: { runId: string; taskKey: string; pushes: number; ci: CiStat | null }[];
    ci: CiStat | null;
    ciUnknownRuns: string[];
  };
};

export type RequestRecord =
  | ({ kind: "task"; taskKey: string; taskId: string | null; runIds: string[]; gaps: string[] } & ReturnType<typeof requestTimes>)
  | {
      kind: "epic";
      epicKey: string;
      epicTaskId: string;
      requestedAt: number;
      startSource: StartSource;
      note: string;
      subtasks: {
        taskKey: string;
        runIds: string[];
        readyAt: number | null;
        mergedAt: number | null;
        answerAt: number | null;
        readyToMerge: number | null;
        sinceEpicRequest: { ready: number | null; merge: number | null; answer: number | null };
      }[];
      gaps: string[];
    };

export type Metrics = Summary & {
  window: { from: number; to: number; basis: string };
  excludedStand: { runs: number; runIds: string[] };
  timeToMerge: TimeToMerge[];
  requests: RequestRecord[];
  byProfileVersion?: ({ version: string } & Summary)[];
  gaps: { runId: string; gap: string }[];
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function ciStatOf(bundle: Pick<RunBundle, "ci">): CiStat | null {
  if (!bundle.ci?.ok) return null;
  const completed = bundle.ci.runs.filter((entry) => entry.status === "completed");
  const failed = completed.filter((entry) => FAILED_CONCLUSIONS.has(entry.conclusion ?? "")).length;
  const cancelled = completed.filter((entry) => entry.conclusion === "cancelled").length;
  const workflowMs = completed.reduce((sum, entry) => {
    const start = Date.parse(entry.created_at ?? "");
    const end = Date.parse(entry.updated_at ?? "");
    return Number.isNaN(start) || Number.isNaN(end) ? sum : sum + Math.max(0, end - start);
  }, 0);
  return {
    completed: completed.length,
    success: completed.filter((entry) => entry.conclusion === "success").length,
    failed,
    cancelled,
    inProgress: bundle.ci.runs.length - completed.length,
    failedShare: completed.length === 0 ? null : failed / completed.length,
    cancelledShare: completed.length === 0 ? null : cancelled / completed.length,
    workflowMs,
  };
}

function pool(stats: CiStat[]): CiStat | null {
  if (stats.length === 0) return null;
  const sum = (pick: (stat: CiStat) => number) => stats.reduce((total, stat) => total + pick(stat), 0);
  const completed = sum((stat) => stat.completed);
  const failed = sum((stat) => stat.failed);
  const cancelled = sum((stat) => stat.cancelled);
  return {
    completed,
    success: sum((stat) => stat.success),
    failed,
    cancelled,
    inProgress: sum((stat) => stat.inProgress),
    failedShare: completed === 0 ? null : failed / completed,
    cancelledShare: completed === 0 ? null : cancelled / completed,
    workflowMs: sum((stat) => stat.workflowMs),
  };
}

function summarize(bundles: RunBundle[], roleFilter: string[] | undefined): Summary {
  type Acc = {
    observations: number;
    reworkSteps: number;
    rejectedReports: number;
    backEdgeThreads: number;
    rejectedTransitions: number;
    failed: number;
    failedCauses: Record<string, number>;
    times: number[];
    usage: { input_tokens: number | null; output_tokens: number | null; cached_input_tokens: number | null }[];
  };
  const acc = new Map<string, Acc>();
  const of = (role: string): Acc => {
    let entry = acc.get(role);
    if (!entry) {
      entry = { observations: 0, reworkSteps: 0, rejectedReports: 0, backEdgeThreads: 0, rejectedTransitions: 0, failed: 0, failedCauses: {}, times: [], usage: [] };
      acc.set(role, entry);
    }
    return entry;
  };
  const byStatus: Record<string, number> = {};
  const waits = { humanMs: 0, handoffMs: 0, mergeWaitMs: 0 };
  const prRuns: Summary["prs"]["runs"] = [];
  const ciUnknownRuns: string[] = [];
  const ciStats: CiStat[] = [];
  for (const bundle of bundles) {
    byStatus[bundle.run.status] = (byStatus[bundle.run.status] ?? 0) + 1;
    const events = parseEvents(bundle.events);
    const reworks = reworkOfSteps(bundle.steps, bundle.events);
    const timing = computeRunTiming(bundle);
    const roleOf = new Map(bundle.steps.map((step) => [step.id, step.role]));
    for (const step of bundle.steps) {
      const entry = of(step.role);
      if (step.status === "running") continue;
      entry.observations += 1;
      entry.usage.push(step);
      const rework = reworks.get(step.id);
      if (rework) {
        entry.reworkSteps += 1;
        const [from, to] = rework.loop.split(">");
        if (from !== to) entry.backEdgeThreads += 1;
      }
      if (step.status === "failed") entry.failed += 1;
      const ms = timing.roles[step.role]?.steps.find((candidate) => candidate.stepId === step.id)?.computeMs;
      if (typeof ms === "number") entry.times.push(ms);
    }
    for (const event of events) {
      if (event.kind === "report_invalid" || event.kind === "scope_rejected") {
        const role = roleOf.get(String(event.payload.stepId));
        if (role) of(role).rejectedReports += 1;
      } else if (event.kind === "transition_rejected") {
        of(String(event.payload.from)).rejectedTransitions += 1;
      } else if (event.kind === "step_failed") {
        const role = roleOf.get(String(event.payload.stepId));
        if (role) {
          const causes = of(role).failedCauses;
          const cause = String(event.payload.cause);
          causes[cause] = (causes[cause] ?? 0) + 1;
        }
      }
    }
    waits.humanMs += timing.waits.humanMs;
    waits.handoffMs += timing.waits.handoffMs;
    waits.mergeWaitMs += timing.waits.mergeWaitMs ?? 0;
    if (bundle.run.pr_url) {
      const ci = ciStatOf(bundle);
      prRuns.push({ runId: bundle.run.id, taskKey: bundle.run.task_key, pushes: 1 + bundle.run.fix_pushes, ci });
      if (ci) ciStats.push(ci);
      else ciUnknownRuns.push(bundle.run.id);
    }
  }
  const roles: RoleMetrics[] = [...acc.entries()]
    .filter(([role]) => !roleFilter || roleFilter.includes(role))
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([role, entry]) => ({
      role,
      observations: entry.observations,
      reworkSteps: entry.reworkSteps,
      reworkShare: entry.observations === 0 ? null : entry.reworkSteps / entry.observations,
      rejectedReports: entry.rejectedReports,
      backEdgeThreads: entry.backEdgeThreads,
      rejectedTransitions: entry.rejectedTransitions,
      stepsWithoutReport: entry.failed,
      stepsWithoutReportShare: entry.observations === 0 ? null : entry.failed / entry.observations,
      failedCauses: entry.failedCauses,
      computeMs: {
        mean: entry.times.length === 0 ? null : entry.times.reduce((sum, value) => sum + value, 0) / entry.times.length,
        median: median(entry.times),
        n: entry.times.length,
      },
      usage: sumUsage(entry.usage),
      lowSample: entry.observations < LOW_SAMPLE,
    }));
  const ranking = roles
    .map((entry) => ({ role: entry.role, reworkShare: entry.reworkShare, observations: entry.observations, lowSample: entry.lowSample }))
    .sort((left, right) => {
      if ((left.reworkShare === null) !== (right.reworkShare === null)) return left.reworkShare === null ? 1 : -1;
      if (left.reworkShare !== right.reworkShare) return right.reworkShare! - left.reworkShare!;
      if (left.observations !== right.observations) return right.observations - left.observations;
      return left.role.localeCompare(right.role);
    });
  return {
    runs: { total: bundles.length, byStatus },
    roles,
    ranking,
    tops: {
      computeMs: roles
        .filter((entry) => entry.computeMs.mean !== null)
        .map((entry) => ({ role: entry.role, mean: entry.computeMs.mean! }))
        .sort((left, right) => right.mean - left.mean || left.role.localeCompare(right.role)),
      stepsWithoutReportShare: roles
        .filter((entry) => entry.stepsWithoutReportShare !== null)
        .map((entry) => ({ role: entry.role, share: entry.stepsWithoutReportShare!, observations: entry.observations }))
        .sort((left, right) => right.share - left.share || right.observations - left.observations || left.role.localeCompare(right.role)),
      rejectedTransitions: roles
        .map((entry) => ({ role: entry.role, count: entry.rejectedTransitions }))
        .sort((left, right) => right.count - left.count || left.role.localeCompare(right.role)),
    },
    waits,
    prs: {
      pushesSource: "accepted ship reports",
      pushes: prRuns.reduce((sum, entry) => sum + entry.pushes, 0),
      runs: prRuns,
      ci: pool(ciStats),
      ciUnknownRuns,
    },
  };
}

function requestsOf(bundles: RunBundle[]): RequestRecord[] {
  const records: RequestRecord[] = [];
  const epics = new Map<string, RunBundle[]>();
  const tasks = new Map<string, RunBundle[]>();
  for (const bundle of bundles) {
    const key = bundle.epic ? bundle.epic.taskId : (bundle.taskId ?? bundle.run.task_key);
    const target = bundle.epic ? epics : tasks;
    const list = target.get(key) ?? [];
    list.push(bundle);
    target.set(key, list);
  }
  for (const group of tasks.values()) {
    const first = group[0]!;
    const times = requestTimes({ request: first.request, runs: group });
    records.push({ kind: "task", taskKey: first.run.task_key, taskId: first.taskId, runIds: group.map((entry) => entry.run.id), ...times });
  }
  for (const [epicTaskId, group] of epics) {
    const first = group[0]!;
    const requestedAt = Math.min(...group.map((entry) => entry.request.at));
    const subtasks = new Map<string, RunBundle[]>();
    for (const bundle of group) subtasks.set(bundle.run.task_key, [...(subtasks.get(bundle.run.task_key) ?? []), bundle]);
    const request = { at: requestedAt, source: first.request.source };
    const entries = [...subtasks.entries()].map(([taskKey, runs]) => {
      const times = requestTimes({ request, runs });
      return {
        taskKey,
        runIds: runs.map((entry) => entry.run.id),
        readyAt: times.readyAt,
        mergedAt: times.mergedAt,
        answerAt: times.answerAt,
        readyToMerge: times.readyToMerge,
        sinceEpicRequest: {
          ready: times.readyAt === null ? null : times.readyAt - requestedAt,
          merge: times.mergedAt === null ? null : times.mergedAt - requestedAt,
          answer: times.answerAt === null ? null : times.answerAt - requestedAt,
        },
      };
    });
    records.push({
      kind: "epic",
      epicKey: first.epic!.key,
      epicTaskId,
      requestedAt,
      startSource: first.request.source,
      note: "one request for the epic; sub-tasks run one after another, so a later sub-task's time since the epic request includes the earlier ones",
      subtasks: entries,
      gaps: requestTimes({ request, runs: [] }).gaps,
    });
  }
  return records;
}

export function buildMetrics(input: MetricsInput): Metrics {
  const inWindow = input.bundles.filter(
    (bundle) =>
      bundle.run.created_at >= input.from &&
      bundle.run.created_at < input.to &&
      (!input.chain || bundle.run.chain === input.chain),
  );
  const isStand = (bundle: RunBundle) => bundle.events.some((event) => event.kind === "stand_event");
  const stand = input.includeStand ? [] : inWindow.filter(isStand);
  const counted = input.includeStand ? inWindow : inWindow.filter((bundle) => !isStand(bundle));
  const summary = summarize(counted, input.roles);
  const gaps: { runId: string; gap: string }[] = [];
  for (const bundle of counted) {
    for (const gap of [...computeRunTiming(bundle).gaps, ...requestTimes({ request: bundle.request, runs: [bundle] }).gaps]) {
      gaps.push({ runId: bundle.run.id, gap });
    }
  }
  const result: Metrics = {
    ...summary,
    window: { from: input.from, to: input.to, basis: WINDOW_BASIS },
    excludedStand: { runs: stand.length, runIds: stand.map((bundle) => bundle.run.id) },
    timeToMerge: counted.map((bundle) => timeToMerge(bundle.run)),
    requests: requestsOf(counted),
    gaps,
  };
  if (input.groupBy === "profile_version") {
    const versions = new Map<string, RunBundle[]>();
    for (const bundle of counted) versions.set(bundle.run.profile_version, [...(versions.get(bundle.run.profile_version) ?? []), bundle]);
    result.byProfileVersion = [...versions.entries()].map(([version, group]) => ({ version, ...summarize(group, input.roles) }));
  }
  return result;
}
