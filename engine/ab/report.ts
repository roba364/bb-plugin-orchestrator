import type { Selection } from "./select";

function cell(value: number | null, digits: number): string {
  return value === null ? "unknown" : value.toFixed(digits);
}

export function renderTable(selections: Selection[]): string {
  const lines: string[] = [];
  for (const selection of selections) {
    lines.push(`## ${selection.role}`, "");
    lines.push(
      `Status: ${selection.status}; chosen: ${selection.chosen ?? "none"}; winner: ${selection.winner ? "yes" : "no"}. ${selection.reason}`,
      "",
      "| candidate | n | accepted | interventions | reworks (mean) | time s (mean) | cost USD (mean) | state |",
      "| --- | --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const row of selection.rows) {
      lines.push(
        `| ${row.candidate} | ${row.n} | ${row.accepted} | ${row.interventions} | ${cell(row.rework, 2)} | ${cell(row.time_ms / 1000, 1)} | ${cell(row.cost_usd, 4)} | ${row.state} |`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}
