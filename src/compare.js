// What changed between two snapshots of one country (snapshot.js). Pure.
import { has, dateLabel, fmt, pct, signed, fixed } from "./format.js";
import { dateOrder } from "./snapshot.js";
import { isPrivate } from "./alerts.js";
import { t, msg } from "./i18n.js";

/** The compared figures; good: which direction is good news (0: neither). */
export const FIGURES = [
  { key: "gdp", label: msg("GDP"), good: 1 },
  { key: "balance", label: msg("Weekly balance"), good: 1 },
  { key: "debt", label: msg("Debt"), good: -1 },
  { key: "population", label: msg("Population"), good: 1 },
  { key: "radicals", label: msg("Radicals"), good: -1 },
  { key: "loyalists", label: msg("Loyalists"), good: 1 },
  { key: "unemployed", label: msg("Unemployed"), good: -1 },
  { key: "prestige", label: msg("Prestige"), good: 1 },
  { key: "literacy", label: msg("Literacy"), good: 1, share: true },
  { key: "levels", label: msg("Building levels"), good: 0 },
];

/** May `before` be compared with `now`? null, or why not: "country" | "campaign" | "date". */
export function whyNot(before, now) {
  if (before.tag !== now.tag) return "country";
  if ((before.playthrough ?? null) !== (now.playthrough ?? null)) return "campaign";
  if (!(dateOrder(before.date) < dateOrder(now.date))) return "date";
  return null;
}

/**
 * → {from, to, sure, figures: [{key, label, good, share, before, after, delta}], laws: {added, removed},
 *    wars: {started, ended}, buildings: {toLoss, toProfit: [{state, b, before, after}]}} or null when
 * the two may not be compared. sure: the save names its campaign, so both are certainly the same one.
 * A figure missing from either save is left out; its change is never guessed.
 */
export function compareSnapshots(before, now) {
  if (!before || !now || whyNot(before, now)) return null;
  const figures = FIGURES.map((f) => ({ ...f, before: before.n[f.key], after: now.n[f.key] }))
    .filter((f) => has(f.before) && has(f.after))
    .map((f) => ({ ...f, delta: f.after - f.before }));
  const minus = (a, b) => a.filter((x) => !b.includes(x));
  const warIds = (s) => s.wars.map((w) => w.id);
  const toLoss = [], toProfit = [];
  for (const [k, [, after]] of Object.entries(now.buildings)) {
    const was = before.buildings[k]?.[1];
    const i = k.indexOf("|"), b = k.slice(i + 1);
    if (!has(was) || !has(after) || !isPrivate(b)) continue;
    const row = { state: Number(k.slice(0, i)), b, before: was, after };
    if (was >= 0 && after < 0) toLoss.push(row);
    else if (was < 0 && after >= 0) toProfit.push(row);
  }
  toLoss.sort((a, b) => a.after - b.after);
  toProfit.sort((a, b) => b.after - a.after);
  return {
    from: before.date, to: now.date, sure: now.playthrough !== null, figures,
    laws: { added: minus(now.laws, before.laws), removed: minus(before.laws, now.laws) },
    wars: {
      started: now.wars.filter((w) => !warIds(before).includes(w.id)),
      ended: before.wars.filter((w) => !warIds(now).includes(w.id)),
    },
    buildings: { toLoss, toProfit },
  };
}

/** "+1.2M (+2.0%)"; literacy in points; no percentage of a zero or negative base; "0" for no change. */
export function changeText(f) {
  if (f.delta === 0) return "0";
  if (f.share) return t("{x} points", { x: (f.delta > 0 ? "+" : "") + fixed(f.delta * 100, 1) });
  const rel = f.before > 0 && f.key !== "balance" ? ` (${f.delta > 0 ? "+" : ""}${pct(f.delta / f.before)})` : "";
  return signed(f.delta) + rel;
}
export const figureText = (f, x) => (f.share ? pct(x) : fmt(x));

/** The non-numeric changes as plain sentences: [{kind, text, state?}]. */
export function eventLines(diff, model, names) {
  const foes = (w) => w.foes.map((x) => (x.startsWith("#") ? x : names.country(x))).join(", ") || t("unknown opponents");
  const where = (id) => {
    const s = (model.states ?? []).find((x) => x.id === id);
    return s?.region ? names.state(s.region) : `${t("State")} #${id}`;
  };
  const place = (r) => ({ building: names.key(r.b), state: where(r.state), profit: fmt(r.after) });
  return [
    ...diff.wars.started.map((w) => ({ kind: "war", text: t("War began against {foes}", { foes: foes(w) }) })),
    ...diff.wars.ended.map((w) => ({ kind: "peace", text: t("War ended against {foes}", { foes: foes(w) }) })),
    ...diff.laws.added.map((l) => ({ kind: "law", text: t("Law now in force: {law}", { law: names.key(l) }) })),
    ...diff.laws.removed.map((l) => ({ kind: "law", text: t("Law no longer in force: {law}", { law: names.key(l) }) })),
    ...diff.buildings.toLoss.map((r) => ({ kind: "loss", state: r.state, text: t("{building} in {state} now loses money ({profit} a week)", place(r)) })),
    ...diff.buildings.toProfit.map((r) => ({ kind: "profit", state: r.state, text: t("{building} in {state} stopped losing money ({profit} a week)", place(r)) })),
  ];
}

export const rangeLabel = (diff) => `${dateLabel(diff.from)} → ${dateLabel(diff.to)}`;
