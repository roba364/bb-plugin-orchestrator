import { resolve } from "node:path";
import { expect, test } from "vitest";

import { loadProfiles } from "../engine/profiles/load";

function shipped() {
  const loaded = loadProfiles(resolve("."));
  if (!loaded.ok) throw new Error(loaded.errors.join("\n"));
  return loaded;
}

const CHAINS = ["oneshot", "implement", "bugfix"];

test("every chain except research has a planner before the worker", () => {
  const { chains } = shipped();
  for (const [id, chain] of chains) {
    if (id === "research") continue;
    expect(chain.states).toContain("planner");
    expect(chain.states.indexOf("planner")).toBeLessThan(chain.states.indexOf("worker"));
  }
  expect([...chains.keys()].sort()).toEqual(["bugfix", "implement", "oneshot", "research"]);
});

test("implement and bugfix forbid worker to shipper, oneshot allows it", () => {
  const { chains } = shipped();
  expect(chains.get("implement")!.transitions.worker).not.toContain("shipper");
  expect(chains.get("bugfix")!.transitions.worker).not.toContain("shipper");
  expect(chains.get("oneshot")!.transitions.worker).toContain("shipper");
});

test("rework edges and max_rework match the spec", () => {
  const { chains } = shipped();
  for (const chain of chains.values()) expect(chain.maxRework).toBe(3);
  for (const id of ["implement", "bugfix"]) {
    const chain = chains.get(id)!;
    expect(chain.transitions.reviewer).toContain("worker");
    expect(chain.transitions.worker).toContain("planner");
    expect(chain.transitions.watcher).toContain("worker");
  }
  const oneshot = chains.get("oneshot")!;
  expect(oneshot.transitions.worker).toContain("planner");
  expect(oneshot.transitions.watcher).toContain("worker");
});

test("every chain role has a verdict, an artifact and a body, and done is reachable from the initial state", () => {
  const { chains, roles } = shipped();
  for (const chain of chains.values()) {
    for (const state of chain.states.filter((entry) => !chain.terminals.includes(entry))) {
      const role = roles.get(state)!;
      expect(role.verdictSpec, state).not.toBeNull();
      expect(role.artifact, state).toBeTruthy();
      expect(role.body.length, state).toBeGreaterThan(0);
    }
    const seen = new Set([chain.initial]);
    const queue = [chain.initial];
    while (queue.length > 0) {
      for (const next of chain.transitions[queue.shift()!] ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    expect(seen.has("done")).toBe(true);
  }
});

test("worker to planner is conditional on plan_invalid in oneshot, implement and bugfix", () => {
  const { chains } = shipped();
  for (const id of CHAINS) {
    expect(chains.get(id)!.conditions["worker>planner"]).toBe("plan_invalid");
    expect(chains.get(id)!.conditions["shipper>watcher"]).toBe("ok");
    expect(chains.get(id)!.conditions["watcher>worker"]).toBe("fix");
    expect(Object.keys(chains.get(id)!.conditions).sort()).toEqual(["shipper>watcher", "watcher>worker", "worker>planner"]);
  }
});

test("only the worker writes", () => {
  const { roles } = shipped();
  const writers = [...roles.values()].filter((role) => role.writes).map((role) => role.id);
  expect(writers).toEqual(["worker"]);
});

test("shipper and watcher load with their verdict schemas", () => {
  const { roles, chains } = shipped();
  const shipper = roles.get("shipper")!;
  const watcher = roles.get("watcher")!;
  expect(shipper).toMatchObject({ writes: false, longLived: false, artifact: "ship.md" });
  expect(shipper.verdictSpec).toEqual({
    status: ["ok", "blocked"],
    fields: { summary: { type: "string", required: true }, pr_url: { type: "string", required: false } },
  });
  expect(watcher).toMatchObject({ writes: false, longLived: true, artifact: "watch.md" });
  expect(watcher.verdictSpec).toEqual({
    status: ["fix", "stuck"],
    fields: { summary: { type: "string", required: true }, findings: { type: "string[]", required: false } },
  });
  expect([...roles.values()].filter((role) => role.longLived).map((role) => role.id)).toEqual(["watcher"]);
  for (const id of CHAINS) {
    const chain = chains.get(id)!;
    expect(chain.transitions.shipper).toEqual(["watcher", "blocked"]);
    expect(chain.conditions["shipper>watcher"]).toBe("ok");
    expect(chain.transitions.watcher).toEqual(["done", "worker", "blocked"]);
    expect(chain.conditions["watcher>worker"]).toBe("fix");
  }
});

test("the role texts carry the mandatory rules", () => {
  const { roles } = shipped();
  const watcher = roles.get("watcher")!.body;
  for (const word of ["fix", "answer", "decline", "/marks-review", "git push", "gh pr merge", "resolveReviewThread", "stuck"]) {
    expect(watcher).toContain(word);
  }
  const shipper = roles.get("shipper")!.body;
  for (const word of ["pr-wiki-guard", "pr-body-style", "blocked", "pr_url", "AGENTS.md"]) {
    expect(shipper).toContain(word);
  }
});
