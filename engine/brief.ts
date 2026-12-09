import type { RoleDef } from "./profiles/schema";

export type BriefInput = {
  role: RoleDef;
  task: { key: string; title: string; description: string };
  worktree: { path: string; branch: string | null };
  artifactPath: string;
};

function fieldLine(name: string, field: { type: string; required: boolean }): string {
  return `- \`${name}\`: ${field.type}${field.required ? " (required)" : " (optional)"}`;
}

export function buildBrief({ role, task, worktree, artifactPath }: BriefInput): string {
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
  return [
    role.body,
    "",
    "## Task",
    `Key: ${task.key}`,
    `Title: ${task.title}`,
    "",
    task.description,
    "",
    "## Worktree",
    `Path: ${worktree.path}`,
    `Branch: ${worktree.branch ?? "unknown"}`,
    "",
    "## Artifact",
    artifactPath,
    "",
    "## Finish",
    ...finish,
  ].join("\n");
}
