import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "yaml";
import { expect, test } from "vitest";

import { candidatesFile, pricesFile, resultRecord } from "../engine/ab/types";
import { record } from "./support/ab-records";

test("a result record requires every field of AC6", () => {
  const full = record({ candidate: "claude-sonnet-5-5-medium" });
  expect(resultRecord.safeParse(full).success).toBe(true);
  for (const key of Object.keys(full)) {
    const { [key as keyof typeof full]: _removed, ...rest } = full;
    expect(resultRecord.safeParse(rest).success, `${key} must be required`).toBe(false);
  }
  expect(resultRecord.safeParse({ ...full, extra: 1 }).success).toBe(false);
});

test("a control result must carry the freeze commit", () => {
  const control = record({ candidate: "c", freeze_commit: null });
  expect(resultRecord.safeParse(control).success).toBe(false);
  const calibration = record({ candidate: "c", case: "k1", case_kind: "calibration", freeze_commit: null });
  expect(resultRecord.safeParse(calibration).success).toBe(true);
});

test("unknown cost is null, not zero", () => {
  const unknown = record({ candidate: "c", cost: { usd: null, source: "unknown" } });
  expect(resultRecord.safeParse(unknown).success).toBe(true);
  expect(resultRecord.safeParse(record({ candidate: "c", cost: { usd: 0, source: "unknown" } })).success).toBe(false);
});

test("candidates.yaml holds exactly the 19 candidates of the grill", () => {
  const parsed = candidatesFile.parse(parse(readFileSync(resolve("eval/candidates.yaml"), "utf8")));
  expect(parsed.candidates).toHaveLength(19);
  const byRole: Record<string, number> = {};
  for (const candidate of parsed.candidates) byRole[candidate.role] = (byRole[candidate.role] ?? 0) + 1;
  expect(byRole).toEqual({ manager: 3, scout: 3, planner: 2, worker: 3, reviewer: 2, shipper: 2, watcher: 2, retro: 2 });
  expect(parsed.runs_per_candidate).toBe(2);
  expect(parsed.candidates.length * parsed.runs_per_candidate).toBe(38);
  for (const role of Object.keys(byRole)) {
    expect(parsed.candidates.filter((entry) => entry.role === role && entry.base)).toHaveLength(1);
  }
  expect(new Set(parsed.candidates.map((entry) => `${entry.role}/${entry.id}`)).size).toBe(19);
  const luna = parsed.candidates.filter((entry) => entry.model === "gpt-6-luna" && entry.reasoning === "high");
  expect(luna.map((entry) => entry.service_tier)).toEqual(["fast", "fast"]);
});

test("prices.yaml holds the tariffs of ORCH-22 with their source", () => {
  const prices = pricesFile.parse(parse(readFileSync(resolve("eval/prices.yaml"), "utf8")));
  expect(prices.source).toContain("2026-12-10");
  expect(prices.prices["claude-opus-5-5"]).toMatchObject({ input: 4, output: 20 });
  expect(prices.prices["claude-sonnet-5-5"]).toMatchObject({ input: 2, output: 10 });
  expect(prices.prices["claude-haiku-5-5"]).toMatchObject({ input: 0.1, output: 0.5 });
  expect(prices.prices["gpt-6.2-sol"]).toMatchObject({ input: 2, output: 10 });
  expect(prices.prices["gpt-6-luna"]).toMatchObject({ input: 0.1, output: 0.5 });
  expect(prices.prices["gpt-6-luna@fast"]).toBeUndefined();
  expect(Object.fromEntries(Object.entries(prices.prices).map(([model, price]) => [model, price.cached]))).toEqual({
    "claude-opus-5-5": 0.2,
    "claude-sonnet-5-5": 0.2,
    "claude-haiku-5-5": 0.01,
    "gpt-6.2-sol": 0.2,
    "gpt-6-luna": 0.01,
  });
});
