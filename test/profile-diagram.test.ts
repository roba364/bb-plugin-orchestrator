import { resolve } from "node:path";
import { expect, test } from "vitest";

import { chainDiagram } from "../engine/profiles/diagram";
import { loadProfiles, type ChainDef } from "../engine/profiles/load";
import { isBackEdge } from "../engine/transitions";

function shipped(): Map<string, ChainDef> {
  const loaded = loadProfiles(resolve("."));
  if (!loaded.ok) throw new Error(loaded.errors.join("\n"));
  return loaded.chains;
}

function edges(text: string): string[] {
  return text.split("\n").filter((line) => /-\.->|-->/.test(line));
}

function nodeNames(chain: ChainDef): Map<string, string> {
  return new Map(chain.states.map((state, index) => [state, `s${index}`]));
}

const synthetic: ChainDef = {
  id: "synthetic",
  initial: "a",
  states: ["a", "b", "c", "done", "blocked"],
  terminals: ["done", "blocked"],
  transitions: { a: ["b", "blocked"], b: ["c"], c: ["done", "a"] },
  conditions: {},
  maxRework: 3,
  fixPushBudget: null,
};

test("rework edges are dashed, forward edges are solid", () => {
  const lines = edges(chainDiagram(synthetic));
  expect(lines.filter((line) => line.includes("-.->"))).toHaveLength(1);
  expect(lines.filter((line) => line.includes("-.->"))[0]).toMatch(/^\s*s2 -\.->\|"rework"\| s0$/);
  expect(lines.filter((line) => line.includes("-->"))).toHaveLength(lines.length - 1);
});

test("shipped chains dash exactly their back edges", () => {
  for (const chain of shipped().values()) {
    const names = nodeNames(chain);
    const dashed = new Set(
      edges(chainDiagram(chain))
        .filter((line) => line.includes("-.->"))
        .map((line) => {
          const match = line.match(/^\s*(s\d+) -\.->(?:\|"[^"]*"\|)? (s\d+)\s*$/);
          return match ? `${match[1]}>${match[2]}` : line;
        }),
    );
    const expected = new Set<string>();
    for (const [from, targets] of Object.entries(chain.transitions)) {
      for (const to of targets) {
        if (isBackEdge(chain, from, to)) expected.add(`${names.get(from)}>${names.get(to)}`);
      }
    }
    expect(dashed, chain.id).toEqual(expected);
  }
  const implement = shipped().get("implement")!;
  const text = chainDiagram(implement);
  const n = nodeNames(implement);
  expect(text).toContain(`${n.get("reviewer")} -.->|"rework"| ${n.get("worker")}`);
  expect(text).toContain(`${n.get("worker")} -.->|"rework: plan_invalid"| ${n.get("planner")}`);
  expect(text).toContain(`${n.get("watcher")} -.->|"rework: fix"| ${n.get("worker")}`);
  expect(chainDiagram(shipped().get("research")!)).not.toContain("-.->");
  const oneshot = shipped().get("oneshot")!;
  const o = nodeNames(oneshot);
  expect(chainDiagram(oneshot)).toContain(`${o.get("worker")} -.->|"rework: plan_invalid"| ${o.get("planner")}`);
  expect(chainDiagram(oneshot)).toContain(`${o.get("watcher")} -.->|"rework: fix"| ${o.get("worker")}`);
});

test("a when condition becomes the edge label", () => {
  const implement = shipped().get("implement")!;
  const n = nodeNames(implement);
  expect(chainDiagram(implement)).toContain(`${n.get("shipper")} -->|"ok"| ${n.get("watcher")}`);
});

test("edges into terminals are never dashed", () => {
  const chain: ChainDef = { ...synthetic, transitions: { a: ["b"], b: ["blocked"], c: ["done"] } };
  const lines = edges(chainDiagram(chain));
  expect(lines.some((line) => line.includes("-.->"))).toBe(false);
  expect(lines).toContain("  s1 --> s4");
});

test("node ids are safe and labels are escaped", () => {
  const chain: ChainDef = {
    id: "odd",
    initial: "end",
    states: ["end", 'say "hi"', "done"],
    terminals: ["done"],
    transitions: { end: ['say "hi"'], 'say "hi"': ["done"] },
    conditions: {},
    maxRework: 1,
    fixPushBudget: null,
  };
  const text = chainDiagram(chain);
  expect(text.startsWith("flowchart LR")).toBe(true);
  expect(text).toContain('s0["end"]');
  expect(text).toContain('s1["say #quot;hi#quot;"]');
  expect(text).toContain('s2(["done"])');
  expect(text).not.toMatch(/\n\s*end\b/);
  expect(text).toContain("s0 --> s1");
});
