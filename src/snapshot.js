// A small record of one country in one save, kept so later saves can be compared
// with it. Plain JSON; a value that is not in the save is null. Pure.
import { has, sumOrNull } from "./format.js";

const last = (a) => (a?.length ? a[a.length - 1] : null);
const num = (x) => (has(x) ? x : null);

/** "Y.M.D" → a number that sorts like the date (not a day count), or null. */
export function dateOrder(d) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(d ?? "");
  return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : null;
}

/** Model → snapshot, or null without a date or a country tag (nothing to file it under). */
export function takeSnapshot(model) {
  const tag = model?.tags?.[model.playerId] ?? null;
  const date = model?.meta?.date ?? null;
  if (!tag || dateOrder(date) === null) return null;
  const C = model.country ?? {}, B = C.budget ?? {}, P = C.pop ?? {}, S = C.series ?? {};
  const inc = sumOrNull(B.weeklyIncome), exp = sumOrNull(B.weeklyExpenses);
  const strata = [P.population_lower_strata, P.population_middle_strata, P.population_upper_strata];
  // The save's building has no id in the Model: state + type stands for it.
  const buildings = {};
  for (const b of model.buildings ?? []) {
    const o = (buildings[`${b.state}|${b.b}`] ??= [null, null]);
    if (has(b.levels)) o[0] = (o[0] ?? 0) + b.levels;
    if (has(b.profit)) o[1] = (o[1] ?? 0) + b.profit;
  }
  return {
    playthrough: model.meta.playthrough ?? null,
    tag, date,
    n: {
      gdp: num(last(S.gdp)),
      balance: inc !== null && exp !== null ? inc - exp : null,
      debt: num(B.principal),
      population: strata.every(has) ? sumOrNull(strata) : null,
      radicals: num(P.population_radicals),
      loyalists: num(P.population_loyalists),
      unemployed: num(P.population_unemployed_workforce),
      prestige: num(last(S.prestige)),
      literacy: num(last(S.literacy)),
      levels: sumOrNull(Object.values(buildings).map((b) => b[0])),
    },
    laws: (model.laws ?? []).filter((l) => typeof l === "string"),
    wars: (model.wars ?? []).map((w) => {
      const mine = (w.sides ?? []).find((s) => s.country === model.playerId)?.side ?? null;
      const foes = (w.sides ?? []).filter((s) => s.country !== model.playerId && (mine === null || s.side !== mine));
      return { id: w.id, foes: foes.map((s) => model.tags?.[s.country] ?? `#${s.country}`) };
    }),
    buildings,
  };
}
