const UNITS = [
  ["d", 86_400_000],
  ["h", 3_600_000],
  ["m", 60_000],
  ["s", 1000],
  ["ms", 1],
];

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) throw new RangeError("duration must be a non-negative finite number");
  let rest = Math.floor(ms);
  if (rest === 0) return "0s";
  const parts = [];
  for (const [unit, size] of UNITS) {
    const count = Math.floor(rest / size);
    if (count > 0) parts.push(`${count}${unit}`);
    rest -= count * size;
  }
  return parts.join(" ");
}
