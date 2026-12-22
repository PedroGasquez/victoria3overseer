// View addressing, pure (unit-tested): #overview … #map, and which view to open on load.
export const VIEW_KEYS = ["overview", "economy", "states", "politics", "diplomacy", "brief", "map"];

/** "#economy" (also "economy", "#Economy?x") → 1-based view index, or null. */
export function viewFromHash(hash) {
  const k = String(hash ?? "").replace(/^#/, "").split(/[?&/]/)[0].toLowerCase();
  const i = VIEW_KEYS.indexOf(k);
  return i < 0 ? null : i + 1;
}

/** 1-based view index → "#key" ("" when out of range). */
export const hashForView = (i) => (VIEW_KEYS[i - 1] ? "#" + VIEW_KEYS[i - 1] : "");

/** A stored key ("map") → view index, or null. */
export const viewFromKey = (k) => viewFromHash(typeof k === "string" ? k : "");

/** Which view to open: the hash, else the remembered key, else Overview (1). */
export function pickView({ hash, remembered } = {}) {
  return viewFromHash(hash) ?? viewFromKey(remembered) ?? 1;
}

/** "#match" → {shared: null} (the organiser's page); "#match=…" → {shared: "…"} (a match in the link); else null. */
export function matchFromHash(hash) {
  const m = /^#match(?:=(.*))?$/s.exec(String(hash ?? ""));
  return m ? { shared: m[1] ?? null } : null;
}

/** "#live=<id>" (players) or "#live=<id>.<key>" (the organizer's secret link) → {id, key|null}; else null. */
export function liveFromHash(hash) {
  const m = /^#live=([^.]*)(?:\.(.*))?$/s.exec(String(hash ?? ""));
  return m ? { id: m[1], key: m[2] || null } : null;
}
