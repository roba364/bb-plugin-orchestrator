import type { PluginAgentToolResult } from "@get-bb/plugin-sdk";
import { join } from "node:path";
import { z } from "zod";

import { blockRun } from "./block";
import { buildBrief } from "./brief";
import { epicChildren, firstUnclosed, managerTaskId } from "./epic";
import { enforceManagerCheckout } from "./checkout";
import { completeRun } from "./finish";
import {
  awaitReadyEnvironment,
  findManagerTask,
  findRunTask,
  findTask,
  linkedBbProject,
  profilesOf,
  profilesOfRun,
  UNLINKED_PROJECT,
  type EngineContext,
} from "./context";
import { attemptHandoff } from "./handoff";
import { notifyManager } from "./notify";
import { adoptSpawn, beginSpawn, resolveSpawn } from "./spawns";
import { gateLimits, runGate } from "./gate";
import { checkScope, headOf, readScope, sha256 } from "./scope";
import { checkGateFailed, checkShipReport } from "./ship-check";
import { spawnSettingsOf } from "./profiles/apply";
import type { LoadResult } from "./profiles/load";
import { describeIssues, type ChainDef, type RoleDef } from "./profiles/schema";
import { ActiveRunExistsError, type RunRow, type StepRow } from "./store/runs";
import { decide, describeAllowed } from "./transitions";

export function fail(text: string): PluginAgentToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

export function succeed(value: unknown): PluginAgentToolResult {
  return JSON.stringify(value);
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const PR_URL_PATTERN = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+$/;

function artifactFor(taskKey: string, artifact: string): string {
  return `docs/orch/${taskKey}/${artifact}`;
}

export function registerTools(context: EngineContext): void {
  const { bb, store, tracker } = context;

  async function removeWorktree(environmentId: string): Promise<string> {
    try {
      await bb.sdk.environments.delete({ environmentId });
      return `the worktree ${environmentId} was removed`;
    } catch (error) {
      return `cleanup of worktree ${environmentId} failed (${reason(error)}); remove it manually`;
    }
  }

  function activeRunMessage(taskKey: string, run: RunRow | undefined): string {
    return run
      ? `task ${taskKey} already has an active run ${run.id} (state ${run.state}, Manager ${run.manager_thread_id})`
      : `task ${taskKey} already has an active run`;
  }

  function reject(run: RunRow, payload: Record<string, unknown>, text: string): PluginAgentToolResult {
    store.recordEvent(run.id, "transition_rejected", { from: run.state, ...payload });
    return fail(text);
  }

  function reportedStatus(run: RunRow): { step: StepRow; status: string } | null {
    const step = store.latestStep(run.id);
    if (!step || step.role !== run.state || step.status !== "reported" || !step.verdict_json) return null;
    return { step, status: (JSON.parse(step.verdict_json) as { status: string }).status };
  }

  async function refuse(
    run: RunRow,
    step: StepRow,
    role: string,
    chain: ChainDef | undefined,
    detail: { kind: "violation" | "plan" | "git"; files?: string[]; message?: string },
    text: (count: number, max: number) => string,
  ): Promise<PluginAgentToolResult> {
    const max = chain?.maxRework ?? 0;
    const count = store.bumpRework(run.id, `${role}:scope`);
    store.recordEvent(run.id, "scope_rejected", { stepId: step.id, ...detail, count, max });
    if (count <= max) return fail(text(count, max));
    if (!store.failStep(step.id)) {
      return fail(store.stepByThread(step.thread_id)?.status === "failed" ? "step failed" : "step already reported");
    }
    const loop = `${role}:scope`;
    const why = `loop ${loop} passed ${max} refused reports`;
    store.recordEvent(run.id, "rework_limit", { loop, count, max });
    if (await blockRun(context, run, why, "rework_limit")) {
      await notifyManager(context, run, `[orchestrator] ${run.task_key} · run blocked: ${why}`);
    }
    return fail(`run blocked: ${why}; the user was notified`);
  }

  function guarded(
    run: RunRow,
    chain: ChainDef,
    to: string,
    toolName: string,
  ): { error: PluginAgentToolResult } | { rework: boolean; loop: string | null } {
    const allowed = chain.transitions[run.state] ?? [];
    if (!allowed.includes(to)) {
      return {
        error: reject(
          run,
          { to, allowed, reason: "not_allowed", tool: toolName },
          `"${to}" is not allowed from "${run.state}"; allowed: ${describeAllowed(chain, run.state)}`,
        ),
      };
    }
    const reported = reportedStatus(run);
    if (!reported) {
      return {
        error: reject(
          run,
          { to, allowed, reason: "step_not_reported", tool: toolName },
          `${run.state} has not reported yet; spawn it with orch_spawn_role and wait for its report`,
        ),
      };
    }
    const decision = decide(chain, run.state, to, reported.status);
    if (!decision.ok) {
      return {
        error: reject(
          run,
          { to, allowed: decision.allowed, reason: decision.reason, required: decision.required, actual: reported.status, tool: toolName },
          `${to} is allowed only after ${run.state} reports ${decision.required} (last verdict: ${reported.status})`,
        ),
      };
    }
    return { rework: decision.rework, loop: decision.loop };
  }

  async function blockedByWatcher(run: RunRow, summary: string): Promise<string | null> {
    if (!(await blockRun(context, run, summary, "watcher_stuck"))) return null;
    return notifyManager(context, run, `[orchestrator] ${run.task_key} · run blocked: ${summary}`);
  }

  function rollbackOf(run: RunRow, roles: Map<string, RoleDef>) {
    const last = store.latestEvent(run.id, "transition");
    if (!last) return null;
    const moved = JSON.parse(last.payload_json) as { from: string; to: string; rework: boolean; reason: string | null };
    const artifact = roles.get(moved.from)?.artifact;
    if (!moved.rework || moved.to !== run.state || !artifact) return null;
    return { from: moved.from, reason: moved.reason ?? "", artifactPath: artifactFor(run.task_key, artifact) };
  }

  let lastLoaded: Extract<LoadResult, { ok: true }> | null = null;

  bb.agents.configure((config) => {
    const role = config.pluginMetadata.role;
    if (role === "manager" || role === "retro") {
      const active = role === "manager" ? store.activeRunForManager(config.thread.id) : undefined;
      const snapshot = active ? profilesOfRun(active) : null;
      let source = snapshot?.ok && snapshot.files.roleProfiles ? snapshot : null;
      if (!source) {
        const current = profilesOf(context);
        if (current.ok) lastLoaded = current;
        source = lastLoaded;
      }
      const definition = source?.roles.get(role);
      return { tools: definition?.tools ?? [], skills: definition?.skills ?? [] };
    }
    if (typeof role === "string") {
      const runId = config.pluginMetadata.runId;
      const run = typeof runId === "string" ? store.getRun(runId) : undefined;
      const profiles = run ? profilesOfRun(run) : null;
      const definition = profiles?.ok ? profiles.roles.get(role) : undefined;
      return { tools: definition?.tools ?? [], skills: definition?.skills ?? [] };
    }
    return { tools: [], skills: ["orchestrator", "orchestrator-retro"] };
  });

  bb.agents.registerTool({
    name: "orch_start_run",
    description:
      "Start an orchestrator run for a task: creates the run and the task worktree. Manager only.",
    parameters: z.object({
      taskKey: z.string().min(1),
      chain: z.string().min(1),
      reason: z.string().trim().min(1),
    }),
    async execute({ taskKey, chain: chainId, reason: triage }, ctx) {
      const unclean = await enforceManagerCheckout(context, ctx.threadId);
      if (unclean) return unclean;
      const manager = store.getActingManager(ctx.threadId);
      if (!manager) return fail(`this thread is not the Manager of ${taskKey}`);
      const task = await findTask(context, taskKey);
      if (!task) return fail(`task ${taskKey} not found`);
      if (manager.epic === 1) {
        const epic = await findManagerTask(context, manager);
        if (!epic) return fail(`epic ${manager.task_key} not found`);
        if (task.id === epic.id) {
          return fail(`${task.key} is the epic itself; start its sub-tasks one by one (orch_next_task tells which)`);
        }
        const children = await epicChildren(context, epic);
        if (!children.some((child) => child.id === task.id)) {
          return fail(`${task.key} is not a sub-task of ${epic.key}`);
        }
        const expected = firstUnclosed(children);
        if (!expected || expected.id !== task.id) {
          return fail(
            expected
              ? `${task.key} is not the next sub-task of ${epic.key}; the next one is ${expected.key}`
              : `every sub-task of ${epic.key} is closed`,
          );
        }
        if (store.activeRunForManager(ctx.threadId)) {
          return fail("the previous run of this Manager is still active; finish it before the next sub-task");
        }
      } else if ((await managerTaskId(context, manager)) !== task.id) {
        return fail(`this thread is not the Manager of ${taskKey}`);
      }
      if (manager.fixed_chain && manager.fixed_chain !== chainId) {
        return fail(`the chain is fixed by the user to "${manager.fixed_chain}"; start the run with it`);
      }
      const profiles = profilesOf(context);
      if (!profiles.ok) return fail(`profiles are invalid:\n${profiles.errors.join("\n")}`);
      const chain = profiles.chains.get(chainId);
      if (!chain) {
        return fail(`unknown chain "${chainId}"; available: ${[...profiles.chains.keys()].join(", ")}`);
      }
      const projectId = await linkedBbProject(context, task);
      if (!projectId) return fail(UNLINKED_PROJECT);
      const existing = store.activeRunForTask(task);
      if (existing) return fail(activeRunMessage(task.key, existing));
      const release = context.reserve(`task:${task.id}`);
      if (!release) return fail(`task ${taskKey} already has a run starting`);
      try {
        let created;
        try {
          created = await bb.sdk.environments.experimental_create({
            projectId,
            name: `orch/${task.key}`,
            hold: "user",
            wait: true,
          });
        } catch (error) {
          return fail(`could not create the worktree: ${reason(error)}`);
        }
        let environment;
        try {
          environment = await awaitReadyEnvironment(bb, created);
        } catch (error) {
          return fail(`the worktree did not become ready: ${reason(error)}; ${await removeWorktree(created.id)}`);
        }
        const baseSha = environment.path ? await headOf(environment.path) : null;
        let run;
        try {
          run = store.createRun({
            taskKey: task.key,
            taskId: task.id,
            chain: chain.id,
            state: chain.initial,
            managerThreadId: ctx.threadId,
            worktreeEnvId: environment.id,
            worktreePath: environment.path,
            worktreeBranch: environment.branchName,
            projectId,
            profileVersion: profiles.version,
            profileSnapshot: JSON.stringify(profiles.files),
            baseSha,
          });
        } catch (error) {
          if (!(error instanceof ActiveRunExistsError)) throw error;
          const cleanup = await removeWorktree(environment.id);
          return fail(`${activeRunMessage(task.key, error.existing)}; ${cleanup}`);
        }
        store.recordEvent(run.id, "worktree_created", {
          environmentId: environment.id,
          branchName: environment.branchName,
        });
        if (!baseSha) store.recordEvent(run.id, "base_unavailable", { path: environment.path });
        store.recordEvent(run.id, "run_started", { chain: chain.id, profileVersion: profiles.version, reason: triage });
        try {
          await tracker.call("createComment", {
            taskId: task.id,
            body: `**manager · triage · ${chain.id}**\n\n${triage}`,
            notify: false,
          });
        } catch (error) {
          store.recordEvent(run.id, "comment_failed", { reason: reason(error) });
        }
        return succeed({
          runId: run.id,
          taskKey: task.key,
          chain: chain.id,
          state: run.state,
          profileVersion: run.profile_version,
          worktree: {
            environmentId: environment.id,
            path: environment.path,
            branchName: environment.branchName,
          },
        });
      } finally {
        release();
      }
    },
  });

  bb.agents.registerTool({
    name: "orch_spawn_role",
    description:
      "Start the role of the run's current state in a sub-thread inside the task worktree. Manager only.",
    parameters: z.object({ runId: z.string().min(1), role: z.string().min(1) }),
    async execute({ runId, role: roleId }, ctx) {
      const unclean = await enforceManagerCheckout(context, ctx.threadId);
      if (unclean) return unclean;
      const run = store.getRun(runId);
      if (!run || run.manager_thread_id !== ctx.threadId) {
        return fail("this thread is not the Manager of that run");
      }
      if (run.status !== "active") return fail(`run is ${run.status}`);
      if (roleId === "manager" || roleId !== run.state) {
        return reject(
          run,
          { to: roleId, allowed: [run.state], reason: "role_not_current", tool: "orch_spawn_role" },
          `role "${roleId}" is not allowed now; allowed: ${run.state}`,
        );
      }
      if (store.runningStep(run.id)) return fail("a step is already running");
      if (reportedStatus(run)) return fail(`${run.state} has already reported; transition first with orch_transition`);
      const release = context.reserve(`run:${run.id}`);
      if (!release) return fail("another operation on this run is in progress");
      try {
        const earlier = store.pendingSpawnForRun(run.id);
        if (earlier) {
          const outcome = await resolveSpawn(context, earlier);
          if (outcome.kind === "bound") {
            return succeed({
              stepId: outcome.step.id,
              role: outcome.step.role,
              threadId: outcome.step.thread_id,
              attempt: outcome.step.attempt,
            });
          }
          if (outcome.kind === "conflict") return fail(`run blocked: ${outcome.reason}; the user was notified`);
          if (outcome.kind === "unreadable") {
            return fail(
              `cannot verify whether the earlier start of ${earlier.role} created a thread (${outcome.reason}); retry in a minute`,
            );
          }
        }
        const profiles = profilesOfRun(run);
        if (!profiles.ok) return fail(profiles.errors.join("\n"));
        const role = profiles.roles.get(roleId);
        if (!role || !role.artifact) return fail(`role "${roleId}" is not defined`);
        const found = await findRunTask(context, run);
        if (!found.ok) return fail(found.message);
        const task = found.task;
        const epic = task.parentTaskId
          ? (
              (await tracker.call("getTask", { taskId: task.parentTaskId })) as {
                task: { key: string; title: string; description: string } | null;
              }
            ).task
          : null;
        let spawned;
        let intent;
        try {
          const environment = await awaitReadyEnvironment(
            bb,
            await bb.sdk.environments.get({ environmentId: run.worktree_env_id }),
          );
          intent = beginSpawn(context, run, role.id);
          spawned = await bb.sdk.threads.spawn({
            projectId: run.project_id,
            parentThreadId: run.manager_thread_id,
            environment: { type: "reuse", environmentId: run.worktree_env_id },
            ...spawnSettingsOf(role),
            title: `${run.task_key} · ${role.id}`,
            prompt: buildBrief({
              role,
              task: { key: task.key, title: task.title, description: task.description ?? "" },
              epic,
              worktree: { path: environment.path, branch: environment.branchName },
              artifactPath: artifactFor(run.task_key, role.artifact),
              earlier: store.listSteps(run.id).map((step) => ({
                role: step.role,
                attempt: step.attempt,
                status: step.status,
                artifactPath: step.artifact_path,
                summary: step.verdict_json
                  ? ((JSON.parse(step.verdict_json) as { summary?: string }).summary ?? null)
                  : null,
              })),
              rollback: rollbackOf(run, profiles.roles),
              prUrl: run.pr_url,
            }),
            parentNotifications: "off",
            pluginMetadata: { role: role.id, runId: run.id, spawnId: intent.id },
          });
        } catch (error) {
          return fail(`could not start ${roleId}: ${reason(error)}`);
        }
        const step = adoptSpawn(context, intent, spawned.id);
        if (!step) return fail(`could not register the step of ${roleId}; the run needs review`);
        return succeed({ stepId: step.id, role: role.id, threadId: spawned.id, attempt: step.attempt });
      } finally {
        release();
      }
    },
  });

  bb.agents.registerTool({
    name: "orch_report",
    description: "Report the result of your role: a verdict matching the role schema. Role threads only.",
    parameters: z.object({ verdict: z.record(z.string(), z.unknown()) }),
    async execute({ verdict }, ctx) {
      const step = store.stepByThread(ctx.threadId);
      if (!step) return fail("no step for this thread");
      if (step.status === "reported") return fail("step already reported");
      if (step.status === "failed") return fail("step failed: it ended without a report; the Manager decides what happens next");
      const run = store.getRun(step.run_id);
      if (!run) return fail("run not found");
      const profiles = profilesOfRun(run);
      if (!profiles.ok) return fail(profiles.errors.join("\n"));
      const role = profiles.roles.get(step.role);
      if (!role?.verdict || !role.artifact) return fail(`role "${step.role}" cannot report`);
      const parsed = role.verdict.safeParse(verdict);
      if (!parsed.success) {
        const problems = describeIssues(parsed.error);
        store.recordEvent(run.id, "report_invalid", { stepId: step.id, problems });
        return fail(`verdict does not match the role schema: ${problems}`);
      }
      const shipped = parsed.data as { status: string; pr_url?: string };
      if (role.id === "shipper" && shipped.status === "ok" && !PR_URL_PATTERN.test(shipped.pr_url ?? "")) {
        const problems = "pr_url must be https://github.com/<owner>/<repo>/pull/<number>";
        store.recordEvent(run.id, "report_invalid", { stepId: step.id, problems });
        return fail(
          `an ok report needs pr_url in the form https://github.com/<owner>/<repo>/pull/<number> (no query, no trailing slash); got ${JSON.stringify(shipped.pr_url ?? null)}. Fix it and call orch_report again`,
        );
      }
      const reviewed = parsed.data as { status: string; findings?: string[] };
      if (role.id === "watcher" && reviewed.status === "fix" && !(reviewed.findings && reviewed.findings.length > 0)) {
        const problems = "a fix report needs a non-empty findings list";
        store.recordEvent(run.id, "report_invalid", { stepId: step.id, problems });
        return fail(
          `a fix report needs findings: one line per item, "<thread id or check name>: what to change"; add them and call orch_report again`,
        );
      }
      if (role.id === "shipper" && shipped.status === "ok" && run.pr_url && shipped.pr_url !== run.pr_url) {
        const problems = `pr_url differs from the stored pull request ${run.pr_url}`;
        store.recordEvent(run.id, "report_invalid", { stepId: step.id, problems });
        return fail(
          `this run already has the pull request ${run.pr_url}; update the same pull request and report its URL instead of ${shipped.pr_url}`,
        );
      }
      const artifactPath = artifactFor(run.task_key, role.artifact);
      let environment;
      let artifactText = "";
      try {
        environment = await bb.sdk.environments.get({ environmentId: run.worktree_env_id });
        const file = await bb.sdk.files.read({
          hostId: environment.hostId,
          path: join(environment.path ?? "", artifactPath),
          rootPath: environment.path ?? undefined,
        });
        if (file.content.trim().length === 0) throw new Error("artifact file is empty");
        artifactText = file.content;
      } catch (error) {
        store.recordEvent(run.id, "report_invalid", { stepId: step.id, problems: reason(error) });
        return fail(
          `artifact ${artifactPath} is missing or empty (${reason(error)}); write the file and call orch_report again`,
        );
      }
      const checked = parsed.data as { status: string; summary: string };
      const chain = profiles.chains.get(run.chain);
      if (role.writes && checked.status === "ok") {
        const planPath = artifactFor(run.task_key, "plan.md");
        let planText: string | null = null;
        try {
          planText = (
            await bb.sdk.files.read({
              hostId: environment.hostId,
              path: join(environment.path ?? "", planPath),
              rootPath: environment.path ?? undefined,
            })
          ).content;
        } catch {
          planText = null;
        }
        const excluded = [...profiles.roles.values()]
          .filter((entry) => entry.artifact)
          .map((entry) => artifactFor(run.task_key, entry.artifact!));
        const result = !environment.path
          ? ({ ok: false, kind: "git", message: "the worktree has no path" } as const)
          : await checkScope({
              dir: environment.path,
              base: run.base_sha,
              planSha: run.plan_sha,
              planText,
              excluded,
            });
        if (!result.ok) {
          if (result.kind === "violation") {
            return refuse(run, step, role.id, chain, { kind: "violation", files: result.files }, (count, max) =>
              `scope violation (rework ${count} of ${max}): outside the plan scope:\n${result.files.join("\n")}\nScope: ${result.scope.join(", ")}. Revert or move these changes inside the scope and call orch_report again; if the plan really needs them, report plan_invalid and list them in plan_issues.`,
            );
          }
          return refuse(run, step, role.id, chain, { kind: result.kind, message: result.message }, (count, max) =>
            result.kind === "plan"
              ? `plan.md cannot be used as the scope contract (rework ${count} of ${max}): ${result.message}. Report plan_invalid so the planner fixes the plan.`
              : `scope check failed (rework ${count} of ${max}): ${result.message}`,
          );
        }
      }
      let pushedHead: string | undefined;
      if (role.id === "shipper" && (checked.status === "ok" || checked.status === "gate_failed")) {
        const result = !environment.path
          ? ({ ok: false, message: "the worktree has no path" } as const)
          : checked.status === "ok"
            ? await checkShipReport(store, run, environment.path)
            : await checkGateFailed(store, run, environment.path);
        if (!result.ok) {
          store.recordEvent(run.id, "report_invalid", { stepId: step.id, problems: result.message });
          return fail(`${checked.status} report refused: ${result.message}`);
        }
        if (checked.status === "ok") pushedHead = result.head;
      }
      if (role.id === "planner" && checked.status === "ok") {
        const read = readScope(artifactText);
        if (!read.ok) {
          return refuse(run, step, role.id, chain, { kind: "plan", message: read.message }, (count, max) =>
            `plan.md has no valid scope (rework ${count} of ${max}): ${read.message}. Fix the frontmatter and call orch_report again.`,
          );
        }
      }
      const release = context.reserve(`handoff:${step.id}`);
      if (!release) return fail("step already reported");
      try {
        if (
          !store.acceptReport({
            stepId: step.id,
            runId: run.id,
            verdict: checked,
            artifactPath,
            artifact: { text: artifactText, sha256: sha256(artifactText) },
            planSha: role.id === "planner" && checked.status === "ok" ? sha256(artifactText) : undefined,
            prUrl: role.id === "shipper" && shipped.status === "ok" ? shipped.pr_url! : undefined,
            pushedHead,
            status: checked.status,
          })
        ) {
          return fail(
            store.stepByThread(ctx.threadId)?.status === "failed" ? "step failed" : "step already reported",
          );
        }
        const location = `Artifact: ${artifactPath} (branch ${environment.branchName ?? "unknown"})`;
        const problems: string[] = [];
        try {
          const found = await findRunTask(context, run);
          if (!found.ok) {
            store.recordEvent(run.id, "task_missing", { message: found.message });
            problems.push(found.message);
          } else {
            await tracker.call("createComment", {
              taskId: found.task.id,
              body: `**${role.id} · attempt ${step.attempt} · ${checked.status}**\n\n${checked.summary}\n\n${location}${
                shipped.pr_url && shipped.status === "ok" ? `\nPull request: ${shipped.pr_url}` : ""
              }`,
              notify: false,
            });
          }
        } catch (error) {
          store.recordEvent(run.id, "comment_failed", { reason: reason(error) });
          problems.push(`comment failed: ${reason(error)}`);
        }
        if (role.id === "watcher" && checked.status === "stuck") {
          const blockedNote = await blockedByWatcher(run, checked.summary);
          if (blockedNote) problems.push(blockedNote);
          return succeed({ ok: true, stepId: step.id, artifactPath, problems });
        }
        const notified = await attemptHandoff(context, step.id);
        if (notified) problems.push(notified);
        return succeed({ ok: true, stepId: step.id, artifactPath, problems });
      } finally {
        release();
      }
    },
  });

  bb.agents.registerTool({
    name: "orch_gate",
    description:
      "Run the local check of the repository before any push and record the result for the current HEAD. Pass the command from the repository rules; call again without a command to poll a running gate. Shipper only.",
    parameters: z.object({ command: z.string().optional() }),
    async execute({ command }, ctx) {
      const step = store.stepByThread(ctx.threadId);
      if (!step || step.role !== "shipper") return fail("orch_gate is for the shipper of a run");
      if (step.status !== "running") return fail("the step of this thread is not running");
      const run = store.getRun(step.run_id);
      if (!run) return fail("run not found");
      let path: string | null;
      try {
        path = (await bb.sdk.environments.get({ environmentId: run.worktree_env_id })).path ?? null;
      } catch (error) {
        return fail(`cannot read the worktree: ${reason(error)}`);
      }
      if (!path) return fail("the worktree has no path");
      const result = await runGate(context, run, path, command, gateLimits());
      return result.ok ? succeed(result.gate) : fail(result.message);
    },
  });

  bb.agents.registerTool({
    name: "orch_transition",
    description:
      "Move the run to the next role or back to an earlier one (a rework needs a reason). The current role must have reported. Manager only.",
    parameters: z.object({
      runId: z.string().min(1),
      to: z.string().min(1),
      reason: z.string().optional(),
    }),
    async execute({ runId, to, reason: why }, ctx) {
      const unclean = await enforceManagerCheckout(context, ctx.threadId);
      if (unclean) return unclean;
      const run = store.getRun(runId);
      if (!run || run.manager_thread_id !== ctx.threadId) {
        return fail("this thread is not the Manager of that run");
      }
      if (run.status !== "active") return fail(`run is ${run.status}`);
      if (store.runningStep(run.id)) return fail("a step is still running");
      if (context.isReserved(`run:${run.id}`)) return fail("another operation on this run is in progress");
      const profiles = profilesOfRun(run);
      if (!profiles.ok) return fail(profiles.errors.join("\n"));
      const chain = profiles.chains.get(run.chain);
      if (!chain) return fail(`chain "${run.chain}" is not defined`);
      const checked = guarded(run, chain, to, "orch_transition");
      if ("error" in checked) return checked.error;
      if (chain.terminals.includes(to)) return fail(`"${to}" ends the run; use orch_finish`);
      if (
        run.state === "watcher" &&
        to === "worker" &&
        chain.fixPushBudget !== null &&
        run.fix_pushes >= chain.fixPushBudget
      ) {
        const budget = chain.fixPushBudget;
        store.recordEvent(run.id, "fix_budget_exhausted", { pushes: run.fix_pushes, budget });
        const text = `fix-push budget ${budget} spent: ${run.fix_pushes} fix pushes went into ${run.pr_url ?? "the pull request"}; the next fix round did not start. Merge or fix the pull request yourself, or raise fix_push_budget in the profile and start the run again`;
        if (await blockRun(context, run, text, "fix_budget")) {
          await notifyManager(context, run, `[orchestrator] ${run.task_key} · run blocked: ${text}`);
        }
        return fail(`run blocked: ${text}; the user was notified`);
      }
      let count = 0;
      if (checked.rework) {
        if (!why?.trim()) return fail("a rework needs a reason: tell the role what to fix");
        count = store.bumpRework(run.id, checked.loop!);
        if (count > chain.maxRework) {
          store.recordEvent(run.id, "rework_limit", { loop: checked.loop, count, max: chain.maxRework });
          await blockRun(
            context,
            run,
            `loop ${checked.loop} passed ${chain.maxRework} reworks`,
            "rework_limit",
          );
          return fail(
            `run blocked: loop ${checked.loop} passed ${chain.maxRework} reworks; the user was notified`,
          );
        }
      }
      if (!store.moveRun(run.id, run.state, to)) return fail("the run state changed; read it again");
      store.recordEvent(run.id, "transition", {
        from: run.state,
        to,
        rework: checked.rework,
        loop: checked.loop,
        count,
        reason: why ?? null,
      });
      return succeed({ runId: run.id, state: to, rework: checked.rework, loop: checked.loop, count });
    },
  });

  bb.agents.registerTool({
    name: "orch_finish",
    description:
      "Finish the run as done or blocked once no step is running. Moves the task to in_review when done. Manager only.",
    parameters: z.object({
      runId: z.string().min(1),
      status: z.enum(["done", "blocked"]),
      reason: z.string().optional(),
    }),
    async execute({ runId, status, reason: why }, ctx) {
      const unclean = await enforceManagerCheckout(context, ctx.threadId);
      if (unclean) return unclean;
      const run = store.getRun(runId);
      if (!run || run.manager_thread_id !== ctx.threadId) {
        return fail("this thread is not the Manager of that run");
      }
      if (run.status !== "active") return fail(`run is already ${run.status}`);
      const release = context.reserve(`run:${run.id}`);
      if (!release) return fail("another operation on this run is in progress");
      try {
        const profiles = profilesOfRun(run);
        if (!profiles.ok) return fail(profiles.errors.join("\n"));
        const running = store.runningStep(run.id);
        if (running && !profiles.roles.get(running.role)?.longLived) return fail("a step is still running");
        const chain = profiles.chains.get(run.chain);
        if (!chain) return fail(`chain "${run.chain}" is not defined`);
        const allowed = chain.transitions[run.state] ?? [];
        if (!allowed.includes(status)) {
          return reject(
            run,
            { to: status, allowed, reason: "not_allowed", tool: "orch_finish" },
            `status "${status}" is not allowed from "${run.state}"; allowed: ${describeAllowed(chain, run.state)}`,
          );
        }
        if (status === "blocked") {
          if (!why?.trim()) return fail("blocked requires a reason");
          if (!(await blockRun(context, run, why, "manager"))) return fail("the run is no longer active");
          return succeed({ runId: run.id, status });
        }
        if (profiles.roles.get(run.state)?.longLived) {
          if (run.merged_at === null) {
            return reject(
              run,
              { to: status, reason: "merge_required", tool: "orch_finish" },
              "the PR is not merged yet; the plugin finishes the run when it merges",
            );
          }
        } else {
          const checked = guarded(run, chain, status, "orch_finish");
          if ("error" in checked) return checked.error;
        }
        const failure = await completeRun(context, run, "manager", why ?? null);
        if (failure) return fail(failure);
        return succeed({ runId: run.id, status });
      } finally {
        release();
      }
    },
  });
}
