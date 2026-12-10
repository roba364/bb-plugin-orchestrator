export const CARD_METRICS = [
  "reworkShare",
  "rejectedReports",
  "backEdgeThreads",
  "rejectedTransitions",
  "stepsWithoutReportShare",
  "computeMsMean",
  "timeToMerge",
] as const;

export type CardMetric = (typeof CARD_METRICS)[number];

export type TargetMetric = { role: string | null; metric: CardMetric };

export type CardFields = {
  title: string;
  observation: string;
  cause: string;
  alternatives: string[];
  change: string;
  baseline: string;
  targetMetric: TargetMetric;
  qualityGuard: string;
  controlExample: string;
  nextComparable: string;
};

export type RawCard = Partial<Record<keyof CardFields, unknown>>;

const KEY_PATTERN = /^[a-z0-9._:/-]{1,80}$/;
const TEXT_FIELDS = ["title", "observation", "cause", "change", "baseline", "qualityGuard", "controlExample", "nextComparable"] as const;

export function normalizeKey(raw: string): { ok: true; key: string } | { ok: false; message: string } {
  const key = raw.trim().toLowerCase();
  if (!KEY_PATTERN.test(key)) {
    return { ok: false, message: "dedupKey must be 1-80 characters of a-z, 0-9 and . _ : / - (format <role>:<mechanism>)" };
  }
  return { ok: true, key };
}

export function validateFields(raw: RawCard): { ok: true; fields: CardFields } | { ok: false; message: string } {
  const texts = {} as Record<(typeof TEXT_FIELDS)[number], string>;
  for (const name of TEXT_FIELDS) {
    const value = raw[name];
    if (typeof value !== "string" || value.trim() === "") return { ok: false, message: `${name} is required and must not be empty` };
    texts[name] = value.trim();
  }
  if (/\r|\n/.test(texts.change)) {
    return { ok: false, message: "change must be one variable in one line; split several changes into several cards" };
  }
  const alternatives = Array.isArray(raw.alternatives)
    ? raw.alternatives.filter((entry): entry is string => typeof entry === "string" && entry.trim() !== "").map((entry) => entry.trim())
    : [];
  if (alternatives.length === 0) return { ok: false, message: "alternatives needs at least one other explanation" };
  const target = raw.targetMetric as { role?: unknown; metric?: unknown } | undefined;
  if (!target || typeof target !== "object" || !(CARD_METRICS as readonly unknown[]).includes(target.metric)) {
    return { ok: false, message: `targetMetric is required: { metric: ${CARD_METRICS.join(" | ")}, role }` };
  }
  const role = typeof target.role === "string" && target.role.trim() !== "" ? target.role.trim() : null;
  if (target.metric !== "timeToMerge" && role === null) return { ok: false, message: "targetMetric.role is required for a role metric" };
  return { ok: true, fields: { ...texts, alternatives, targetMetric: { role, metric: target.metric as CardMetric } } };
}

export function dedupMarker(key: string): string {
  return `Dedup key: \`${key}\``;
}

export function renderCard(input: { fields: CardFields; dedupKey: string; runId: string; stepId: string | null; profileVersion: string }): string {
  const { fields } = input;
  const target = fields.targetMetric.role ? `${fields.targetMetric.role} · ${fields.targetMetric.metric}` : fields.targetMetric.metric;
  return [
    `**Observation**\n${fields.observation}`,
    `**Presumed cause**\n${fields.cause}`,
    `**Alternatives**\n${fields.alternatives.map((entry) => `- ${entry}`).join("\n")}`,
    `**Change (one variable)**\n${fields.change}`,
    `**Baseline**\n${fields.baseline}`,
    `**Target metric**\n${target}`,
    `**Quality guard**\n${fields.qualityGuard}`,
    `**Control example**\n${fields.controlExample}`,
    `**Next comparable run**\n${fields.nextComparable}`,
    [
      `Source run: \`${input.runId}\`${input.stepId ? ` · step \`${input.stepId}\`` : ""}`,
      `Profile version: \`${input.profileVersion}\``,
      dedupMarker(input.dedupKey),
    ].join("\n"),
  ].join("\n\n");
}
