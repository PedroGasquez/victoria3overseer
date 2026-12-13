// Shared pieces for the six view renderers (ported from proto/template.html).
import { fmt, pct, has, sumOrNull, dateLabel, NOT_IN_SAVE, WEEKLY_NOTE } from "../format.js";
import { tidy } from "../names.js";

export { fmt, pct, has, sumOrNull, dateLabel, NOT_IN_SAVE, WEEKLY_NOTE };

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);

/** Names with HTML-escaped output, for direct use in templates. */
export function escNames(n) {
  return {
    key: (k) => esc(n.key(k)),
    country: (t) => esc(n.country(t)),
    state: (r) => esc(n.state(r)),
    good: (i) => esc(n.good(i)),
    goodBase: (i) => n.goodBase(i),
  };
}

/** a / b when both are numbers and b ≠ 0, else null (never NaN/Infinity). */
export const ratio = (a, b) => (has(a) && has(b) && b !== 0 ? a / b : null);
export const last = (a) => (a?.length ? a[a.length - 1] : null);
/** "£" + amount, or "not in save" (no currency sign before a gap). */
export const money = (x) => (has(x) ? "£" + fmt(x) : NOT_IN_SAVE);
export const signed = (x, d = 0) => (has(x) ? (x > 0 ? "+" : "") + fmt(x, d) : NOT_IN_SAVE);

export const bar = (f, c = "") =>
  `<div class="bar ${c}"><i style="width:${has(f) ? Math.max(0, Math.min(1, f)) * 100 : 0}%"></i></div>`;

/** Area sparkline from a series; a short note when the save keeps fewer than two samples. */
export function spark(vals, w = 640, h = 170, color = "var(--c1)") {
  const v = (vals ?? []).filter(has);
  if (v.length < 2) return `<div class="note" style="margin:0">History ${NOT_IN_SAVE}.</div>`;
  let mn = Math.min(...v) * 0.97, mx = Math.max(...v) * 1.01;
  if (mx === mn) { mn -= 1; mx += 1; }
  const n = v.length;
  const x = (i) => 30 + (i * (w - 40)) / (n - 1), y = (q) => h - 20 - ((q - mn) / (mx - mn)) * (h - 34);
  const d = v.map((q, i) => (i ? "L" : "M") + x(i).toFixed(1) + "," + y(q).toFixed(1)).join("");
  const ticks = [mn, (mn + mx) / 2, mx]
    .map((q) => `<line x1="30" x2="${w - 10}" y1="${y(q)}" y2="${y(q)}" stroke="rgba(0,0,0,.12)"/><text x="0" y="${y(q) + 3}">${fmt(q)}</text>`)
    .join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%">${ticks}<path d="${d} L${x(n - 1)},${h - 20} L${x(0)},${h - 20}Z" fill="${color}" opacity=".08"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2.2"/><circle cx="${x(n - 1)}" cy="${y(v[n - 1])}" r="4" fill="${color}"/></svg>`;
}

/** Player states with population and their buildings, most populous first. */
export function playerStates(model) {
  const blds = model.buildings ?? [];
  return (model.states ?? [])
    .map((s) => ({ ...s, pop: s.lower + s.middle + s.upper, blds: blds.filter((b) => b.state === s.id) }))
    .sort((a, b) => b.pop - a.pop);
}

export const stateName = (model, N, id) => {
  const s = (model.states ?? []).find((x) => x.id === id);
  return s?.region ? N.state(s.region) : `State #${esc(id)}`;
};

export const igsByClout = (model) => [...(model.igs ?? [])].sort((a, b) => (b.clout ?? 0) - (a.clout ?? 0));

export const playerTag = (model) => model.tags?.[model.playerId] ?? null;
/** Country id → display name (tag via Names), `#id` when the tag is unknown. */
export const countryName = (model, N, id) => (model.tags?.[id] ? N.country(model.tags[id]) : `#${esc(id)}`);

// Vic3 named colours used in flag definitions (common/named_colors), approximated.
const NAMED = {
  red: "#b8121b", dark_red: "#7a1015", yellow: "#d9a520", gold: "#d9a520", orange: "#d9731f",
  blue: "#1f3f8f", dark_blue: "#14285c", light_blue: "#5a8fd0", green: "#2f6b3a", dark_green: "#1d4526",
  white: "#f7f3e8", black: "#1a1611", grey: "#7d7a72", gray: "#7d7a72", brown: "#6b4325", purple: "#5c2d7a",
};

/** Flag colour from the save (named colour, [r,g,b] or {rgb:[…]}) → CSS colour, or null. */
export function flagColor(c) {
  if (typeof c === "string") return NAMED[c.toLowerCase()] ?? null;
  const rgb = Array.isArray(c) ? c : Array.isArray(c?.rgb) ? c.rgb : null;
  if (rgb && rgb.length >= 3 && rgb.slice(0, 3).every(has)) {
    const unit = rgb.slice(0, 3).every((x) => x <= 1);
    return `rgb(${rgb.slice(0, 3).map((x) => Math.round(unit ? x * 255 : x)).join(",")})`;
  }
  return null;
}

/** Header text and flag colours. Plain strings (set via textContent), not HTML. */
export function masthead(model, names) {
  const meta = model.meta ?? {};
  const tag = playerTag(model);
  const gov = model.country?.government ? names.key(model.country.government) : null;
  const parts = [dateLabel(meta.date) ?? `Date ${NOT_IN_SAVE}`, gov, meta.rank ? tidy(meta.rank) : null].filter(Boolean);
  const [c1, c2] = meta.flagColors ?? [];
  return {
    title: meta.name ?? (tag ? names.country(tag) : `Country #${model.playerId}`),
    dateline: parts.join(" · "),
    version: meta.version ?? null, // null → the kicker leaves out "v…"
    flag: [flagColor(c1) ?? "var(--ink)", flagColor(c2) ?? "var(--paper)"],
  };
}
