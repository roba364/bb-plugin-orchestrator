export type Setup = {
  model: { provider: string; model: string; reasoning: string; service_tier: string | null };
  route: { brief: string; chain: string; tools: string[]; skills: string[] };
};

export type VariableResult = { ok: true; variable: "model" | "route" } | { ok: false; error: string };

function sameSet(left: string[], right: string[]): boolean {
  return JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
}

export function variableOf(base: Setup, candidate: Setup): VariableResult {
  const modelDiffers =
    base.model.provider !== candidate.model.provider ||
    base.model.model !== candidate.model.model ||
    base.model.reasoning !== candidate.model.reasoning ||
    base.model.service_tier !== candidate.model.service_tier;
  const routeDiffers =
    base.route.brief !== candidate.route.brief ||
    base.route.chain !== candidate.route.chain ||
    !sameSet(base.route.tools, candidate.route.tools) ||
    !sameSet(base.route.skills, candidate.route.skills);
  if (modelDiffers && routeDiffers) {
    return { ok: false, error: "the candidate changes the model and the route at once; compare one variable at a time" };
  }
  return { ok: true, variable: routeDiffers ? "route" : "model" };
}
