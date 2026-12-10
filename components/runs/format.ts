import type { UsageSumDto } from "../../engine/rpc";

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "medium" });
}

const count = (value: number) => value.toLocaleString("en-US");

export function formatTokens(usage: { inputTokens: number; outputTokens: number; cachedInputTokens: number }): string {
  return `${count(usage.inputTokens)} in · ${count(usage.cachedInputTokens)} cached · ${count(usage.outputTokens)} out`;
}

export function formatUsageSum(usage: UsageSumDto): string {
  if (usage.inputTokens === null || usage.outputTokens === null || usage.cachedInputTokens === null) {
    return "tokens unknown";
  }
  const known = formatTokens({
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cachedInputTokens: usage.cachedInputTokens,
  });
  if (usage.unknownSteps === 0) return known;
  return `${known} (${usage.knownSteps} of ${usage.knownSteps + usage.unknownSteps} steps)`;
}
