/**
 * Which board cards get their workers, comments and pull requests looked up.
 *
 * Each lookup is a call into Tasks, so the board caps how many it makes. The
 * cap must go to the lanes where live work shows — In progress first — and
 * never be spent on the Queue, which can hold well over a thousand cards and
 * sorts first on the board. Spending it in board order left every card in
 * flight reading as idle.
 */

type EnrichableLane = "queue" | "in_progress" | "in_review" | "needs_you";

const ENRICH_ORDER: Record<EnrichableLane, number> = {
  in_progress: 0,
  needs_you: 1,
  in_review: 2,
  queue: 3,
};

export function pickCardsToEnrich<T extends { taskId: string | null; lane: string }>(
  cards: readonly T[],
  max: number,
): T[] {
  const rank = (lane: string): number | undefined =>
    lane in ENRICH_ORDER ? ENRICH_ORDER[lane as EnrichableLane] : undefined;
  return cards
    .filter((card) => card.taskId !== null && rank(card.lane) !== undefined)
    .map((card, index) => ({ card, index, rank: rank(card.lane) ?? 0 }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .slice(0, max)
    .map((entry) => entry.card);
}
