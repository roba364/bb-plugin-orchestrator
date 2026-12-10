import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test } from "vitest";

import {
  activate,
  comments,
  driveTo,
  driveToWorker,
  envDir,
  getRun,
  git,
  planWith,
  reportRole,
  roleCtx,
  settle,
  spawnRole,
  startRun,
  tool,
  transition,
  writeArtifact,
  useEngineHarness,
  type Harness,
} from "./support/engine-harness";

useEngineHarness();

function put(file: string, content = "x\n") {
  mkdirSync(dirname(join(envDir, file)), { recursive: true });
  writeFileSync(join(envDir, file), content);
}

async function workerAt(harness: Harness) {
  const { runId } = await startRun(harness, "implement");
  await driveToWorker(harness, runId);
  return { runId, thread: await spawnRole(harness, runId, "worker") };
}

const OK = { status: "ok", summary: "worker done" };

async function kinds(harness: Harness, runId: string) {
  return ((await getRun(harness, runId)).events as { kind: string }[]).map((event) => event.kind);
}

test("changes inside the scope pass", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("src/a.ts");
  git("add", "-A");
  git("commit", "-q", "-m", "a");
  put("src/util.ts", "export const b = 3;\n");
  put("src/new.ts");
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(false);
  const run = await getRun(harness, runId);
  expect(run.steps.at(-1).status).toBe("reported");
  expect(await kinds(harness, runId)).not.toContain("scope_rejected");
});

test("only changes after the run started count", async () => {
  const harness = await activate();
  put("lib/before.ts");
  git("add", "-A");
  git("commit", "-q", "-m", "before start");
  const { runId, thread } = await workerAt(harness);
  put("src/a.ts");
  put("lib/after.ts");
  git("add", "-A");
  git("commit", "-q", "-m", "after start");
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("lib/after.ts");
  expect(result.text).not.toContain("lib/before.ts");
  expect(await kinds(harness, runId)).toContain("scope_rejected");
});

function sends(harness: Harness): number {
  return harness.inspection.sdk.callsTo("threads.send").length;
}

async function eventsOf(harness: Harness, runId: string, kind: string) {
  return ((await getRun(harness, runId)).events as { kind: string; payload: any }[])
    .filter((event) => event.kind === kind)
    .map((event) => event.payload);
}

test("a file outside the scope sends the worker back with the file list", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("lib/new.ts");
  put("lib/other.ts", "export const c = 4;\n");
  git("add", "lib/other.ts");
  git("commit", "-q", "-m", "edit other");
  put("docs/notes.md", "# Changed\n");
  const commentsBefore = (await comments(harness)).length;
  const sendsBefore = sends(harness);
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  for (const path of ["lib/new.ts", "lib/other.ts", "docs/notes.md"]) expect(result.text).toContain(path);
  expect(result.text).toContain("rework 1 of 3");
  const run = await getRun(harness, runId);
  expect(run.steps.at(-1).status).toBe("running");
  expect(await eventsOf(harness, runId, "step_reported")).toHaveLength(2);
  expect((await comments(harness)).length).toBe(commentsBefore);
  expect(sends(harness)).toBe(sendsBefore);
  const [rejected] = await eventsOf(harness, runId, "scope_rejected");
  expect(rejected).toMatchObject({ kind: "violation", count: 1, max: 3 });
  expect([...rejected.files].sort()).toEqual(["docs/notes.md", "lib/new.ts", "lib/other.ts"]);
  git("checkout", "HEAD~1", "--", "lib/other.ts");
  git("checkout", "--", "docs/notes.md");
  rmSync(join(envDir, "lib/new.ts"));
  const fixed = await reportRole(harness, thread, "worker", OK);
  expect(fixed.isError).toBe(false);
  expect((await getRun(harness, runId)).steps.at(-1).status).toBe("reported");
});

test("a rename from inside the scope to outside is a violation", async () => {
  for (const mode of ["committed", "staged", "plain"] as const) {
    const harness = await activate();
    const { thread } = await workerAt(harness);
    mkdirSync(join(envDir, "lib"), { recursive: true });
    if (mode === "plain") renameSync(join(envDir, "src/util.ts"), join(envDir, "lib/util.ts"));
    else git("mv", "src/util.ts", "lib/util.ts");
    if (mode === "committed") git("commit", "-q", "-m", "move");
    const result = await reportRole(harness, thread, "worker", OK);
    expect(result.isError, mode).toBe(true);
    expect(result.text, mode).toContain("lib/util.ts");
    await harness.lifecycle.dispose();
    rmSync(envDir, { recursive: true, force: true });
  }
});

test("a rename from outside to inside lists the old path", async () => {
  const harness = await activate();
  const { thread } = await workerAt(harness);
  git("mv", "docs/notes.md", "src/notes.md");
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("docs/notes.md");
});

test("deleting a file outside the scope is a violation", async () => {
  const harness = await activate();
  const { thread } = await workerAt(harness);
  git("rm", "-q", "lib/other.ts");
  git("commit", "-q", "-m", "drop other");
  rmSync(join(envDir, "docs/notes.md"));
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("lib/other.ts");
  expect(result.text).toContain("docs/notes.md");
});

test("deleting a file inside the scope passes", async () => {
  const harness = await activate();
  const { thread } = await workerAt(harness);
  rmSync(join(envDir, "src/util.ts"));
  expect((await reportRole(harness, thread, "worker", OK)).isError).toBe(false);
});

const BAD_PLANS: [string, string | null][] = [
  ["no frontmatter", "# Plan\n"],
  ["broken yaml", "---\nscope: [\n---\n"],
  ["no scope key", "---\nticket: OR-1\n---\n"],
  ["scope is a string", "---\nscope: src/**\n---\n"],
  ["empty scope", "---\nscope: []\n---\n"],
  ["negated entry", '---\nscope:\n  - "!src/**"\n---\n'],
  ["parent entry", '---\nscope:\n  - "../x"\n---\n'],
  ["absolute entry", '---\nscope:\n  - "/abs"\n---\n'],
  ["dot slash entry", '---\nscope:\n  - "./src/**"\n---\n'],
  ["empty entry", '---\nscope:\n  - ""\n---\n'],
  ["non string entry", "---\nscope:\n  - 1\n---\n"],
  ["plan deleted", null],
];

test.each(BAD_PLANS)("a plan without a valid scope refuses the report (fail closed): %s", async (_name, content) => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("src/a.ts");
  if (content === null) rmSync(join(envDir, "docs/orch/OR-1/plan.md"));
  else put("docs/orch/OR-1/plan.md", content);
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("plan_invalid");
  expect((await getRun(harness, runId)).steps.at(-1).status).toBe("running");
  expect(await eventsOf(harness, runId, "scope_rejected")).toMatchObject([{ kind: "plan" }]);
});

test("editing plan.md after the planner reported refuses the report", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("docs/orch/OR-1/plan.md", planWith(["src/**", "lib/**"]));
  put("lib/new.ts");
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("plan.md changed after the planner reported");
  expect(await eventsOf(harness, runId, "scope_rejected")).toMatchObject([{ kind: "plan" }]);
});

test("a new plan from the planner gives the guard a new hash", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("lib/new.ts");
  writeArtifact("worker");
  const invalid = await tool(
    harness,
    "orch_report",
    { verdict: { status: "plan_invalid", summary: "needs lib", plan_issues: ["lib/new.ts"] } },
    roleCtx(thread),
  );
  expect(invalid.isError).toBe(false);
  expect((await transition(harness, runId, "planner", "widen the scope")).isError).toBe(false);
  const planner = await spawnRole(harness, runId, "planner");
  writeArtifact("planner", planWith(["src/**", "lib/**"]));
  const reported = await tool(harness, "orch_report", { verdict: { status: "ok", summary: "plan v2" } }, roleCtx(planner));
  expect(reported.isError).toBe(false);
  expect((await transition(harness, runId, "worker")).isError).toBe(false);
  const worker = await spawnRole(harness, runId, "worker");
  expect((await reportRole(harness, worker, "worker", OK)).isError).toBe(false);
});

test("role artifacts of the run are not violations, other files under docs/orch are", async () => {
  const harness = await activate();
  const { thread } = await workerAt(harness);
  for (const name of ["research", "plan", "work", "review"]) put(`docs/orch/OR-1/${name}.md`, name === "plan" ? planWith(["src/**"]) : "x\n");
  put("src/a.ts");
  put("docs/orch/OR-1/extra.txt");
  put("docs/orch/OR-2/work.md");
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("docs/orch/OR-1/extra.txt");
  expect(result.text).toContain("docs/orch/OR-2/work.md");
  for (const name of ["research", "plan", "work", "review"]) expect(result.text).not.toContain(`docs/orch/OR-1/${name}.md`);
});

test("plan_invalid skips the scope guard and sends the run to the planner", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("lib/new.ts");
  writeArtifact("worker");
  const invalid = await tool(
    harness,
    "orch_report",
    { verdict: { status: "plan_invalid", summary: "needs lib", plan_issues: ["lib/new.ts"] } },
    roleCtx(thread),
  );
  expect(invalid.isError).toBe(false);
  expect(await eventsOf(harness, runId, "scope_rejected")).toHaveLength(0);
  const moved = await transition(harness, runId, "planner", "lib/new.ts is needed");
  expect(moved.isError).toBe(false);
  expect(JSON.parse(moved.text)).toMatchObject({ rework: true, loop: "worker>planner", count: 1 });
  await spawnRole(harness, runId, "planner");
  const brief = JSON.stringify(harness.inspection.sdk.callsTo("threads.spawn").at(-1)?.[0]);
  expect(brief).toContain("lib/new.ts is needed");
});

test("reviewer and planner reports are not guarded", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("src/a.ts");
  expect((await reportRole(harness, thread, "worker", OK)).isError).toBe(false);
  expect((await transition(harness, runId, "reviewer")).isError).toBe(false);
  put("lib/new.ts");
  const reviewer = await spawnRole(harness, runId, "reviewer");
  expect((await reportRole(harness, reviewer, "reviewer", { status: "ok", summary: "fine" })).isError).toBe(false);
  expect((await transition(harness, runId, "shipper")).isError).toBe(false);
  put("lib/shipped.ts");
  git("add", "-A");
  git("commit", "-q", "-m", "work");
  const shipper = await spawnRole(harness, runId, "shipper");
  expect((await reportRole(harness, shipper, "shipper")).isError).toBe(false);
  expect((await transition(harness, runId, "watcher")).isError).toBe(false);
  put("lib/watched.ts");
  const watcher = await spawnRole(harness, runId, "watcher");
  expect(
    (await reportRole(harness, watcher, "watcher", { status: "fix", summary: "x", findings: ["PRRT_1: y"] })).isError,
  ).toBe(false);
  expect(await eventsOf(harness, runId, "scope_rejected")).toHaveLength(0);
});

async function needsYou(harness: Harness): Promise<number> {
  return ((await harness.callRpc("attention")) as { needsYou: number }).needsYou;
}

test("the fourth refused report blocks the run", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("lib/new.ts");
  for (const count of [1, 2, 3]) {
    const refused = await reportRole(harness, thread, "worker", OK);
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain(`rework ${count} of 3`);
  }
  const before = await needsYou(harness);
  const blocked = await reportRole(harness, thread, "worker", OK);
  expect(blocked.isError).toBe(true);
  expect(blocked.text).toContain("run blocked");
  const run = await getRun(harness, runId);
  expect(run.status).toBe("blocked");
  expect(run.steps.at(-1).status).toBe("failed");
  expect(await eventsOf(harness, runId, "rework_limit")).toMatchObject([{ loop: "worker:scope", count: 4, max: 3 }]);
  expect(await eventsOf(harness, runId, "run_finished")).toMatchObject([{ status: "blocked" }]);
  expect(await needsYou(harness)).toBe(before + 1);
  expect(JSON.stringify(harness.inspection.sdk.callsTo("threads.send").at(-1)?.[0])).toContain("run blocked");
});

test("scope refusals and missing reports count separately", async () => {
  const harness = await activate();
  const { thread } = await workerAt(harness);
  put("lib/new.ts");
  for (let index = 0; index < 2; index += 1) {
    expect((await reportRole(harness, thread, "worker", OK)).isError).toBe(true);
  }
  await settle(harness, thread, "idle");
  expect(JSON.stringify(harness.inspection.sdk.callsTo("threads.send").at(-1)?.[0])).toContain("rework 1 of 3");
});

async function plannerAt(harness: Harness) {
  const { runId } = await startRun(harness, "implement");
  await driveTo(harness, runId, "planner");
  return { runId, thread: await spawnRole(harness, runId, "planner") };
}

async function reportPlan(harness: Harness, thread: string, plan: string) {
  writeArtifact("planner", plan);
  return tool(harness, "orch_report", { verdict: { status: "ok", summary: "plan" } }, roleCtx(thread));
}

test("a planner report without a valid scope is refused in the planner thread", async () => {
  const harness = await activate();
  const { runId, thread } = await plannerAt(harness);
  const commentsBefore = (await comments(harness)).length;
  const sendsBefore = sends(harness);
  const first = await reportPlan(harness, thread, "# Plan\n");
  expect(first.isError).toBe(true);
  expect(first.text).toContain("plan.md has no valid scope");
  expect(first.text).toContain("rework 1 of 3");
  const second = await reportPlan(harness, thread, '---\nscope:\n  - "../x"\n---\n');
  expect(second.isError).toBe(true);
  expect(second.text).toContain("rework 2 of 3");
  expect((await getRun(harness, runId)).steps.at(-1).status).toBe("running");
  expect((await comments(harness)).length).toBe(commentsBefore);
  expect(sends(harness)).toBe(sendsBefore);
  expect(await eventsOf(harness, runId, "scope_rejected")).toMatchObject([{ kind: "plan" }, { kind: "plan" }]);
  expect((await reportPlan(harness, thread, planWith(["src/**"]))).isError).toBe(false);
  expect((await transition(harness, runId, "worker")).isError).toBe(false);
  const worker = await spawnRole(harness, runId, "worker");
  put("src/a.ts");
  expect((await reportRole(harness, worker, "worker", OK)).isError).toBe(false);
});

test("the fourth refused planner report blocks the run", async () => {
  const harness = await activate();
  const { runId, thread } = await plannerAt(harness);
  for (const count of [1, 2, 3]) {
    expect((await reportPlan(harness, thread, "# Plan\n")).text).toContain(`rework ${count} of 3`);
  }
  const before = await needsYou(harness);
  const blocked = await reportPlan(harness, thread, "# Plan\n");
  expect(blocked.isError).toBe(true);
  expect(blocked.text).toContain("run blocked");
  expect((await getRun(harness, runId)).status).toBe("blocked");
  expect(await eventsOf(harness, runId, "rework_limit")).toMatchObject([{ loop: "planner:scope", count: 4, max: 3 }]);
  expect(await needsYou(harness)).toBe(before + 1);
});

test("a run without a base commit refuses the report (fail closed)", async () => {
  const harness = await activate();
  renameSync(join(envDir, ".git"), join(envDir, ".git-away"));
  const { runId } = await startRun(harness, "implement");
  renameSync(join(envDir, ".git-away"), join(envDir, ".git"));
  expect(await eventsOf(harness, runId, "base_unavailable")).toHaveLength(1);
  await driveToWorker(harness, runId);
  const thread = await spawnRole(harness, runId, "worker");
  put("src/a.ts");
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("no base commit");
  expect(await eventsOf(harness, runId, "scope_rejected")).toMatchObject([{ kind: "git" }]);
});

test("a git failure refuses the report (fail closed)", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("src/a.ts");
  renameSync(join(envDir, ".git"), join(envDir, ".git-away"));
  const result = await reportRole(harness, thread, "worker", OK);
  renameSync(join(envDir, ".git-away"), join(envDir, ".git"));
  expect(result.isError).toBe(true);
  expect(result.text).toContain("could not read the git changes");
  expect(await eventsOf(harness, runId, "scope_rejected")).toMatchObject([{ kind: "git" }]);
});

test("an environment without a path refuses the report (fail closed)", async () => {
  const harness = await activate();
  const { runId, thread } = await workerAt(harness);
  put("src/a.ts");
  const environment = { id: "env-1", path: "", branchName: "b", hostId: "host-1", status: "ready" };
  harness.sdk.stub("environments.get", () => environment);
  harness.sdk.stub("files.read", ({ path }: { path: string }) => {
    const content = readFileSync(join(envDir, path), "utf8");
    return { content, contentEncoding: "utf8", path, sha256: "x", sizeBytes: content.length };
  });
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("no path");
  expect(await eventsOf(harness, runId, "scope_rejected")).toMatchObject([{ kind: "git" }]);
});

test("paths with spaces and non-ASCII characters are checked", async () => {
  const harness = await activate();
  const { thread } = await workerAt(harness);
  put("src/мой файл é.ts");
  put("lib/мой файл é.ts");
  const result = await reportRole(harness, thread, "worker", OK);
  expect(result.isError).toBe(true);
  expect(result.text).toContain("lib/мой файл é.ts");
  expect(result.text).not.toContain("src/мой");
  rmSync(join(envDir, "lib/мой файл é.ts"));
  expect((await reportRole(harness, thread, "worker", OK)).isError).toBe(false);
});
