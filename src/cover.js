// "Front page": one image of the campaign to share. coverData is pure; drawCover
// only paints it on a 2D context. Never carries the player's name.
import { fmt, pct, has, dateLabel, sumOrNull, NOT_IN_SAVE } from "./format.js";
import { shownMeta } from "./players.js";
import { t } from "./i18n.js";

export const COVER = { w: 1200, h: 1500 };
const last = (a) => (a?.length ? a[a.length - 1] : null);

/** The headline and the fact behind it, by fixed rules: war, peace, law, debt, GDP. */
export function headline(model, names, diff) {
  const foes = (w) => w.foes.map((x) => (x.startsWith("#") ? x : names.country(x))).join(", ");
  const started = diff?.wars.started.find((w) => w.foes.length), ended = diff?.wars.ended.find((w) => w.foes.length);
  if (started) return { fact: "war", text: t("War with {foes}!", { foes: foes(started) }) };
  if (ended) return { fact: "peace", text: t("The war with {foes} is over", { foes: foes(ended) }) };
  if (diff?.laws.added.length) return { fact: "law", text: t("New law: {law}", { law: names.key(diff.laws.added[0]) }) };
  const gdp = diff?.figures.find((f) => f.key === "gdp");
  if (gdp && gdp.before > 0 && gdp.delta !== 0) {
    const x = pct(Math.abs(gdp.delta / gdp.before));
    return { fact: "gdp-change", text: gdp.delta > 0 ? t("Economy grows {x}", { x }) : t("Economy shrinks {x}", { x }) };
  }
  const now = last(model.country?.series?.gdp);
  return has(now) ? { fact: "gdp", text: t("GDP stands at £{x}", { x: fmt(now) }) } : { fact: "none", text: t("The state of the nation") };
}

export function coverData(model, names, diff = null) {
  const C = model.country ?? {}, S = C.series ?? {}, P = C.pop ?? {}, B = C.budget ?? {};
  const meta = shownMeta(model, names);
  const tag = model.tags?.[model.playerId];
  const strata = [P.population_lower_strata, P.population_middle_strata, P.population_upper_strata];
  const money = (x) => (has(x) ? "£" + fmt(x) : NOT_IN_SAVE);
  return {
    country: meta.name ?? (tag ? names.country(tag) : t("Country")),
    date: dateLabel(meta.date) ?? t("Date not in save"),
    headline: headline(model, names, diff).text,
    stats: [
      [t("GDP"), money(last(S.gdp))],
      [t("Population"), fmt(strata.every(has) ? sumOrNull(strata) : null)],
      [t("Debt"), money(B.principal)],
      [t("Literacy"), pct(last(S.literacy))],
    ],
    gdp: (S.gdp ?? []).filter(has),
  };
}

/** Words → lines no wider than `width`; a single longer word stays whole. */
export function wrapLines(measure, text, width) {
  const lines = [];
  let cur = "";
  for (const w of text.split(/\s+/)) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && measure(next) > width) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

const DISPLAY = '"Playfair Display", Georgia, serif', MONO = '"IBM Plex Mono", ui-monospace, monospace', SERIF = '"Libre Caslon Text", Georgia, serif';

export function drawCover(g, d, colours = {}) {
  const { w, h } = COVER, M = 80, W = w - 2 * M;
  const ink = "#211a12", paper = "#f3ead6", muted = "#6d6150", red = "#b8121b";
  g.fillStyle = paper; g.fillRect(0, 0, w, h);
  g.strokeStyle = ink; g.lineWidth = 6; g.strokeRect(30, 30, w - 60, h - 60);
  g.lineWidth = 2; g.strokeRect(42, 42, w - 84, h - 84);
  const measure = (s) => g.measureText(s).width;
  /** Largest size from `sizes` at which the text takes at most `max` lines that all fit. */
  const fit = (text, weight, sizes, max) => {
    for (const px of sizes) {
      g.font = `${weight} ${px}px ${DISPLAY}`;
      const lines = wrapLines(measure, text, W);
      if (lines.length <= max && lines.every((l) => measure(l) <= W)) return { px, lines };
    }
    const px = sizes.at(-1), lines = wrapLines(measure, text, W).slice(0, max);
    return { px, lines };
  };
  const line = (y, lw = 2) => { g.fillStyle = ink; g.fillRect(M, y, W, lw); };
  g.textBaseline = "alphabetic"; g.textAlign = "center";
  g.fillStyle = muted; g.font = `400 24px ${MONO}`;
  g.fillText(t("The Overseer's Gazette").toUpperCase(), w / 2, 112);
  const name = fit(d.country, 900, [104, 88, 72, 58, 46], 2);
  g.fillStyle = ink;
  let y = 130;
  for (const l of name.lines) { y += name.px; g.fillText(l, w / 2, y, W); }
  y += 34; line(y, 4); line(y + 8);
  g.font = `italic 400 30px ${SERIF}`; g.fillStyle = muted;
  g.fillText(d.date, w / 2, y + 54);
  y += 78; line(y);
  const head = fit(d.headline, 900, [92, 78, 64, 52, 42], 3);
  g.fillStyle = red; y += 30;
  for (const l of head.lines) { y += head.px * 1.08; g.fillText(l, w / 2, y, W); }
  y += 56;
  // four figures, two by two
  const cw = (W - 30) / 2, ch = 150;
  d.stats.forEach(([label, value], i) => {
    const x = M + (i % 2) * (cw + 30), cy = y + Math.floor(i / 2) * (ch + 24);
    g.lineWidth = 3; g.strokeStyle = ink; g.strokeRect(x, cy, cw, ch);
    g.textAlign = "left"; g.fillStyle = ink; g.font = `900 60px ${DISPLAY}`;
    g.fillText(value, x + 24, cy + 78, cw - 48);
    g.fillStyle = muted; g.font = `400 22px ${MONO}`;
    g.fillText(label.toUpperCase(), x + 24, cy + 122, cw - 48);
  });
  y += 2 * ch + 24 + 60;
  const bottom = h - 130, top = y + 30;
  g.fillStyle = muted; g.font = `400 22px ${MONO}`; g.textAlign = "left";
  g.fillText(t("Gross Domestic Product").toUpperCase(), M, y);
  if (d.gdp.length > 1 && bottom - top > 60) {
    const mn = Math.min(...d.gdp), mx = Math.max(...d.gdp), span = mx - mn || 1;
    const px = (i) => M + (i * W) / (d.gdp.length - 1), py = (v) => bottom - 6 - ((v - mn) / span) * (bottom - top - 12);
    g.beginPath();
    d.gdp.forEach((v, i) => (i ? g.lineTo(px(i), py(v)) : g.moveTo(px(i), py(v))));
    g.strokeStyle = colours.line ?? red; g.lineWidth = 6; g.lineJoin = "round"; g.stroke();
    g.lineTo(M + W, bottom); g.lineTo(M, bottom); g.closePath();
    g.globalAlpha = 0.1; g.fillStyle = colours.line ?? red; g.fill(); g.globalAlpha = 1;
  } else {
    g.fillText(t("History not in save."), M, y + 50);
  }
  line(bottom);
  g.textAlign = "center"; g.fillStyle = muted; g.font = `400 20px ${MONO}`;
  g.fillText("Victoria 3 Overseer · pedrogasquez.github.io/victoria3overseer", w / 2, h - 80);
}

/** File name from the country and date: letters and digits only. */
export function coverName(d) {
  const s = `${d.country} ${d.date}`.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  return `${s || "victoria-3"}-gazette.png`;
}
