// A multiplayer match being organised: its data, the link that carries it and the
// invitation text. Pure (no DOM, no storage), unit-tested.
import { deflateSync, inflateSync, strToU8, strFromU8 } from "fflate";
import { t, msg, locale } from "./i18n.js";

export const MAX = { name: 80, version: 20, mods: 300, rules: 2000, player: 40, country: 60, rows: 60, link: 40000 };
/** Discord's limit for one message. */
export const DISCORD_MAX = 2000;

/** Suggestions for the country field; any other name can be typed. */
export const COUNTRIES = [
  msg("Argentina"), msg("Austria"), msg("Belgium"), msg("Brazil"), msg("Chile"), msg("Denmark"), msg("Egypt"),
  msg("Ethiopia"), msg("France"), msg("Great Britain"), msg("Great Qing"), msg("Greece"), msg("Japan"), msg("Mexico"),
  msg("Netherlands"), msg("Ottoman Empire"), msg("Persia"), msg("Portugal"), msg("Prussia"), msg("Russia"),
  msg("Sardinia-Piedmont"), msg("Siam"), msg("Spain"), msg("Sweden"), msg("United States"),
];

const text = (x, max) => (typeof x === "string" ? x.slice(0, max) : "");
const line = (x, max) => text(x, max).replace(/\s+/g, " ");
export const newRow = () => ({ player: "", country: "", sure: false });
export const newMatch = () => ({ name: "", date: "", time: "", version: "", mods: "", rules: "", rows: [newRow(), newRow(), newRow(), newRow()] });

/** Anything (storage, a link) → a match with every field present, typed and within MAX. */
export function cleanMatch(x) {
  const m = x && typeof x === "object" ? x : {};
  return {
    name: line(m.name, MAX.name),
    date: /^\d{4}-\d\d-\d\d$/.test(m.date) ? m.date : "",
    time: /^\d\d:\d\d$/.test(m.time) ? m.time : "",
    version: line(m.version, MAX.version), mods: line(m.mods, MAX.mods), rules: text(m.rules, MAX.rules),
    rows: (Array.isArray(m.rows) ? m.rows : []).slice(0, MAX.rows)
      .map((r) => ({ player: line(r?.player, MAX.player), country: line(r?.country, MAX.country), sure: r?.sure === true })),
  };
}

/** Nothing worth keeping was typed. */
export const isBlank = (m) => !["name", "date", "time", "version", "mods", "rules"].some((k) => m[k].trim())
  && !m.rows.some((r) => r.player.trim() || r.country.trim());

/** Start in this computer's time zone, or null while the day or the hour is missing. */
export function startOf(m) {
  if (!m.date || !m.time) return null;
  const d = new Date(`${m.date}T${m.time}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Sunday, December 27 at 08:00 PM GMT-3", in the reader's time zone. */
export function whenText(m) {
  const d = startOf(m);
  if (!d) return t("Date to be decided");
  return d.toLocaleString(locale(), { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
}

/** Rows that count: with a country or a player. */
const used = (m) => m.rows.filter((r) => r.country.trim() || r.player.trim());
/** {total, taken, free}: countries in the match, with and without a player. */
export function counts(m) {
  const rows = used(m), taken = rows.filter((r) => r.player.trim()).length;
  return { total: rows.length, taken, free: rows.length - taken };
}

const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
/** Countries named in more than one row (case and accents ignored), as first typed. */
export function repeated(m) {
  const seen = new Map();
  for (const r of m.rows) {
    const k = plain(r.country);
    if (k) seen.set(k, { name: seen.get(k)?.name ?? r.country.trim(), n: (seen.get(k)?.n ?? 0) + 1 });
  }
  return [...seen.values()].filter((x) => x.n > 1).map((x) => x.name);
}
export const isRepeated = (m, row) => repeated(m).some((c) => plain(c) === plain(row.country));

/** "Confirmed" | "Maybe" | "Free". */
export const statusText = (r) => (!r.player.trim() ? t("Free") : r.sure ? t("Confirmed") : t("Maybe"));

/** The invitation to paste in Discord. link: where players pick a country. stamp: write the start as Discord's own time mark (each reader sees their time). */
export function inviteText(m, { stamp = true, link = null } = {}) {
  const d = startOf(m);
  const head = [
    `**${m.name.trim() || t("Victoria 3 match")}**`,
    d && stamp ? `<t:${Math.floor(d.getTime() / 1000)}:F>` : whenText(m),
    [m.version.trim() && t("Version {v}", { v: m.version.trim() }), m.mods.trim()].filter(Boolean).join(" · "),
  ].filter(Boolean);
  const list = used(m).map((r) => {
    const who = r.player.trim();
    return `${r.country.trim() || t("Country to be decided")}: ${who ? who + (r.sure ? "" : ` (${t("maybe")})`) : `**${t("FREE")}**`}`;
  });
  const parts = [head.join("\n")];
  if (list.length) parts.push(list.join("\n"));
  if (m.rules.trim()) parts.push(`${t("Rules")}:\n${m.rules.trim()}`);
  if (link) parts.push(`${t("Pick your country here:")} ${link}`);
  return parts.join("\n\n");
}

// ---------- link ----------
// base64url(deflate(JSON [1, name, start in minutes since 1970 UTC or null, version, mods, rules, [[player, country, sure 0|1], …]]))
const two = (n) => String(n).padStart(2, "0");

/** Minutes since 1970 UTC → {date, time} in this computer's time zone ("" when there is no start). */
export function startFields(minutes) {
  const d = Number.isFinite(minutes) ? new Date(minutes * 60000) : null;
  if (!d || Number.isNaN(d.getTime())) return { date: "", time: "" };
  return { date: `${String(d.getFullYear()).padStart(4, "0")}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, time: `${two(d.getHours())}:${two(d.getMinutes())}` };
}
/** The reverse, or null. */
export const startMinutes = (m) => { const d = startOf(m); return d ? Math.round(d.getTime() / 60000) : null; };
export const usedRows = used;

export function encodeMatch(m) {
  const data = [1, m.name.trim(), startMinutes(m), m.version.trim(), m.mods.trim(), m.rules.trim(),
    used(m).map((r) => [r.player.trim(), r.country.trim(), r.sure ? 1 : 0])];
  const bytes = deflateSync(strToU8(JSON.stringify(data)), { level: 9 });
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** → the match (its start in this computer's time zone), or null when the link is damaged. */
export function decodeMatch(s) {
  if (typeof s !== "string" || !s || s.length > MAX.link || !/^[\w-]+$/.test(s)) return null;
  try {
    const bytes = Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const data = JSON.parse(strFromU8(inflateSync(bytes)));
    if (!Array.isArray(data) || data[0] !== 1 || !Array.isArray(data[6])) return null;
    const [, name, start, version, mods, rules, rows] = data;
    return cleanMatch({
      name, version, mods, rules, ...startFields(start),
      rows: rows.map((r) => ({ player: r?.[0], country: r?.[1], sure: r?.[2] === 1 })),
    });
  } catch {
    return null;
  }
}
