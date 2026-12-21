// Which code table reads a binary save. Pure.
const parts = (v) => String(v ?? "").split(".").map((x) => Number.parseInt(x, 10) || 0);

/** Game versions in order: negative when a is older than b. */
export function compareVersions(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * The table for a save's version: the exact one, else the newest older one (codes are
 * mostly added over time), else the oldest newer one. Unknown version → the newest table.
 */
export function chooseTable(tables, version) {
  const sorted = [...tables].sort((a, b) => compareVersions(a.version, b.version));
  if (!version) return sorted.at(-1) ?? null;
  return sorted.find((x) => x.version === version)
    ?? sorted.filter((x) => compareVersions(x.version, version) < 0).at(-1)
    ?? sorted[0] ?? null;
}
