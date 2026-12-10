import { expect, test } from "vitest";

import { variableOf, type Setup } from "../engine/ab/variable";

const base: Setup = {
  model: { provider: "claude-code", model: "claude-sonnet-5-5", reasoning: "medium", service_tier: null },
  route: { brief: "brief", chain: "ab-worker", tools: ["orch_report"], skills: [] },
};

test("a candidate that changes the model is a model comparison", () => {
  const candidate: Setup = { ...base, model: { ...base.model, model: "gpt-6.2-sol", provider: "codex" } };
  expect(variableOf(base, candidate)).toEqual({ ok: true, variable: "model" });
});

test("reasoning and tier belong to the model set", () => {
  expect(variableOf(base, { ...base, model: { ...base.model, reasoning: "high" } })).toEqual({ ok: true, variable: "model" });
  expect(variableOf(base, { ...base, model: { ...base.model, service_tier: "fast" } })).toEqual({ ok: true, variable: "model" });
});

test("a candidate that changes the route is a route comparison", () => {
  expect(variableOf(base, { ...base, route: { ...base.route, tools: ["orch_report", "orch_gate"] } })).toEqual({ ok: true, variable: "route" });
  expect(variableOf(base, { ...base, route: { ...base.route, brief: "other" } })).toEqual({ ok: true, variable: "route" });
});

test("a candidate that changes the model and the route at once is refused", () => {
  const both: Setup = { model: { ...base.model, model: "gpt-6.2-sol" }, route: { ...base.route, skills: ["x"] } };
  const result = variableOf(base, both);
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error).toContain("model and the route");
});

test("the base itself is the model baseline", () => {
  expect(variableOf(base, base)).toEqual({ ok: true, variable: "model" });
});

test("tool and skill order does not count as a change", () => {
  expect(variableOf(base, { ...base, route: { ...base.route, tools: [...base.route.tools].reverse() } })).toEqual({ ok: true, variable: "model" });
});
