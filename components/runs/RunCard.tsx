import * as React from "react";
import { UrlLink, useBbNavigate } from "@get-bb/plugin-sdk/app";

import { Button } from "@/components/ui/button";
import type { RunViewDto } from "../../engine/rpc";
import { formatDuration, formatTime, formatTokens, formatUsageSum } from "./format";
import { useArtifact, useResumeRun, useRunCard } from "./useRunsFeed";

type Step = RunViewDto["steps"][number];

const NOT_PRESERVED: Record<string, string> = {
  overwritten: "This report was overwritten by a later attempt and was not preserved.",
  path_only: "No snapshot of this report was kept.",
  none: "This attempt has no artifact.",
};

function ArtifactBlock({ step }: { step: Step }) {
  const fetchArtifact = useArtifact();
  const [shown, setShown] = React.useState<{ text: string | null; availability: string } | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);
  if (!step.artifact) return <p className="text-xs text-muted-foreground">no artifact</p>;
  return (
    <div className="text-xs">
      <p>
        {step.artifact.path}
        <span className="ml-2 text-muted-foreground">
          {step.artifact.availability}
          {step.artifact.bytes !== null && ` · ${step.artifact.bytes} bytes`}
        </span>
      </p>
      <Button
        size="sm"
        variant="outline"
        data-testid={`show-artifact-${step.id}`}
        onClick={() =>
          void fetchArtifact(step.id).then(
            (artifact) => {
              setFailure(null);
              setShown({ text: artifact?.text ?? null, availability: artifact?.availability ?? "none" });
            },
            (error: unknown) => setFailure(error instanceof Error ? error.message : String(error)),
          )
        }
      >
        Show artifact
      </Button>
      {failure !== null && (
        <span data-testid={`artifact-error-${step.id}`} className="ml-2 text-destructive">
          {failure}
        </span>
      )}
      {shown !== null &&
        (shown.text !== null ? (
          <pre data-testid={`artifact-${step.id}`} className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3">
            {shown.text}
          </pre>
        ) : (
          <p data-testid={`artifact-${step.id}`} className="mt-2 text-muted-foreground">
            {NOT_PRESERVED[shown.availability] ?? NOT_PRESERVED.none}
          </p>
        ))}
    </div>
  );
}

function StepRow({ step }: { step: Step }) {
  const navigate = useBbNavigate();
  const verdict = step.verdict as { status?: string; summary?: string; findings?: string[] } | null;
  return (
    <li data-testid={`step-${step.id}`} className="rounded-lg border p-3 text-xs">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium">
          {step.role} <span className="font-normal text-muted-foreground">attempt {step.attempt}</span>
        </span>
        <span className="font-medium">{step.status}</span>
      </div>
      <p className="mt-1 text-muted-foreground">
        {step.settings
          ? `${step.settings.provider} · ${step.settings.model} · ${step.settings.reasoning}${step.settings.serviceTier ? ` · tier ${step.settings.serviceTier}` : ""}`
          : "settings unknown"}
      </p>
      <p className="mt-1 text-muted-foreground">
        {formatTime(step.startedAt)} ·{" "}
        {step.endedAt === null ? "running" : formatDuration(step.endedAt - step.startedAt)}
      </p>
      <p className="mt-1 text-muted-foreground">{step.usage ? formatTokens(step.usage) : "tokens unknown"}</p>
      {step.rework !== null && (
        <p className="mt-1">
          rework ({step.rework.loop}): {step.rework.reason}
        </p>
      )}
      {verdict !== null && (
        <div className="mt-1">
          <p>
            {verdict.status}: {verdict.summary}
          </p>
          {verdict.findings && verdict.findings.length > 0 && (
            <ul className="ml-4 list-disc">
              {verdict.findings.map((finding) => (
                <li key={finding}>{finding}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="mt-2 flex flex-col gap-2">
        <ArtifactBlock step={step} />
        <div>
          <Button
            size="sm"
            variant="outline"
            data-testid={`thread-${step.id}`}
            onClick={() => navigate.toThread(step.threadId)}
          >
            Open thread
          </Button>
        </div>
      </div>
    </li>
  );
}

function AttentionBanner({ run, onRetry }: { run: RunViewDto; onRetry: () => void }) {
  if (!run.attention) return null;
  return (
    <div data-testid="attention-banner" className="flex items-center justify-between gap-3 rounded-md border border-destructive p-3 text-xs">
      <p>
        {run.attention.reason}. {run.attention.action}
      </p>
      <Button size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function RunCard({ runId }: { runId: string }) {
  const navigate = useBbNavigate();
  const { run, failure, refresh } = useRunCard(runId);
  const resume = useResumeRun();
  return (
    <div data-testid="run-card" className="mx-auto flex max-w-4xl flex-col gap-3 p-4">
      <div>
        <Button size="sm" variant="ghost" onClick={() => navigate.toPluginPanel("runs")}>
          Runs
        </Button>
      </div>
      {failure !== null && <p className="text-sm text-destructive">{failure}</p>}
      {run === undefined && failure === null && <p className="text-sm text-muted-foreground">Loading run…</p>}
      {run === null && <p className="text-sm text-muted-foreground">Run not found.</p>}
      {run && (
        <>
          <header>
            <h2 className="text-base font-semibold">
              {run.taskKey}
              {run.taskTitle !== null && <span className="ml-2 font-normal">{run.taskTitle}</span>}
            </h2>
            <p className="text-xs text-muted-foreground">
              {run.chain} · {run.state} · {run.status} · {formatUsageSum(run.usage)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <Button size="sm" variant="outline" onClick={() => navigate.toThread(run.managerThreadId)}>
                Open manager thread
              </Button>
              {run.prUrl !== null && (
                <UrlLink data-testid="pr-link" href={run.prUrl} target="_blank" rel="noopener noreferrer" className="underline">
                  Pull request
                </UrlLink>
              )}
            </div>
          </header>
          <AttentionBanner run={run} onRetry={() => void resume(run.id).then(() => refresh())} />
          {run.history.limited && (
            <p data-testid="history-note" className="rounded-md border p-3 text-xs">
              Earlier attempts are not preserved. {run.history.note}
            </p>
          )}
          {run.reworks.length > 0 && (
            <ul data-testid="reworks" className="text-xs">
              {run.reworks.map((rework) => (
                <li key={rework.loop}>
                  {rework.loop}: {rework.count} of {rework.max ?? "?"}
                </li>
              ))}
            </ul>
          )}
          {run.fixPushes.max !== null && (
            <p data-testid="fix-pushes" className="text-xs">
              Fix pushes: {run.fixPushes.used} of {run.fixPushes.max}
            </p>
          )}
          {run.gate !== null && (
            <div data-testid="gate" className="text-xs">
              <p>
                Gate: {run.gate.state} · {run.gate.head.slice(0, 7)}
                {run.gate.exitCode !== null && ` · exit ${run.gate.exitCode}`}
              </p>
              {run.gate.state === "red" && run.gate.tail !== "" && (
                <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2">{run.gate.tail}</pre>
              )}
            </div>
          )}
          <ol className="flex flex-col gap-2">
            {run.steps.map((step) => (
              <StepRow key={step.id} step={step} />
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
