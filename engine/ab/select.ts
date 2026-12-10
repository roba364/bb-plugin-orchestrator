import { reworkTotal, type ResultRecord } from "./types";

export const TIE_BAND = 0.2;
export const MIN_RUNS = 2;

export type RowState = "eligible" | "rejected" | "unstable" | "incomplete";

export type SelectionRow = {
  candidate: string;
  n: number;
  accepted: number;
  interventions: number;
  rework: number;
  time_ms: number;
  cost_usd: number | null;
  state: RowState;
};

export type SelectionStatus = "selected" | "tie" | "unstable" | "needs_cost" | "none";

export type Selection = {
  role: string;
  status: SelectionStatus;
  chosen: string | null;
  winner: boolean;
  reason: string;
  rows: SelectionRow[];
};

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function clean(record: ResultRecord): boolean {
  return record.quality.accepted && !record.intervention && !record.peeked && !record.writes_violation;
}

function rowOf(candidate: string, records: ResultRecord[]): SelectionRow {
  const accepted = records.filter((record) => record.quality.accepted).length;
  const cleanRuns = records.filter(clean).length;
  const costs = records.map((record) => record.cost.usd);
  let state: RowState;
  if (records.length < MIN_RUNS) state = "incomplete";
  else if (cleanRuns === records.length) state = "eligible";
  else if (accepted > 0 && records.every((record) => !record.intervention && !record.peeked && !record.writes_violation)) state = "unstable";
  else state = "rejected";
  return {
    candidate,
    n: records.length,
    accepted,
    interventions: records.filter((record) => record.intervention || record.peeked || record.writes_violation).length,
    rework: mean(records.map(reworkTotal)),
    time_ms: mean(records.map((record) => record.time.wall_ms)),
    cost_usd: costs.some((cost) => cost === null) ? null : mean(costs as number[]),
    state,
  };
}

function apart(fast: number, slow: number): boolean {
  if (fast === slow) return false;
  if (fast === 0) return true;
  return (slow - fast) / fast >= TIE_BAND;
}

export function selectCandidate(role: string, records: ResultRecord[]): Selection {
  const byCandidate = new Map<string, ResultRecord[]>();
  for (const record of records) {
    const list = byCandidate.get(record.candidate) ?? [];
    list.push(record);
    byCandidate.set(record.candidate, list);
  }
  const rows = [...byCandidate.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([candidate, list]) => rowOf(candidate, list));
  const base = { role, rows };
  const eligible = rows.filter((row) => row.state === "eligible");
  if (eligible.length === 0) {
    const unstable = rows.some((row) => row.state === "unstable");
    return {
      ...base,
      status: unstable ? "unstable" : "none",
      chosen: null,
      winner: false,
      reason: unstable
        ? "no candidate was accepted in every run; an unstable one needs an extra run"
        : "no candidate was accepted in every run without interventions",
    };
  }
  const fewest = Math.min(...eligible.map((row) => row.rework));
  const group = eligible.filter((row) => row.rework === fewest).sort((left, right) => left.time_ms - right.time_ms);
  if (group.length === 1) {
    return { ...base, status: "selected", chosen: group[0]!.candidate, winner: true, reason: eligible.length === 1 ? "the only candidate accepted in every run" : "fewest reworks" };
  }
  const fastest = group[0]!;
  const contenders = group.filter((row) => !apart(fastest.time_ms, row.time_ms));
  if (contenders.length === 1) {
    return { ...base, status: "selected", chosen: fastest.candidate, winner: true, reason: "equal reworks, clearly faster" };
  }
  if (contenders.some((row) => row.cost_usd === null)) {
    return { ...base, status: "needs_cost", chosen: null, winner: false, reason: "time is within 20% and a cost is unknown: add a price and select again" };
  }
  const byCost = [...contenders].sort((left, right) => (left.cost_usd as number) - (right.cost_usd as number));
  const cheapest = byCost[0]!;
  const close = byCost.filter((row) => !apart(cheapest.cost_usd as number, row.cost_usd as number));
  if (close.length === 1) {
    return { ...base, status: "selected", chosen: cheapest.candidate, winner: true, reason: "equal reworks, time within 20%, clearly cheaper" };
  }
  return { ...base, status: "tie", chosen: cheapest.candidate, winner: false, reason: "equal reworks, time and cost within 20%: the cheaper one, no winner" };
}
