import { getTaskById, type EngineContext, type TrackerTask } from "../context";
import { serial } from "./lock";

export const RETRO_EPIC_TITLE = "ORCH-RETRO";

const EPIC_DESCRIPTION =
  "Canonical epic of orchestrator improvements. Each sub-task is one retro card: an observation from real runs, one proposed change, the metric it should move and a quality guard. Cards are filed by the retro thread (`bb orchestrator retro`); the orchestrator carries them to a PR in its own repo and the user merges.";

type Project = { id: string; prefix: string; linkedBbProjectId: string | null };

async function projectsOf(context: EngineContext): Promise<Project[]> {
  return ((await context.tracker.call("listProjects", {})) as { projects: Project[] }).projects;
}

export async function findRetroEpics(context: EngineContext): Promise<TrackerTask[]> {
  const found: TrackerTask[] = [];
  for (const project of await projectsOf(context)) {
    const { tasks } = (await context.tracker.call("listAllTasks", {
      projectId: project.id,
      activeOnly: false,
      sort: "manual",
    })) as { tasks: TrackerTask[] };
    found.push(...tasks.filter((task) => task.parentTaskId === null && task.title === RETRO_EPIC_TITLE));
  }
  return found;
}

export type RetroEpicLookup = { kind: "found"; epic: TrackerTask } | { kind: "none" } | { kind: "many"; keys: string[] };

export async function lookupRetroEpic(context: EngineContext): Promise<RetroEpicLookup> {
  const stored = context.store.retroEpicId();
  if (stored) {
    const task = await getTaskById(context, stored);
    if (task) return { kind: "found", epic: task };
  }
  const found = await findRetroEpics(context);
  if (found.length === 1) return { kind: "found", epic: found[0]! };
  if (found.length > 1) return { kind: "many", keys: found.map((task) => task.key) };
  return { kind: "none" };
}

export function resolveRetroEpic(
  context: EngineContext,
  bbProjectId: string,
): Promise<{ epic: TrackerTask } | { error: string }> {
  return serial("retro-epic", async () => {
    const lookup = await lookupRetroEpic(context);
    if (lookup.kind === "found") {
      context.store.setRetroEpic(lookup.epic.id);
      return { epic: lookup.epic };
    }
    if (lookup.kind === "many") {
      return { error: `several ${RETRO_EPIC_TITLE} epics exist (${lookup.keys.join(", ")}); close or rename all but one, then retry` };
    }
    const linked = (await projectsOf(context)).filter((project) => project.linkedBbProjectId === bbProjectId);
    if (linked.length === 0) {
      return {
        error: `no tracker project is linked to this bb project, so the ${RETRO_EPIC_TITLE} epic cannot be created; it is not linked: run \`bb orchestrator task project update <PREFIX> --link-bb-project ${bbProjectId}\``,
      };
    }
    if (linked.length > 1) {
      return {
        error: `several tracker projects (${linked.map((project) => project.prefix).join(", ")}) are linked to this bb project; create the ${RETRO_EPIC_TITLE} epic in one of them with \`bb orchestrator task create\` and retry`,
      };
    }
    const created = (await context.tracker.call("createTask", {
      projectId: linked[0]!.id,
      title: RETRO_EPIC_TITLE,
      description: EPIC_DESCRIPTION,
      status: "backlog",
    })) as { ok: boolean; task?: TrackerTask; error?: unknown };
    if (!created.ok || !created.task) return { error: `could not create the ${RETRO_EPIC_TITLE} epic: ${JSON.stringify(created.error ?? "unknown error")}` };
    context.store.setRetroEpic(created.task.id);
    return { epic: created.task };
  });
}
