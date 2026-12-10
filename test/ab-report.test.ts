import { expect, test } from "vitest";

import { renderTable } from "../engine/ab/report";
import { selectCandidate } from "../engine/ab/select";
import { runs } from "./support/ab-records";

test("the table shows n and unknown instead of zero", () => {
  const selection = selectCandidate("worker", [...runs("a", { cost: [null, null] }), ...runs("b", { accepted: [true, true, true], cost: [2, 2, 2] })]);
  const table = renderTable([selection]);
  expect(table).toContain("## worker");
  expect(table).toMatch(/\| a \| 2 \|/);
  expect(table).toMatch(/\| b \| 3 \|/);
  expect(table).toContain("unknown");
  expect(table).toMatch(/\| a \| 2 \| 2 \| 0 \| 0\.00 \| 1\.0 \| unknown \|/);
});

test("the table states the status and the winner flag", () => {
  const tie = selectCandidate("worker", [...runs("a", { wall: [1000, 1000], cost: [10, 10] }), ...runs("b", { wall: [1100, 1100], cost: [9, 9] })]);
  const table = renderTable([tie]);
  expect(table).toContain("tie");
  expect(table).toContain("winner: no");
});
