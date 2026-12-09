import type { ChainDef } from "./profiles/schema";

export type Decision =
  | { ok: true; rework: boolean; loop: string | null }
  | { ok: false; reason: "not_allowed" | "condition_not_met"; allowed: string[]; required?: string };

export function loopKey(from: string, to: string): string {
  return `${from}>${to}`;
}

export function isBackEdge(chain: ChainDef, from: string, to: string): boolean {
  if (chain.terminals.includes(from) || chain.terminals.includes(to)) return false;
  const fromIndex = chain.states.indexOf(from);
  const toIndex = chain.states.indexOf(to);
  return fromIndex >= 0 && toIndex >= 0 && toIndex < fromIndex;
}

export function decide(chain: ChainDef, from: string, to: string, lastStatus: string | null): Decision {
  const allowed = chain.transitions[from] ?? [];
  if (!allowed.includes(to)) return { ok: false, reason: "not_allowed", allowed };
  const required = chain.conditions[loopKey(from, to)];
  if (required !== undefined && lastStatus !== required) {
    return { ok: false, reason: "condition_not_met", allowed, required };
  }
  const rework = isBackEdge(chain, from, to);
  return { ok: true, rework, loop: rework ? loopKey(from, to) : null };
}

export function describeAllowed(chain: ChainDef, from: string): string {
  return (chain.transitions[from] ?? [])
    .map((to) => {
      const required = chain.conditions[loopKey(from, to)];
      return required === undefined ? to : `${to} (only after ${from} reports ${required})`;
    })
    .join(", ");
}

export function nextAfterReport(chain: ChainDef, from: string, status: string): string {
  return (chain.transitions[from] ?? [])
    .filter((to) => {
      const required = chain.conditions[loopKey(from, to)];
      return required === undefined || required === status;
    })
    .map((to) => (isBackEdge(chain, from, to) ? `${to} (rework)` : to))
    .join(", ");
}
