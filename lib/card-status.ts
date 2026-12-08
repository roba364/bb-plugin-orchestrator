/**
 * What a board card is doing right now, strongest signal first.
 *
 * Live threads are not the only sign of work: Graph Studio nodes comment on the
 * task without being linked to it as task threads, so an In progress card whose
 * agents commented minutes ago has no live worker to point at. Recent activity
 * on an In progress card counts as working; older activity means in progress
 * but quiet until the stall check takes over.
 */

export type CardStatus =
  | "question"
  | "stalled"
  | "failed"
  | "working"
  | "progress"
  | "review"
  | "queued"
  | "done";

/** Activity newer than this on an In progress card reads as live work. */
export const WORKING_WINDOW_MS = 30 * 60 * 1_000;

export interface CardStatusInput {
  kind: string;
  lane: string;
  question: unknown;
  stalled: boolean;
  workers: readonly { liveStatus: string | null }[];
  pullRequests?: readonly unknown[];
  lastActivityAt: number | null;
}

export function cardStatus(card: CardStatusInput, now: number): CardStatus {
  if (card.question !== null || card.kind === "question") return "question";
  if (card.stalled) return "stalled";
  if (card.workers.some((worker) => worker.liveStatus === "failed")) return "failed";
  if (
    card.workers.some(
      (worker) => worker.liveStatus === "working" || worker.liveStatus === "starting",
    )
  ) {
    return "working";
  }
  switch (card.lane) {
    case "in_progress":
      return card.lastActivityAt !== null && now - card.lastActivityAt <= WORKING_WINDOW_MS
        ? "working"
        : "progress";
    case "in_review":
      return "review";
    case "done":
      return "done";
    default:
      return "queued";
  }
}
