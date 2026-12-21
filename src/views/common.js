// Shared pieces for the view renderers (ported from proto/template.html).
import { fmt, pct, has, fixed, signed, sumOrNull, dateLabel, NOT_IN_SAVE, WEEKLY_NOTE } from "../format.js";
import { t, tn, msg } from "../i18n.js";
/** A state's population, or null when the save has no pop counts for it. */
export const statePop = (s) => sumOrNull([s.lower, s.middle, s.upper]);
import { tidy } from "../names.js";
import { shownMeta } from "../players.js";

export { t, tn, msg, fixed, signed };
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

export const bar = (f, c = "") =>
  `<div class="bar ${c}"><i style="width:${has(f) ? Math.max(0, Math.min(1, f)) * 100 : 0}%"></i></div>`;

/** Area sparkline from a series; a short note when the save keeps fewer than two samples. */
export function spark(vals, w = 640, h = 170, color = "var(--c1)") {
  const v = (vals ?? []).filter(has);
  if (v.length < 2) return `<div class="note" style="margin:0">${t("History not in save.")}</div>`;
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

/** Player states with population (null when not in save) and their buildings, most populous first. */
export function playerStates(model) {
  const blds = model.buildings ?? [];
  return (model.states ?? [])
    .map((s) => ({ ...s, pop: statePop(s), blds: blds.filter((b) => b.state === s.id) }))
    .sort((a, b) => (b.pop ?? -1) - (a.pop ?? -1));
}

export const stateName = (model, N, id) => {
  const s = (model.states ?? []).find((x) => x.id === id);
  return s?.region ? N.state(s.region) : `${t("State")} #${esc(id)}`;
};

export const igsByClout = (model) => [...(model.igs ?? [])].sort((a, b) => (b.clout ?? 0) - (a.clout ?? 0));

export const playerTag = (model) => model.tags?.[model.playerId] ?? null;
/** Country id → display name (tag via Names), `#id` when the tag is unknown. */
/** Country id → HTML-escaped display name (raw Names in: the tag comes from the save). */
export const countryName = (model, names, id) => esc(model.tags?.[id] ? names.country(model.tags[id]) : `#${id}`);

// Vic3 named colours used in flag definitions (common/named_colors), approximated
// in the page's palette. The two test saves use red, blue, white and yellow; the
// rest are the other common flag colour names (both "red_dark" and "dark_red" forms).
const NAMED = {
  red: "#b8121b", red_dark: "#7a1015", dark_red: "#7a1015", red_light: "#d9504f",
  orange: "#d9731f", yellow: "#d9a520", gold: "#d9a520", yellow_light: "#e8c860",
  blue: "#1f3f8f", blue_dark: "#14285c", dark_blue: "#14285c", blue_light: "#5a8fd0", light_blue: "#5a8fd0",
  green: "#2f6b3a", green_dark: "#1d4526", dark_green: "#1d4526", green_light: "#5d9a4f", light_green: "#5d9a4f",
  white: "#f7f3e8", black: "#1a1611", grey: "#7d7a72", gray: "#7d7a72",
  grey_light: "#b5b1a8", light_grey: "#b5b1a8", grey_dark: "#4a4741", dark_grey: "#4a4741",
  brown: "#6b4325", brown_light: "#9a6b3f", purple: "#5c2d7a", purple_dark: "#3d1d52",
  pink: "#d77a9a", teal: "#2a7f7a", beige: "#d8c8a0",
};

/** h, s, v in 0..1 → [r, g, b] in 0..255. */
function hsvToRgb(h, s, v) {
  const i = Math.floor((((h % 1) + 1) % 1) * 6), f = (((h % 1) + 1) % 1) * 6 - i;
  const p = v * (1 - s), q = v * (1 - f * s), t = v * (1 - (1 - f) * s);
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return [r, g, b].map((x) => Math.round(x * 255));
}

/** Flag colour from the save (named colour, [r,g,b], {rgb:[…]}, {hsv:[…]} or {hsv360:[…]}) → CSS colour, or null. */
export function flagColor(c) {
  if (typeof c === "string") return NAMED[c.toLowerCase()] ?? null;
  const hsv = Array.isArray(c?.hsv) ? c.hsv : null, hsv360 = Array.isArray(c?.hsv360) ? c.hsv360 : null;
  if (hsv && hsv.length >= 3 && hsv.slice(0, 3).every(has)) return `rgb(${hsvToRgb(hsv[0], hsv[1], hsv[2]).join(",")})`;
  if (hsv360 && hsv360.length >= 3 && hsv360.slice(0, 3).every(has)) {
    return `rgb(${hsvToRgb(hsv360[0] / 360, hsv360[1] / 100, hsv360[2] / 100).join(",")})`;
  }
  const rgb = Array.isArray(c) ? c : Array.isArray(c?.rgb) ? c.rgb : null;
  if (rgb && rgb.length >= 3 && rgb.slice(0, 3).every(has)) {
    const unit = rgb.slice(0, 3).every((x) => x <= 1);
    return `rgb(${rgb.slice(0, 3).map((x) => Math.round(unit ? x * 255 : x)).join(",")})`;
  }
  return null;
}

/** Header text and flag colours. Plain strings (set via textContent), not HTML. */
export function masthead(model, names) {
  const tag = playerTag(model);
  const meta = shownMeta(model, names);
  const gov = model.country?.government ? names.key(model.country.government) : null;
  const parts = [dateLabel(meta.date) ?? t("Date not in save"), gov, meta.rank ? t(tidy(meta.rank)) : null].filter(Boolean);
  // Header flag: stripes (f1), middle band (f2, the main colour), emblem box (f3).
  const cols = [...new Set((meta.flagColors ?? []).map(flagColor).filter(Boolean))];
  const f1 = cols[1] ?? cols[0] ?? "var(--ink)";
  return {
    title: meta.name ?? (tag ? names.country(tag) : `${t("Country")} #${model.playerId}`),
    dateline: parts.join(" · "),
    version: meta.version ?? null, // null → the kicker leaves out "v…"
    flag: [f1, cols.length > 1 ? cols[0] : "var(--paper)", cols[2] ?? f1],
  };
}
