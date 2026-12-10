function roundCents(value) {
  return Number(value.toFixed(2));
}

export function legacyReport(rows) {
  const lines = rows.map((row) => `${row.name}: ${roundCents(row.amount).toFixed(2)}`);
  return lines.join("\n");
}
