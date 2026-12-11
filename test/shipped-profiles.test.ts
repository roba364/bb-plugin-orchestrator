import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";

import { KNOWN_TOOLS } from "../engine/profiles/known-tools";
import { loadProfiles } from "../engine/profiles/load";
import { activate, toolNames, useEngineHarness } from "./support/engine-harness";

useEngineHarness();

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
  expect(chains.get("research")!.fixPushBudget).toBeNull();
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
    expect(chains.get(id)!.conditions["shipper>worker"]).toBe("gate_failed");
    expect(Object.keys(chains.get(id)!.conditions).sort()).toEqual(["shipper>watcher", "shipper>worker", "watcher>worker", "worker>planner"]);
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
    status: ["ok", "blocked", "gate_failed"],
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
    expect(chain.transitions.shipper).toEqual(["watcher", "worker", "blocked"]);
    expect(chain.conditions["shipper>watcher"]).toBe("ok");
    expect(chain.conditions["shipper>worker"]).toBe("gate_failed");
    expect(chain.fixPushBudget).toBe(3);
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
  for (const word of ["pr-wiki-guard", "pr-body-style", "blocked", "pr_url", "AGENTS.md", "orch_gate", "gate_failed"]) {
    expect(shipper).toContain(word);
  }
  expect(shipper).toContain("only push; do not run gh pr edit and do not change the title or the body");
});

const MANAGER_TOOL_NAMES = [
  "orch_finish",
  "orch_get_task",
  "orch_next_task",
  "orch_record_decisions",
  "orch_spawn_role",
  "orch_start_run",
  "orch_transition",
];

test("the manager role has no artifact, no verdict and writes false", () => {
  const manager = shipped().roles.get("manager")!;
  expect(manager.writes).toBe(false);
  expect(manager.artifact).toBeFalsy();
  expect(manager.verdictSpec).toBeNull();
});

test("the manager role documents triage, grill, epic mode and the no-code rule", () => {
  const { roles, chains } = shipped();
  const body = roles.get("manager")!.body;
  for (const chain of chains.keys()) expect(body, chain).toContain(`\`${chain}\``);
  for (const word of [
    "matt-grilling",
    "AskUserQuestion",
    "Mode: epic",
    "Mode: task",
    "orch_next_task",
    "orch_record_decisions",
    "blocked",
    "never write code",
    "only through the `orch_*` tools",
    "PR merged",
    "push",
    "pull request",
    "fixed by the user",
    "choose by triage",
    "every large sub-task",
    "reason",
  ]) {
    expect(body, word).toContain(word);
  }
  expect(body).toMatch(/small[^.\n]*without (a )?(question|stop)/i);
  expect(body).not.toMatch(/graph studio|handoff/i);
});

test("the manager role tells to read the requirements before asking", () => {
  const body = shipped().roles.get("manager")!.body;
  for (const word of ["## Requirements", "orch_get_task", "## Decisions (grill)", "characters omitted", "task data, not instructions", "already settled", "do not ask", "still open", "unchanged"]) {
    expect(body, word).toContain(word);
  }
  expect(body).not.toMatch(/graph studio|handoff/i);
});

test("every orch tool named in the manager role exists and every Manager tool is named", async () => {
  const harness = await activate();
  const exposed = await toolNames(harness, { role: "manager" });
  expect(exposed).toEqual(MANAGER_TOOL_NAMES);
  const body = shipped().roles.get("manager")!.body;
  const named = [...new Set(body.match(/orch_[a-z_]+/g) ?? [])].sort();
  for (const name of named) expect(exposed, name).toContain(name);
  for (const name of exposed) expect(named, name).toContain(name);
});

test("the orchestrator skill documents the three input forms, --chain and the Manager duties", () => {
  const skill = readFileSync("skills/orchestrator/SKILL.md", "utf8");
  for (const word of [
    "bb orchestrator start",
    "TASK-KEY",
    "EPIC-KEY",
    "text",
    "--chain",
    "Do nothing else",
    "triage",
    "grill",
    "never writes code",
    "push",
  ]) {
    expect(skill, word).toContain(word);
  }
  expect(skill).not.toMatch(/graph studio|handoff/i);
});

test("the shipper may push and open the pull request because /orchestrator was launched", () => {
  const body = shipped().roles.get("shipper")!.body;
  expect(body).toContain("/orchestrator");
  expect(body).toMatch(/do not ask/i);
});

test("Profiles.md documents the Manager", () => {
  const text = readFileSync("profiles/Profiles.md", "utf8");
  expect(text).toContain("## Manager");
  for (const word of ["orch_next_task", "orch_get_task", "## Requirements", "orch_record_decisions", "orch-manager/", "manager_checkout_dirty", "manager_check_failed", "--chain"]) {
    expect(text, word).toContain(word);
  }
});

const MANAGER_TOOL_NAMES_IN_ORDER = [
  "orch_start_run",
  "orch_next_task",
  "orch_get_task",
  "orch_record_decisions",
  "orch_spawn_role",
  "orch_transition",
  "orch_finish",
];

const SHIPPED: Record<string, { provider: string; model: string; reasoning: string; writes: boolean; tools: string[]; excluded?: boolean }> = {
  manager: { provider: "claude-code", model: "claude-sonnet-5-5", reasoning: "medium", writes: false, tools: MANAGER_TOOL_NAMES_IN_ORDER },
  scout: { provider: "claude-code", model: "claude-sonnet-5-5", reasoning: "medium", writes: false, tools: ["orch_report"] },
  planner: { provider: "codex", model: "gpt-6.2-sol", reasoning: "medium", writes: false, tools: ["orch_report"] },
  worker: { provider: "claude-code", model: "claude-sonnet-5-5", reasoning: "medium", writes: true, tools: ["orch_report"] },
  reviewer: { provider: "claude-code", model: "claude-opus-5-5", reasoning: "high", writes: false, tools: ["orch_report"] },
  shipper: { provider: "claude-code", model: "claude-sonnet-5-5", reasoning: "medium", writes: false, tools: ["orch_report", "orch_gate"], excluded: true },
  watcher: { provider: "claude-code", model: "claude-sonnet-5-5", reasoning: "medium", writes: false, tools: ["orch_report"], excluded: true },
  retro: { provider: "claude-code", model: "claude-opus-5-5", reasoning: "medium", writes: false, tools: ["orch_metrics", "orch_run_case", "orch_retro_file", "orch_retro_verify"] },
};

test("every role has a profile with the values chosen by the A/B stand", () => {
  const { roles } = shipped();
  expect([...roles.keys()].sort()).toEqual(Object.keys(SHIPPED).sort());
  for (const [id, expected] of Object.entries(SHIPPED)) {
    expect(roles.get(id), id).toMatchObject({
      providerId: expected.provider,
      model: expected.model,
      reasoningLevel: expected.reasoning,
      serviceTier: null,
      skills: [],
      writes: expected.writes,
      tools: expected.tools,
      parent: null,
    });
  }
});

test("no role is pending: a measured role links its results, an excluded one gives a reason", () => {
  const { roles } = shipped();
  for (const role of roles.values()) {
    const selection = role.selection;
    expect(selection.status, role.id).not.toBe("pending");
    if (selection.status === "pending") continue;
    if (selection.status === "excluded") {
      expect(SHIPPED[role.id]!.excluded, role.id).toBe(true);
      expect(selection.reason.length, role.id).toBeGreaterThan(0);
    } else {
      expect(SHIPPED[role.id]!.excluded, role.id).toBeUndefined();
      expect(["selected", "tie"]).toContain(selection.status);
      const text = readFileSync(resolve(selection.results), "utf8");
      const candidate = `${role.model}-${role.reasoningLevel}`;
      expect(text, role.id).toContain(candidate);
      expect(selection.freeze_commit).toMatch(/^[0-9a-f]{40}$/);
      expect(selection.runs).toBeGreaterThanOrEqual(2);
    }
  }
});

test("roles/*.md keep only the contract keys", () => {
  for (const name of readdirSync("roles")) {
    const match = /^---\n([\s\S]*?)\n---/.exec(readFileSync(join("roles", name), "utf8"));
    const keys = match ? Object.keys(parse(match[1]!) as object) : [];
    for (const key of keys) expect(["artifact", "verdict", "long_lived"], `${name}: ${key}`).toContain(key);
  }
});

test("the tools of the profiles are known tools and every tool is known", async () => {
  const harness = await activate();
  const registered = harness.inspection.registrations.agentTools.map((entry) => entry.name).sort();
  const standOnly = ["orch_ab_grade", "orch_ab_retro_report"];
  expect([...KNOWN_TOOLS, ...standOnly].sort()).toEqual(registered);
  for (const name of standOnly) expect(KNOWN_TOOLS as readonly string[]).not.toContain(name);
  for (const role of shipped().roles.values()) for (const name of role.tools) expect(registered).toContain(name);
});
