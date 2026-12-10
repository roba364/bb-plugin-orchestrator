import * as React from "react";

import { RunCard } from "./RunCard";
import { RunList } from "./RunList";

export function RunsPanel({ subPath }: { subPath: string }) {
  const runId = decodeURIComponent(subPath).trim();
  return runId === "" ? <RunList /> : <RunCard runId={runId} />;
}
