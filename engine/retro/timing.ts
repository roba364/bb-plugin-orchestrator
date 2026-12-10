import type { RunRow, StepRow } from "../store/runs";
import { parseEvents, type ParsedEvent, type RunBundle, type StartSource } from "./types";

export type WaitInterval = { from: number; to: number | null; open: boolean };

export type StepTiming = { stepId: string; attempt: number; computeMs: number | null };

export type RunTiming = {
  roles: Record<string, { computeMs: number | null; steps: StepTiming[] }>;
  waits: {
    humanMs: number;
    humanIntervals: WaitInterval[];
    handoffMs: number;
    mergeWaitMs: number | null;
    watcherSpanMs: number | null;
  };
  readyAt: number | null;
  gaps: string[];
};

export const WATCHER_GAP = "watcher work inside its span is not separated from waiting for CI, bots and the merge";

function humanIntervals(events: ParsedEvent[]): WaitInterval[] {
  const intervals: WaitInterval[] = [];
  let attention: number | null = null;
  let blocked: number | null = null;
  for (const event of events) {
    if (event.kind === "attention_raised" && attention === null) attention = event.ts;
    else if (event.kind === "attention_cleared" && attention !== null) {
      intervals.push({ from: attention, to: event.ts, open: false });
      attention = null;
    } else if (event.kind === "run_finished" && event.payload.status === "blocked" && blocked === null) blocked = event.ts;
    else if (event.kind === "resumed_by_owner" && blocked !== null) {
      intervals.push({ from: blocked, to: event.ts, open: false });
      blocked = null;
    }
  }
  if (attention !== null) intervals.push({ from: attention, to: null, open: true });
  if (blocked !== null) intervals.push({ from: blocked, to: null, open: true });
  return intervals.sort((left, right) => left.from - right.from);
}

function mergedClosed(intervals: WaitInterval[]): { from: number; to: number }[] {
  const closed = intervals.filter((entry) => entry.to !== null).map((entry) => ({ from: entry.from, to: entry.to! }));
  const result: { from: number; to: number }[] = [];
  for (const entry of closed.sort((left, right) => left.from - right.from)) {
    const last = result.at(-1);
    if (last && entry.from <= last.to) last.to = Math.max(last.to, entry.to);
    else result.push({ ...entry });
  }
  return result;
}

function overlap(from: number, to: number, blocks: { from: number; to: number }[]): number {
  let total = 0;
  for (const block of blocks) total += Math.max(0, Math.min(to, block.to) - Math.max(from, block.from));
  return total;
}

export function computeRunTiming(input: Pick<RunBundle, "run" | "steps" | "events" | "longLived">): RunTiming {
  const events = parseEvents(input.events);
  const intervals = humanIntervals(events);
  const blocks = mergedClosed(intervals);
  const roles: RunTiming["roles"] = {};
  const gaps: string[] = [];
  let watcherSpanMs: number | null = null;
  for (const step of input.steps) {
    const entry = (roles[step.role] ??= { computeMs: null, steps: [] });
    if (step.ended_at === null) {
      entry.steps.push({ stepId: step.id, attempt: step.attempt, computeMs: null });
      continue;
    }
    if (input.longLived.has(step.role)) {
      watcherSpanMs = (watcherSpanMs ?? 0) + (step.ended_at - step.started_at);
      entry.steps.push({ stepId: step.id, attempt: step.attempt, computeMs: null });
      continue;
    }
    const ms = step.ended_at - step.started_at - overlap(step.started_at, step.ended_at, blocks);
    entry.steps.push({ stepId: step.id, attempt: step.attempt, computeMs: ms });
    entry.computeMs = (entry.computeMs ?? 0) + ms;
  }
  if (watcherSpanMs !== null) gaps.push(WATCHER_GAP);
  let handoffMs = 0;
  const ordered: StepRow[] = [...input.steps].sort((left, right) => left.started_at - right.started_at);
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]!;
    const next = ordered[index]!;
    if (previous.ended_at === null || input.longLived.has(previous.role) || next.started_at < previous.ended_at) continue;
    handoffMs += next.started_at - previous.ended_at - overlap(previous.ended_at, next.started_at, blocks);
  }
  const readyAt = events.find((event) => event.kind === "pr_ready_notified")?.ts ?? null;
  const mergeWaitMs = readyAt !== null && input.run.merged_at !== null ? input.run.merged_at - readyAt : null;
  return {
    roles,
    waits: {
      humanMs: blocks.reduce((sum, block) => sum + (block.to - block.from), 0),
      humanIntervals: intervals,
      handoffMs,
      mergeWaitMs,
      watcherSpanMs,
    },
    readyAt,
    gaps,
  };
}

export type RequestTimes = {
  requestedAt: number;
  startSource: StartSource;
  requestToReady: number | null;
  readyToMerge: number | null;
  requestToMerge: number | null;
  requestToAnswer: number | null;
  readyAt: number | null;
  mergedAt: number | null;
  answerAt: number | null;
  gaps: string[];
};

function readyOf(bundle: Pick<RunBundle, "events">): number | null {
  return parseEvents(bundle.events).find((event) => event.kind === "pr_ready_notified")?.ts ?? null;
}

function earliest(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length === 0 ? null : Math.min(...known);
}

export function requestTimes(input: {
  request: { at: number; source: StartSource };
  runs: Pick<RunBundle, "run" | "events" | "prChain">[];
}): RequestTimes {
  const { request, runs } = input;
  const readyAt = earliest(runs.map(readyOf));
  const mergedAt = earliest(runs.map((entry) => entry.run.merged_at));
  const answerAt = earliest(
    runs.filter((entry) => !entry.prChain && entry.run.status === "done").map((entry) => entry.run.finished_at),
  );
  const gaps: string[] = [];
  if (request.source === "manager_created") gaps.push("request start was not captured; the Manager creation time is used");
  if (request.source === "run_created") gaps.push("request start and Manager are unknown; the run creation time is used");
  return {
    requestedAt: request.at,
    startSource: request.source,
    requestToReady: readyAt === null ? null : readyAt - request.at,
    readyToMerge: readyAt === null || mergedAt === null ? null : mergedAt - readyAt,
    requestToMerge: mergedAt === null ? null : mergedAt - request.at,
    requestToAnswer: answerAt === null ? null : answerAt - request.at,
    readyAt,
    mergedAt,
    answerAt,
    gaps,
  };
}

export type TimeToMerge = {
  runId: string;
  taskKey: string;
  ms: number | null;
  endpoints: { start: "run.created_at"; end: "run.merged_at" };
  reason: "no merge" | null;
};

export function timeToMerge(run: RunRow): TimeToMerge {
  return {
    runId: run.id,
    taskKey: run.task_key,
    ms: run.merged_at === null ? null : run.merged_at - run.created_at,
    endpoints: { start: "run.created_at", end: "run.merged_at" },
    reason: run.merged_at === null ? "no merge" : null,
  };
}
