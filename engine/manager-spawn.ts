import type { EngineContext } from "./context";
import type { RoleDef } from "./profiles/schema";
import { clipTaskText } from "./task-text";

export const MANAGER_TOOLS = [
  "orch_start_run",
  "orch_next_task",
  "orch_get_task",
  "orch_record_decisions",
  "orch_spawn_role",
  "orch_transition",
  "orch_finish",
];

export type SpawnManagerInput = {
  role: RoleDef;
  projectId: string;
  parentThreadId?: string;
  checkoutEnvId: string;
  task: { key: string; title: string };
  epic: boolean;
  fixedChain: string | null;
  description?: string | null;
  appendix?: string;
  pluginMetadata?: Record<string, string>;
};

function requirementsText(description: string | null): string {
  if (!description || description.trim().length === 0) return "(no description)";
  return clipTaskText(description).text;
}

export async function spawnManager(context: EngineContext, input: SpawnManagerInput): Promise<{ id: string }> {
  const prompt = [
    input.role.body,
    "",
    "## Task",
    `Key: ${input.task.key}`,
    `Title: ${input.task.title}`,
    `Mode: ${input.epic ? "epic" : "task"}`,
    `Chain: ${input.fixedChain ? `${input.fixedChain} (fixed by the user)` : "choose by triage"}`,
    "",
    "## Tools",
    `${MANAGER_TOOLS.map((name) => `\`${name}\``).join(", ")} are available in this thread.`,
    ...(input.appendix ? ["", input.appendix] : []),
    ...(input.description !== undefined ? ["", "## Requirements", requirementsText(input.description)] : []),
  ].join("\n");
  return context.bb.sdk.threads.spawn({
    projectId: input.projectId,
    ...(input.parentThreadId ? { parentThreadId: input.parentThreadId } : {}),
    title: `Manager · ${input.task.key}`,
    providerId: input.role.providerId,
    model: input.role.model,
    reasoningLevel: input.role.reasoningLevel,
    environment: { type: "reuse", environmentId: input.checkoutEnvId },
    prompt,
    pluginMetadata: { role: "manager", taskKey: input.task.key, ...(input.pluginMetadata ?? {}) },
  });
}
