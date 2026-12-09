import type { PluginAgentToolResult } from "@get-bb/plugin-sdk";
import { join } from "node:path";
import { z } from "zod";

import { buildBrief } from "./brief";
import {
  awaitReadyEnvironment,
  findTask,
  linkedBbProject,
  profilesOf,
  profilesOfRun,
  UNLINKED_PROJECT,
  type EngineContext,
} from "./context";
import { describeIssues } from "./profiles/schema";

const MANAGER_TOOLS = ["orch_start_run", "orch_spawn_role", "orch_finish"];
const ROLE_TOOLS = ["orch_report"];

function fail(text: string): PluginAgentToolResult {
  return { content: [{ type: "text", text }], isError: true };
}

function succeed(value: unknown): PluginAgentToolResult {
  return JSON.stringify(value);
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function artifactFor(taskKey: string, artifact: string): string {
  return `docs/orch/${taskKey}/${artifact}`;
}

export function registerTools(context: EngineContext): void {
  const { bb, store, tracker } = context;

  bb.agents.configure((config) => {
    const role = config.pluginMetadata.role;
    if (role === "manager") return { tools: MANAGER_TOOLS, skills: [] };
    if (typeof role === "string") {
      const runId = config.pluginMetadata.runId;
      const run = typeof runId === "string" ? store.getRun(runId) : undefined;
      const profiles = run ? profilesOfRun(run) : null;
      const definition = profiles?.ok ? profiles.roles.get(role) : undefined;
      const reports = !!definition?.verdictSpec && !!definition.artifact;
      return { tools: reports ? ROLE_TOOLS : [], skills: [] };
    }
    return { tools: [], skills: ["orchestrator"] };
  });

  bb.agents.registerTool({
    name: "orch_start_run",
    description:
      "Start an orchestrator run for a task: creates the run and the task worktree. Manager only.",
    parameters: z.object({ taskKey: z.string().min(1), chain: z.string().min(1) }),
    async execute({ taskKey, chain: chainId }, ctx) {
      const manager = store.getManager(ctx.threadId);
      if (!manager || manager.task_key !== taskKey) {
        return fail(`this thread is not the Manager of ${taskKey}`);
      }
      const profiles = profilesOf(context);
      if (!profiles.ok) return fail(`profiles are invalid:\n${profiles.errors.join("\n")}`);
      const chain = profiles.chains.get(chainId);
      if (!chain) {
        return fail(`unknown chain "${chainId}"; available: ${[...profiles.chains.keys()].join(", ")}`);
      }
      const task = await findTask(context, taskKey);
      if (!task) return fail(`task ${taskKey} not found`);
      const projectId = await linkedBbProject(context, task);
      if (!projectId) return fail(UNLINKED_PROJECT);
      if (store.activeRunForTask(taskKey)) return fail(`task ${taskKey} already has an active run`);
      let environment;
      let created;
      try {
        created = await bb.sdk.environments.experimental_create({
          projectId,
          name: `orch/${taskKey}`,
          hold: "user",
          wait: true,
        });
      } catch (error) {
        return fail(`could not create the worktree: ${reason(error)}`);
      }
      try {
        environment = await awaitReadyEnvironment(bb, created);
      } catch (error) {
        let cleanup = `the worktree ${created.id} was removed`;
        try {
          await bb.sdk.environments.delete({ environmentId: created.id });
        } catch (cleanupError) {
          cleanup = `cleanup of worktree ${created.id} failed (${reason(cleanupError)}); remove it manually`;
        }
        return fail(`the worktree did not become ready: ${reason(error)}; ${cleanup}`);
      }
      const run = store.createRun({
        taskKey,
        chain: chain.id,
        state: chain.initial,
        managerThreadId: ctx.threadId,
        worktreeEnvId: environment.id,
        worktreePath: environment.path,
        worktreeBranch: environment.branchName,
        projectId,
        profileVersion: profiles.version,
        profileSnapshot: JSON.stringify(profiles.files),
      });
      store.recordEvent(run.id, "worktree_created", {
        environmentId: environment.id,
        branchName: environment.branchName,
      });
      store.recordEvent(run.id, "run_started", { chain: chain.id, profileVersion: profiles.version });
      return succeed({
        runId: run.id,
        taskKey,
        chain: chain.id,
        state: run.state,
        profileVersion: run.profile_version,
        worktree: {
          environmentId: environment.id,
          path: environment.path,
          branchName: environment.branchName,
        },
      });
    },
  });

  bb.agents.registerTool({
    name: "orch_spawn_role",
    description:
      "Start the role of the run's current state in a sub-thread inside the task worktree. Manager only.",
    parameters: z.object({ runId: z.string().min(1), role: z.string().min(1) }),
    async execute({ runId, role: roleId }, ctx) {
      const run = store.getRun(runId);
      if (!run || run.manager_thread_id !== ctx.threadId) {
        return fail("this thread is not the Manager of that run");
      }
      if (run.status !== "active") return fail(`run is ${run.status}`);
      if (roleId === "manager" || roleId !== run.state) {
        return fail(`role "${roleId}" is not allowed now; allowed: ${run.state}`);
      }
      if (store.runningStep(run.id)) return fail("a step is already running");
      const profiles = profilesOfRun(run);
      if (!profiles.ok) return fail(profiles.errors.join("\n"));
      const role = profiles.roles.get(roleId);
      if (!role || !role.artifact) return fail(`role "${roleId}" is not defined`);
      const task = await findTask(context, run.task_key);
      if (!task) return fail(`task ${run.task_key} not found`);
      let spawned;
      try {
        const environment = await awaitReadyEnvironment(
          bb,
          await bb.sdk.environments.get({ environmentId: run.worktree_env_id }),
        );
        spawned = await bb.sdk.threads.spawn({
          projectId: run.project_id,
          parentThreadId: run.manager_thread_id,
          environment: { type: "reuse", environmentId: run.worktree_env_id },
          providerId: role.providerId,
          model: role.model,
          reasoningLevel: role.reasoningLevel,
          title: `${run.task_key} · ${role.id}`,
          prompt: buildBrief({
            role,
            task: { key: task.key, title: task.title, description: task.description ?? "" },
            worktree: { path: environment.path, branch: environment.branchName },
            artifactPath: artifactFor(run.task_key, role.artifact),
          }),
          parentNotifications: "off",
          pluginMetadata: { role: role.id, runId: run.id },
        });
      } catch (error) {
        return fail(`could not start ${roleId}: ${reason(error)}`);
      }
      const step = store.startStep(run.id, role.id, spawned.id);
      store.recordEvent(run.id, "step_started", { role: role.id, threadId: spawned.id, attempt: step.attempt });
      return succeed({ stepId: step.id, role: role.id, threadId: spawned.id, attempt: step.attempt });
    },
  });

  bb.agents.registerTool({
    name: "orch_report",
    description: "Report the result of your role: a verdict matching the role schema. Role threads only.",
    parameters: z.object({ verdict: z.record(z.string(), z.unknown()) }),
    async execute({ verdict }, ctx) {
      const step = store.runningStepByThread(ctx.threadId);
      if (!step) return fail("this thread has no running step");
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
      const artifactPath = artifactFor(run.task_key, role.artifact);
      let environment;
      try {
        environment = await bb.sdk.environments.get({ environmentId: run.worktree_env_id });
        const file = await bb.sdk.files.read({
          hostId: environment.hostId,
          path: join(environment.path ?? "", artifactPath),
          rootPath: environment.path ?? undefined,
        });
        if (file.content.trim().length === 0) throw new Error("artifact file is empty");
      } catch (error) {
        store.recordEvent(run.id, "report_invalid", { stepId: step.id, problems: reason(error) });
        return fail(
          `artifact ${artifactPath} is missing or empty (${reason(error)}); write the file and call orch_report again`,
        );
      }
      const checked = parsed.data as { status: string; summary: string };
      store.finishStep(step.id, checked, artifactPath);
      store.recordEvent(run.id, "step_reported", { stepId: step.id, status: checked.status });
      const location = `Artifact: ${artifactPath} (branch ${environment.branchName ?? "unknown"})`;
      const problems: string[] = [];
      const task = await findTask(context, run.task_key).catch(() => null);
      try {
        if (!task) throw new Error(`task ${run.task_key} not found`);
        await tracker.call("createComment", {
          taskId: task.id,
          body: `**${role.id} · attempt ${step.attempt} · ${checked.status}**\n\n${checked.summary}\n\n${location}`,
          notify: false,
        });
      } catch (error) {
        store.recordEvent(run.id, "comment_failed", { reason: reason(error) });
        problems.push(`comment failed: ${reason(error)}`);
      }
      const chain = profiles.chains.get(run.chain);
      const allowed = chain?.transitions[run.state] ?? [];
      try {
        await bb.sdk.threads.send({
          threadId: run.manager_thread_id,
          mode: "auto",
          input: [
            {
              type: "text",
              text: `[orchestrator] ${run.task_key} · ${role.id} reported ${checked.status}\n${checked.summary}\n${location}\nAllowed next: ${allowed.join(", ")}`,
              mentions: [],
            },
          ],
        });
      } catch (error) {
        store.recordEvent(run.id, "manager_notify_failed", { reason: reason(error) });
        problems.push(`Manager notification failed: ${reason(error)}`);
      }
      return succeed({ ok: true, stepId: step.id, artifactPath, problems });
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
      const run = store.getRun(runId);
      if (!run || run.manager_thread_id !== ctx.threadId) {
        return fail("this thread is not the Manager of that run");
      }
      if (run.status !== "active") return fail(`run is already ${run.status}`);
      if (store.runningStep(run.id)) return fail("a step is still running");
      const profiles = profilesOfRun(run);
      if (!profiles.ok) return fail(profiles.errors.join("\n"));
      const allowed = profiles.chains.get(run.chain)?.transitions[run.state] ?? [];
      if (!allowed.includes(status)) {
        return fail(`status "${status}" is not allowed from "${run.state}"; allowed: ${allowed.join(", ")}`);
      }
      if (status === "blocked" && !why?.trim()) return fail("blocked requires a reason");
      const task = await findTask(context, run.task_key);
      if (!task) return fail(`task ${run.task_key} not found`);
      try {
        if (status === "done") {
          await tracker.call("updateTask", {
            taskId: task.id,
            status: "in_review",
            authorName: "Orchestrator",
          });
        } else {
          await tracker.call("createComment", {
            taskId: task.id,
            body: `**Run blocked**\n\n${why}`,
            notify: false,
          });
        }
      } catch (error) {
        return fail(`could not update the task: ${reason(error)}`);
      }
      store.setRunState(run.id, status, status);
      store.recordEvent(run.id, "run_finished", { status, reason: why ?? null });
      return succeed({ runId: run.id, status });
    },
  });
}
