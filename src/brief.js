import { buildAlerts } from "./alerts.js";
import { fmt, pct, has, sumOrNull, dateLabel, NOT_IN_SAVE, WEEKLY_NOTE } from "./format.js";
import { tidy } from "./names.js";
import { shownMeta } from "./players.js";

const PACT = {
  puppet: "Puppet", colony: "Colony", rivalry: "Rivalry", embargo: "Embargo",
  increase_relations: "Improving relations", damage_relations: "Damaging relations",
  da_overlord_grant_investment_rights: "Investment rights",
};

const last = (a) => (a?.length ? a[a.length - 1] : null);
const nis = (x) => (x === null || x === undefined ? NOT_IN_SAVE : x);
const flat = (obj) =>
  Object.entries(obj ?? {})
    .flatMap(([cat, vals]) => Object.entries(vals ?? {}).map(([b, v]) => ({ cat, b, v })))
    .filter((r) => has(r.v))
    .sort((a, b) => b.v - a.v);

/** Structured data per section; the Markdown and JSON renderers both read it. */
function data(model, names, key) {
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
      alerts: buildAlerts(model, names).map(({ sev, title, detail }) => ({ sev, title, detail })),
    };
  }
  if (key === "economy") {
    const lab = (r) => ({ building: names.key(r.b), item: names.key(r.cat), weekly: r.v });
    return {
      topSpending: flat(B.bld?.expenses).slice(0, 10).map(lab),
      topTaxSources: flat(B.bld?.incomes).slice(0, 8).map(lab),
      taxedGoods: (C.taxedGoods ?? []).map((g) => names.key(g)),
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
      action: PACT[p.action] ?? names.key(p.action),
      from: tag(p.first), to: tag(p.second), since: p.start ?? null,
    }));
  }
  return null;
}

function markdown(model, names, sel, d) {
  const o = [];
  const gov = model.country?.government ? names.key(model.country.government) : null;
  const meta = shownMeta(model, names);
  const bits = [dateLabel(meta.date) ?? NOT_IN_SAVE];
  o.push(`# ${meta.name ?? "Victoria 3 save"} — ${bits[0]} (Victoria 3 ${nis(meta.version)})`);
  o.push(`Government: ${gov ?? NOT_IN_SAVE}${meta.rank ? " · " + tidy(meta.rank) : ""}`, "");
  if (sel.overview) {
    const v = d.overview;
    o.push("## Overview", `- GDP: ${fmt(v.gdp)}`,
      `- Weekly: income ${fmt(v.weeklyIncome)}, expenses ${fmt(v.weeklyExpenses)}, balance ${fmt(v.weeklyBalance)} (income and expenses are ${v.weeklyNote})`,
      `- Debt: ${fmt(v.debt)} of ${fmt(v.credit)} credit`,
      `- Population: ${fmt(v.population)} (literacy ${pct(v.literacy)})`, "", "### Alerts",
      ...v.alerts.map((a) => `- **${a.title}**: ${a.detail}`), "");
  }
  if (sel.economy) {
    const v = d.economy;
    o.push("## Economy", "### Top state spending (weekly)", ...v.topSpending.map((r) => `- ${r.building} (${r.item}): ${fmt(r.weekly)}`),
      "### Top tax sources (weekly)", ...v.topTaxSources.map((r) => `- ${r.building} (${r.item}): ${fmt(r.weekly)}`),
      `- Taxed goods: ${v.taxedGoods.join(", ") || "none"}`, "");
  }
  if (sel.states) {
    o.push("## States", "| State | Pops | Radicals | Unemployed | Buildings |", "|---|---|---|---|---|",
      ...d.states.map((s) => `| ${s.state} | ${fmt(s.pops)} | ${fmt(s.radicals)} | ${fmt(s.unemployed)} | ${s.buildings} |`), "");
  }
  if (sel.politics) {
    const v = d.politics;
    o.push("## Politics", "### Interest groups",
      ...v.interestGroups.map((i) => `- ${i.name}: clout ${pct(i.clout)}, approval ${nis(i.approval)}${i.inGovernment ? " (in government)" : ""}`),
      "### Laws", `- ${v.laws.join(", ") || "none"}`, "### Movements",
      ...v.movements.map((m) => `- ${m.ideology}: radicalism ${pct(m.radicalism)}`), "");
  }
  if (sel.diplomacy) {
    o.push("## Diplomacy", ...d.diplomacy.map((p) => `- ${p.action}: ${p.from} → ${p.to} since ${p.since ?? NOT_IN_SAVE}`), "");
  }
  return o.join("\n");
}

/**
 * Status brief for pasting into an AI chat.
 * @param sections {overview,economy,states,politics,diplomacy} booleans
 * @param format "md" | "json" (json: header + only the selected sections, structured)
 */
export function brief(model, names, sections = {}, format = "md") {
  const keys = ["overview", "economy", "states", "politics", "diplomacy"].filter((k) => sections[k]);
  const d = {};
  for (const k of keys) d[k] = data(model, names, k);
  if (format === "json") {
    const meta = shownMeta(model, names);
    return JSON.stringify({
      name: meta.name ?? null, date: meta.date ?? null, version: meta.version ?? null,
      government: model.country?.government ? names.key(model.country.government) : null,
      ...d,
    }, null, 2);
  }
  return markdown(model, names, sections, d);
}
