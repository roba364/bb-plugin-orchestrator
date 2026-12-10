import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

import { candidatesFile, casesFile, pricesFile, type Candidate, type CaseDef } from "./types";
import type { Prices } from "./cost";

export type StandConfig = {
  runsPerCandidate: number;
  candidates: Candidate[];
  baseTree: string;
  cases: CaseDef[];
  prices: Prices;
  priceSource: string;
};

function readYaml(root: string, path: string): unknown {
  const file = join(root, path);
  if (!existsSync(file)) throw new Error(`${path} not found`);
  return parse(readFileSync(file, "utf8"));
}

export function loadStandConfig(root: string): { ok: true; config: StandConfig } | { ok: false; error: string } {
  try {
    const candidates = candidatesFile.parse(readYaml(root, "eval/candidates.yaml"));
    const cases = casesFile.parse(readYaml(root, "eval/ort/cases.yaml"));
    const prices = pricesFile.parse(readYaml(root, "eval/prices.yaml"));
    return {
      ok: true,
      config: {
        runsPerCandidate: candidates.runs_per_candidate,
        candidates: candidates.candidates,
        baseTree: cases.base_tree,
        cases: cases.cases,
        prices: prices.prices,
        priceSource: prices.source,
      },
    };
  } catch (error) {
    return { ok: false, error: `stand files are invalid: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export function resultPath(role: string, candidate: string, caseId: string, repeat: number): string {
  return `eval/results/${role}/${candidate}/${caseId}-r${repeat}.json`;
}

export const BASE_BRANCH = "ab/base";

export function baseProvider(): { id: string; inputs: { branch: { kind: "named"; name: string }; folders: string[] } } {
  return { id: "git-worktree", inputs: { branch: { kind: "named", name: BASE_BRANCH }, folders: [] } };
}
