import * as React from "react";
import { useRealtime, useRealtimeConnectionState, useRpc } from "@get-bb/plugin-sdk/app";

import type { engineRpcContract, RunSummaryDto, RunViewDto } from "../../engine/rpc";

export const RUNS_CHANNEL = "orch-runs";

type Signal = { runId: string; eventId: number };

function readSignal(payload: unknown): Signal | null {
  const { runId, eventId } = (payload ?? {}) as { runId?: unknown; eventId?: unknown };
  return typeof runId === "string" && typeof eventId === "number" ? { runId, eventId } : null;
}

function useCoalescedLoad(load: () => Promise<void>) {
  const busy = React.useRef(false);
  const dirty = React.useRef(false);
  const loadRef = React.useRef(load);
  loadRef.current = load;
  return React.useCallback(async () => {
    if (busy.current) {
      dirty.current = true;
      return;
    }
    busy.current = true;
    try {
      do {
        dirty.current = false;
        await loadRef.current();
      } while (dirty.current);
    } finally {
      busy.current = false;
    }
  }, []);
}

function useReconnect(refresh: () => void) {
  const state = useRealtimeConnectionState();
  const previous = React.useRef(state);
  React.useEffect(() => {
    if (state === "connected" && previous.current !== "connected") refresh();
    previous.current = state;
  }, [state, refresh]);
}

export function useRunList() {
  const rpc = useRpc<typeof engineRpcContract>();
  const [runs, setRuns] = React.useState<RunSummaryDto[] | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  const refresh = useCoalescedLoad(async () => {
    try {
      setRuns((await rpc.call("orchListRuns", {})).runs);
      setFailure(null);
    } catch (error) {
      setFailure(String(error));
    }
  });
  React.useEffect(() => {
    void refresh();
  }, [refresh]);
  useRealtime(RUNS_CHANNEL, (payload) => {
    if (readSignal(payload)) void refresh();
  });
  useReconnect(() => void refresh());
  return { runs, failure, refresh };
}

export function useRunCard(runId: string) {
  const rpc = useRpc<typeof engineRpcContract>();
  const [run, setRun] = React.useState<RunViewDto | null | undefined>(undefined);
  const [failure, setFailure] = React.useState<string | null>(null);
  const seen = React.useRef(0);
  React.useEffect(() => {
    seen.current = 0;
    setRun(undefined);
  }, [runId]);
  const refresh = useCoalescedLoad(async () => {
    try {
      const loaded = await rpc.call("orchGetRun", { runId });
      seen.current = loaded?.events.reduce((max, event) => Math.max(max, event.id), 0) ?? 0;
      setRun(loaded);
      setFailure(null);
    } catch (error) {
      setFailure(String(error));
    }
  });
  React.useEffect(() => {
    void refresh();
  }, [refresh, runId]);
  useRealtime(RUNS_CHANNEL, (payload) => {
    const signal = readSignal(payload);
    if (signal && signal.runId === runId && signal.eventId > seen.current) void refresh();
  });
  useReconnect(() => void refresh());
  return { run, failure, refresh };
}

export function useArtifact() {
  const rpc = useRpc<typeof engineRpcContract>();
  return React.useCallback((stepId: string) => rpc.call("orchGetArtifact", { stepId }), [rpc]);
}

export function useResumeRun() {
  const rpc = useRpc<typeof engineRpcContract>();
  return React.useCallback((runId: string) => rpc.call("orchResumeRun", { runId }), [rpc]);
}
