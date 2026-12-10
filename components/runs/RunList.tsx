import * as React from "react";
import { useBbNavigate } from "@get-bb/plugin-sdk/app";

import { Button } from "@/components/ui/button";
import { formatUsageSum } from "./format";
import { useRunList } from "./useRunsFeed";

export function RunList() {
  const navigate = useBbNavigate();
  const { runs, failure, refresh } = useRunList();
  return (
    <div data-testid="run-list" className="mx-auto flex max-w-4xl flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">Runs</h2>
        <Button size="sm" variant="outline" onClick={() => void refresh()}>
          Refresh
        </Button>
      </div>
      {failure !== null && <p className="text-sm text-destructive">{failure}</p>}
      {runs === null && failure === null && <p className="text-sm text-muted-foreground">Loading runs…</p>}
      {runs?.length === 0 && <p className="text-sm text-muted-foreground">No runs yet.</p>}
      <ul className="flex flex-col gap-2">
        {runs?.map((run) => (
          <li key={run.id}>
            <button
              type="button"
              data-testid={`run-${run.id}`}
              className="w-full rounded-lg border p-3 text-left hover:bg-state-hover"
              onClick={() => navigate.toPluginPanel("runs", { subPath: run.id })}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium">
                  {run.taskKey}
                  {run.taskTitle !== null && <span className="ml-2 font-normal">{run.taskTitle}</span>}
                </span>
                <span className="text-xs font-medium">
                  {run.needsAttention && <span className="mr-2 text-destructive">needs you</span>}
                  {run.status}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {run.chain} · {run.state}
                {run.reworkTotal > 0 && ` · ${run.reworkTotal} rework${run.reworkTotal === 1 ? "" : "s"}`}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{formatUsageSum(run.usage)}</p>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
