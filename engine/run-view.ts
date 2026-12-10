import type { StepRow } from "./store/runs";

export type ArtifactAvailability = "stored" | "path_only" | "overwritten";

export type ArtifactView = {
  path: string;
  sha256: string | null;
  bytes: number | null;
  availability: ArtifactAvailability;
};

export function artifactView(step: StepRow, steps: StepRow[]): ArtifactView | null {
  if (!step.artifact_path) return null;
  if (step.artifact_text !== null) {
    return {
      path: step.artifact_path,
      sha256: step.artifact_sha256,
      bytes: Buffer.byteLength(step.artifact_text),
      availability: "stored",
    };
  }
  const index = steps.findIndex((entry) => entry.id === step.id);
  const replaced = steps.slice(index + 1).some((later) => later.artifact_path === step.artifact_path);
  return { path: step.artifact_path, sha256: null, bytes: null, availability: replaced ? "overwritten" : "path_only" };
}

export type HistoryView = { limited: boolean; note: string | null };

export function historyOf(steps: StepRow[]): HistoryView {
  const lost = steps.filter((step) => artifactView(step, steps)?.availability === "overwritten");
  if (lost.length === 0) return { limited: false, note: null };
  const roles = [...new Set(lost.map((step) => step.role))].join(", ");
  return {
    limited: true,
    note: `Earlier attempts of ${roles} were reported before artifact snapshots were kept; their files were overwritten by a later attempt, so only the last report can be shown.`,
  };
}
