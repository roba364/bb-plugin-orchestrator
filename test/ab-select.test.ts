import { expect, test } from "vitest";

import { selectCandidate } from "../engine/ab/select";
import { record, runs } from "./support/ab-records";

const pick = (...groups: ReturnType<typeof runs>[]) => selectCandidate("worker", groups.flat());

test("acceptance beats speed", () => {
  const result = pick(runs("fast", { accepted: [true, false], wall: [1, 1] }), runs("slow", { accepted: [true, true], wall: [9000, 9000] }));
  expect(result).toMatchObject({ status: "selected", chosen: "slow", winner: true });
});

test("an intervention disqualifies a candidate", () => {
  const result = pick(runs("manual", { intervention: [false, true], wall: [1, 1] }), runs("clean", { wall: [9000, 9000] }));
  expect(result).toMatchObject({ chosen: "clean" });
  expect(result.rows.find((row) => row.candidate === "manual")?.state).toBe("rejected");
});

test("fewer reworks beat time", () => {
  const result = pick(runs("quick", { rework: [2, 2], wall: [100, 100] }), runs("careful", { rework: [0, 1], wall: [9000, 9000] }));
  expect(result).toMatchObject({ status: "selected", chosen: "careful", winner: true });
});

test("time beats cost when time differs by 20% or more", () => {
  const result = pick(runs("fast", { wall: [1000, 1000], cost: [9, 9] }), runs("cheap", { wall: [1300, 1300], cost: [1, 1] }));
  expect(result).toMatchObject({ status: "selected", chosen: "fast", winner: true });
});

test("one small win is not a winner", () => {
  const result = pick(runs("a", { wall: [1000, 1000], cost: [10, 10] }), runs("b", { wall: [1100, 1100], cost: [9, 9] }));
  expect(result).toMatchObject({ status: "tie", chosen: "b", winner: false });
});

test("a clear cost win inside the time band is a winner", () => {
  const result = pick(runs("a", { wall: [1000, 1000], cost: [10, 10] }), runs("b", { wall: [1100, 1100], cost: [2, 2] }));
  expect(result).toMatchObject({ status: "selected", chosen: "b", winner: true });
});

test("unknown cost is not compared and asks for a price", () => {
  const result = pick(runs("a", { wall: [1000, 1000], cost: [null, null] }), runs("b", { wall: [1050, 1050], cost: [3, 3] }));
  expect(result).toMatchObject({ status: "needs_cost", chosen: null, winner: false });
});

test("unknown cost does not matter when time decides", () => {
  const result = pick(runs("a", { wall: [1000, 1000], cost: [null, null] }), runs("b", { wall: [3000, 3000], cost: [3, 3] }));
  expect(result).toMatchObject({ status: "selected", chosen: "a", winner: true });
});

test("a candidate accepted in one run of two is unstable and not selected", () => {
  const result = pick(runs("flaky", { accepted: [true, false] }), runs("bad", { accepted: [false, false] }));
  expect(result).toMatchObject({ status: "unstable", chosen: null, winner: false });
  expect(result.rows.find((row) => row.candidate === "flaky")?.state).toBe("unstable");
});

test("an eligible candidate is selected next to an unstable one", () => {
  const result = pick(runs("flaky", { accepted: [true, false] }), runs("steady", {}));
  expect(result).toMatchObject({ status: "selected", chosen: "steady" });
});

test("nobody accepted gives none", () => {
  expect(pick(runs("a", { accepted: [false, false] }))).toMatchObject({ status: "none", chosen: null });
});

test("a candidate with fewer than two runs is incomplete", () => {
  const result = pick(runs("one", { accepted: [true] }), runs("two", {}));
  expect(result.rows.find((row) => row.candidate === "one")).toMatchObject({ n: 1, state: "incomplete" });
  expect(result.chosen).toBe("two");
});

test("every row shows the number of runs", () => {
  const result = pick(runs("a", {}), runs("b", { accepted: [true, true, true] }));
  expect(result.rows.map((row) => [row.candidate, row.n])).toEqual([["a", 2], ["b", 3]]);
});

test("peeked and writes violations disqualify", () => {
  const dirty = [record({ candidate: "p", repeat: 1, peeked: true }), record({ candidate: "p", repeat: 2 })];
  expect(pick(dirty, runs("ok", {}))).toMatchObject({ chosen: "ok" });
});

test("selection is a function of the records only", () => {
  const input = [...runs("a", { wall: [1000, 1000] }), ...runs("b", { wall: [5000, 5000] })];
  expect(selectCandidate("worker", input)).toEqual(selectCandidate("worker", [...input].reverse()));
});
