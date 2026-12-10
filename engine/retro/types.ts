import type { CiStoredRun, EventRow, RunRow, StepRow } from "../store/runs";

export type StartSource = "requested" | "manager_created" | "run_created";

export type RunBundle = {
  run: RunRow;
  steps: StepRow[];
  events: EventRow[];
  ci: { ok: boolean; runs: CiStoredRun[] } | null;
  longLived: ReadonlySet<string>;
  prChain: boolean;
  taskId: string | null;
  epic: { taskId: string; key: string } | null;
  request: { at: number; source: StartSource };
};

export type ParsedEvent = { id: number; ts: number; kind: string; payload: Record<string, unknown> };

export function parseEvents(events: EventRow[]): ParsedEvent[] {
  return events.map((event) => ({
    id: event.id,
    ts: event.ts,
    kind: event.kind,
    payload: JSON.parse(event.payload_json) as Record<string, unknown>,
  }));
}

export const RETRO_TOOLS = ["orch_metrics", "orch_run_case", "orch_retro_file", "orch_retro_verify"];
