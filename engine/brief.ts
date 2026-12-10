import type { RoleDef } from "./profiles/schema";

export type BriefInput = {
  role: RoleDef;
  task: { key: string; title: string; description: string };
  epic?: { key: string; title: string; description: string | null } | null;
  worktree: { path: string; branch: string | null };
  artifactPath: string;
  earlier?: { role: string; attempt: number; status: string; artifactPath: string | null; summary: string | null }[];
  rollback?: { from: string; reason: string; artifactPath: string } | null;
  prUrl?: string | null;
};

function fieldLine(name: string, field: { type: string; required: boolean }): string {
  return `- \`${name}\`: ${field.type}${field.required ? " (required)" : " (optional)"}`;
}

export function buildBrief({ role, task, epic = null, worktree, artifactPath, earlier = [], rollback = null, prUrl = null }: BriefInput): string {
  const spec = role.verdictSpec;
  const finish = spec
    ? [
        "Finish by calling `orch_report` with `{ verdict }`.",
        "",
        `Allowed \`status\` values: ${spec.status.map((status) => `\`${status}\``).join(", ")}.`,
        "",
        "Verdict fields:",
        fieldLine("status", { type: "string", required: true }),
        ...Object.entries(spec.fields).map(([name, field]) => fieldLine(name, field)),
        "",
        "Write the artifact file before reporting; a report without it is refused.",
      ]
    : ["Finish by calling `orch_report`."];
  const history = earlier.map((step) => {
    const head = `- ${step.role} · attempt ${step.attempt} · ${step.status}`;
    if (step.status === "failed") return `${head} · ended without a report`;
    return `${head} · ${step.artifactPath ?? "no artifact"}${step.summary ? ` — ${step.summary}` : ""}`;
  });
  return [
    role.body,
    "",
    "## Task",
    `Key: ${task.key}`,
    `Title: ${task.title}`,
    "",
    task.description,
    "",
    ...(epic ? ["## Epic", `Key: ${epic.key}`, `Title: ${epic.title}`, "", epic.description ?? "", ""] : []),
    "## Worktree",
    `Path: ${worktree.path}`,
    `Branch: ${worktree.branch ?? "unknown"}`,
    "",
    ...(history.length > 0 ? ["## Earlier steps", ...history, ""] : []),
    ...(rollback
      ? [
          "## Rollback",
          `${rollback.from} sent the run back: ${rollback.reason}. Read ${rollback.artifactPath} first.`,
          "",
        ]
      : []),
    ...(prUrl
      ? [
          "## Pull request",
          prUrl,
          ...(role.id === "shipper"
            ? ["", "The pull request exists: only push; do not run gh pr edit and do not change the title or the body."]
            : []),
          "",
        ]
      : role.id === "shipper"
        ? ["## New pull request", "No pull request exists yet: write the title and body once, as the repository rules say.", ""]
        : []),
    "## Artifact",
    artifactPath,
    "",
    "## Finish",
    ...finish,
  ].join("\n");
}
