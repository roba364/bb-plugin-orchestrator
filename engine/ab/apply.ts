import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";

import type { Selection } from "./select";
import type { Candidate, ResultRecord } from "./types";

export type ApplyPlan = { role: string; path: string; text: string };

export function planApply(
  root: string,
  selection: Selection,
  records: ResultRecord[],
  candidates: Candidate[],
): { ok: true; plan: ApplyPlan } | { ok: false; error: string } {
  const { role } = selection;
  if (selection.status !== "selected" && selection.status !== "tie") {
    return { ok: false, error: `${role}: the selection is ${selection.status} (${selection.reason}); nothing is applied` };
  }
  const chosen = candidates.find((entry) => entry.role === role && entry.id === selection.chosen);
  if (!chosen) return { ok: false, error: `${role}: the chosen candidate ${selection.chosen} is not in candidates.yaml` };
  const own = records.filter((entry) => entry.role === role && entry.candidate === chosen.id);
  if (own.length === 0 || own.some((entry) => entry.freeze_commit === null)) {
    return { ok: false, error: `${role}: results of ${chosen.id} without a freeze commit cannot be applied` };
  }
  const freezes = new Set(own.map((entry) => entry.freeze_commit));
  if (freezes.size !== 1) return { ok: false, error: `${role}: results of ${chosen.id} come from different freeze commits` };
  const file = join(root, "profiles", `${role}.yaml`);
  if (!existsSync(file)) return { ok: false, error: `${role}: profiles/${role}.yaml not found` };
  const data = parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  data.provider = chosen.provider;
  data.model = chosen.model;
  data.reasoning = chosen.reasoning;
  if (chosen.service_tier) data.service_tier = chosen.service_tier;
  else delete data.service_tier;
  data.selection = {
    status: selection.status,
    results: `eval/results/${role}.md`,
    freeze_commit: [...freezes][0],
    runs: own.length,
  };
  return { ok: true, plan: { role, path: file, text: stringify(data) } };
}

export function writePlans(plans: ApplyPlan[]): void {
  for (const plan of plans) writeFileSync(plan.path, plan.text);
}
