import { buildAlerts } from "./alerts.js";
import { changeText, figureText, eventLines, rangeLabel } from "./compare.js";
import { PACT, SIDE } from "./diplo.js";
import { goodsRows, notableGoods } from "./goods.js";
import { t, msg } from "./i18n.js";
import { fmt, pct, has, fixed, sumOrNull, dateLabel, NOT_IN_SAVE, WEEKLY_NOTE } from "./format.js";
import { tidy } from "./names.js";
import { shownMeta } from "./players.js";

/** Ready-made questions: the label in the list and the text put above the brief. */
export const QUESTIONS = {
  none: { label: msg("No question"), text: null },
  advice: { label: msg("General advice"), text: msg("What are the most important things to do next in this campaign, and why?") },
  debt: { label: msg("Get out of debt"), text: msg("How do I get out of debt without hurting the economy?") },
  economy: { label: msg("Grow the economy"), text: msg("What should I build or change to grow the economy fastest?") },
  unrest: { label: msg("Calm unrest"), text: msg("How do I reduce radicals and calm the political movements?") },
  war: { label: msg("Prepare for war"), text: msg("How ready is this country for a war, and what should I prepare first?") },
  own: { label: msg("Your own question"), text: null },
};
/** The question to ask, or null. choice: a QUESTIONS key; own: the typed text. */
export function questionText(choice, own = "") {
  if (choice === "own") return own.trim() || null;
  const q = Object.hasOwn(QUESTIONS, choice ?? "") ? QUESTIONS[choice].text : null;
  return q && t(q);
}
const GROUND_RULES = msg("Below is the state of my Victoria 3 country, read from my save. Use only these figures; if something you need is missing, say what it is instead of assuming it.");

const last = (a) => (a?.length ? a[a.length - 1] : null);
const nis = (x) => (x === null || x === undefined ? NOT_IN_SAVE : x);
const flat = (obj) =>
  Object.entries(obj ?? {})
    .flatMap(([cat, vals]) => Object.entries(vals ?? {}).map(([b, v]) => ({ cat, b, v })))
    .filter((r) => has(r.v))
    .sort((a, b) => b.v - a.v);

/** Structured data per section; the Markdown and JSON renderers both read it. */
function data(model, names, key, diff) {
  const C = model.country ?? {}, B = C.budget ?? {}, P = C.pop ?? {};
  const tag = (id) => (model.tags?.[id] ? names.country(model.tags[id]) : `#${id}`);
  if (key === "overview") {
    const inc = sumOrNull(B.weeklyIncome), exp = sumOrNull(B.weeklyExpenses);
    const strata = [P.population_lower_strata, P.population_middle_strata, P.population_upper_strata];
    return {
      gdp: last(C.series?.gdp),
      weeklyIncome: inc, weeklyExpenses: exp,
      weeklyBalance: inc !== null && exp !== null ? inc - exp : null,
      weeklyNote: WEEKLY_NOTE,
      debt: B.principal ?? null, credit: B.credit ?? null,
      population: strata.every(has) ? strata.reduce((s, x) => s + x, 0) : null,
      literacy: last(C.series?.literacy),
      alerts: buildAlerts(model, names, diff).map(({ sev, title, detail }) => ({ sev, title, detail })),
      ...(diff ? {
        changes: {
          from: diff.from, to: diff.to, sameCampaignConfirmed: diff.sure,
          figures: diff.figures.map((f) => ({ name: t(f.label), before: f.before, now: f.after, change: f.delta })),
          events: eventLines(diff, model, names).map((l) => l.text),
        },
      } : {}),
    };
  }
  if (key === "economy") {
    const lab = (r) => ({ building: names.key(r.b), item: names.key(r.cat), weekly: r.v });
    return {
      topSpending: flat(B.bld?.expenses).slice(0, 10).map(lab),
      topTaxSources: flat(B.bld?.incomes).slice(0, 8).map(lab),
      taxedGoods: (C.taxedGoods ?? []).map((g) => names.key(g)),
      prices: notableGoods(goodsRows(model, names)).goods.map((g) => ({ good: g.name, price: g.price, basePrice: g.base, vsBase: g.vsBase, change: g.change })),
    };
  }
  if (key === "states") {
    const pop = (s) => sumOrNull([s.lower, s.middle, s.upper]); // null: not in save
    return [...(model.states ?? [])].sort((a, b) => (pop(b) ?? -1) - (pop(a) ?? -1)).map((s) => ({
      state: s.region ? names.state(s.region) : `State #${s.id}`,
      pops: pop(s), radicals: s.radicals, unemployed: s.unemployed,
      buildings: (model.buildings ?? []).filter((b) => b.state === s.id).length,
    }));
  }
  if (key === "politics") {
    return {
      interestGroups: [...(model.igs ?? [])].sort((a, b) => (b.clout ?? 0) - (a.clout ?? 0)).map((i) => ({
        name: names.key(i.definition), clout: i.clout, approval: i.approval, inGovernment: i.inGovernment,
      })),
      laws: (model.laws ?? []).map((l) => names.key(l)),
      movements: (model.movements ?? []).map((m) => ({ ideology: names.key(m.ideology), radicalism: m.radicalism })),
    };
  }
  if (key === "diplomacy") {
    return (model.pacts ?? []).map((p) => ({
      action: PACT[p.action] ? t(PACT[p.action]) : names.key(p.action),
      from: tag(p.first), to: tag(p.second), since: p.start ?? null,
    }));
  }
  if (key === "wars") {
    return (model.wars ?? []).map((w) => (w.sides ?? []).map((s) => ({
      country: tag(s.country), you: s.country === model.playerId, side: SIDE[s.side] ? t(SIDE[s.side]) : null, warSupport: s.warSupport ?? null,
    })));
  }
  return null;
}

function markdown(model, names, sel, d, question, diff) {
  const o = question ? [`**${t("Question")}:** ${question}`, "", t(GROUND_RULES), ""] : [];
  const gov = model.country?.government ? names.key(model.country.government) : null;
  const meta = shownMeta(model, names);
  const bits = [dateLabel(meta.date) ?? NOT_IN_SAVE];
  o.push(`# ${meta.name ?? t("Victoria 3 save")} — ${bits[0]} (Victoria 3 ${nis(meta.version)})`);
  o.push(`${t("Government")}: ${gov ?? NOT_IN_SAVE}${meta.rank ? " · " + t(tidy(meta.rank)) : ""}`, "");
  if (sel.overview) {
    const v = d.overview;
    o.push(`## ${t("Overview")}`, `- ${t("GDP")}: ${fmt(v.gdp)}`,
      `- ${t("Weekly: income {inc}, expenses {exp}, balance {bal} (income and expenses are {note})", { inc: fmt(v.weeklyIncome), exp: fmt(v.weeklyExpenses), bal: fmt(v.weeklyBalance), note: v.weeklyNote })}`,
      `- ${t("Debt: {debt} of {credit} credit", { debt: fmt(v.debt), credit: fmt(v.credit) })}`,
      `- ${t("Population: {pop} (literacy {lit})", { pop: fmt(v.population), lit: pct(v.literacy) })}`, "", `### ${t("Alerts")}`,
      ...v.alerts.map((a) => `- **${a.title}**: ${a.detail}`), "");
    if (diff) {
      o.push(`### ${t("Since last save")} (${rangeLabel(diff)})`,
        ...(diff.sure ? [] : [`- ${t("The save does not name its campaign: two campaigns with the same country could be mixed up.")}`]),
        ...diff.figures.filter((f) => f.delta !== 0).map((f) => `- ${t(f.label)}: ${figureText(f, f.before)} → ${figureText(f, f.after)} (${changeText(f)})`),
        ...v.changes.events.map((x) => `- ${x}`), "");
    }
  }
  if (sel.economy) {
    const v = d.economy;
    const row = (r) => `- ${r.building} (${r.item}): ${fmt(r.weekly)}`;
    const sign = (x) => `${x >= 0 ? "+" : ""}${pct(x)}`;
    const { byBase } = notableGoods(goodsRows(model, names));
    o.push(`## ${t("Economy")}`, `### ${t("Top state spending (weekly)")}`, ...v.topSpending.map(row),
      `### ${t("Top tax sources (weekly)")}`, ...v.topTaxSources.map(row),
      `- ${t("Taxed goods:")} ${v.taxedGoods.join(", ") || t("none")}`);
    if (v.prices.length) {
      o.push(`### ${byBase ? t("Goods furthest from their base price") : t("Goods whose price changed most")}`,
        ...v.prices.map((g) => `- ${g.good}: ${fixed(g.price, 1)}${byBase ? ` (${t("{x} against base", { x: sign(g.vsBase) })})` : ` (${sign(g.change)})`}`));
    }
    o.push("");
  }
  if (sel.states) {
    o.push(`## ${t("States")}`, `| ${[t("State"), t("Pops"), t("Radicals"), t("Unemployed"), t("Buildings")].join(" | ")} |`, "|---|---|---|---|---|",
      ...d.states.map((s) => `| ${s.state} | ${fmt(s.pops)} | ${fmt(s.radicals)} | ${fmt(s.unemployed)} | ${s.buildings} |`), "");
  }
  if (sel.politics) {
    const v = d.politics;
    o.push(`## ${t("Politics")}`, `### ${t("Interest groups")}`,
      ...v.interestGroups.map((i) => `- ${i.name}: ${t("clout {x}, approval {y}", { x: pct(i.clout), y: nis(i.approval) })}${i.inGovernment ? ` ${t("(in government)")}` : ""}`),
      `### ${t("Laws")}`, `- ${v.laws.join(", ") || t("none")}`, `### ${t("Movements")}`,
      ...v.movements.map((m) => `- ${t("{movement}: radicalism {x}", { movement: m.ideology, x: pct(m.radicalism) })}`), "");
  }
  if (sel.diplomacy) {
    o.push(`## ${t("Diplomacy")}`, ...d.diplomacy.map((p) => `- ${t("{action}: {from} → {to} since {since}", { ...p, since: p.since ?? NOT_IN_SAVE })}`),
      `### ${t("Wars")}`, ...(d.wars.length ? d.wars.map((w) => `- ${w.map((s) => `${s.country}${s.you ? ` ${t("(you)")}` : ""} [${s.side ?? NOT_IN_SAVE}, ${t("war support {x}", { x: fmt(s.warSupport) })}]`).join(", ")}`) : [`- ${t("none")}`]), "");
  }
  return o.join("\n");
}

/**
 * Status brief for pasting into an AI chat.
 * @param sections {overview,economy,states,politics,diplomacy} booleans
 * @param format "md" | "json" (json: header + only the selected sections, structured)
 * @param extra {question: string|null, diff: compareSnapshots() result|null}
 */
export function brief(model, names, sections = {}, format = "md", { question = null, diff = null } = {}) {
  const keys = ["overview", "economy", "states", "politics", "diplomacy"].filter((k) => sections[k]);
  const d = {};
  for (const k of keys) d[k] = data(model, names, k, diff);
  if (sections.diplomacy) d.wars = data(model, names, "wars");
  if (format === "json") {
    const meta = shownMeta(model, names);
    return JSON.stringify({
      ...(question ? { question, instructions: t(GROUND_RULES) } : {}),
      name: meta.name ?? null, date: meta.date ?? null, version: meta.version ?? null,
      government: model.country?.government ? names.key(model.country.government) : null,
      ...d,
    }, null, 2);
  }
  return markdown(model, names, sections, d, question, diff);
}
