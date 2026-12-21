import { fmt, pct, has, sumOrNull } from "./format.js";
import { t, tn } from "./i18n.js";

// Private-building alert ignores state-run and infrastructure types.
const NOT_PRIVATE = /government|barrack|university|naval|army|port|construction|trade_center|power_bloc/;
export const isPrivate = (type) => !NOT_PRIVATE.test(type ?? "");

/** When an alert fires and how grave it is (shares, inclusive). The Overseer's own choice, not game rules. */
export const LIMITS = {
  debt: { md: 0.5, hi: 0.8 }, // of the credit limit; any smaller debt is a note
  radicals: { md: 0.1, hi: 0.2 }, // of the population
  unemployment: { lo: 0.05, md: 0.1 }, // of the workforce: salaried + unemployed
  movement: 0.3, // radicalism
};
const RANK = { hi: 0, md: 1, lo: 2 };
const p0 = (x) => `${Math.round(x * 100)}%`;

/** Gravest level whose limit `x` reaches, or null. */
const level = (x, limits) => (has(x) ? ["hi", "md", "lo"].find((k) => has(limits[k]) && x >= limits[k]) ?? null : null);

/**
 * model, names → [{sev:"hi"|"md"|"lo", title, detail, rule, view, stateId?}], gravest first.
 * rule: why it fired; view: the page to open (a VIEW_KEYS key), with stateId when one state is to blame.
 * trend: "up" | "down" | null, how the figure behind it moved since the compared save.
 * Rules whose inputs are missing are skipped.
 * diff: a compareSnapshots() result, when there is one.
 */
export function buildAlerts(model, names, diff = null) {
  const trend = (key) => {
    const d = diff?.figures.find((f) => f.key === key)?.delta;
    return d > 0 ? "up" : d < 0 ? "down" : null;
  };
  const out = [];
  const B = model.country?.budget ?? {};
  const P = model.country?.pop ?? {};
  const L = LIMITS;

  if (has(B.principal) && B.principal > 0) {
    const share = has(B.credit) && B.credit > 0 ? B.principal / B.credit : null;
    const used = share !== null ? ` ${t("({x} used)", { x: pct(share) })}` : "";
    const broke = B.money === 0 ? " " + t("Treasury holds nothing.") : "";
    out.push({
      sev: B.credit === 0 ? "hi" : level(share, L.debt) ?? "lo", title: t("In debt"), trend: trend("debt"),
      detail: t("{debt} owed against a credit limit of {credit}", { debt: fmt(B.principal), credit: fmt(B.credit) }) + `${used}.${broke}`,
      rule: t("watch from {md} of credit used, high from {hi}", { md: p0(L.debt.md), hi: p0(L.debt.hi) }), view: "economy",
    });
  }

  const rad = (model.movements ?? []).filter((m) => has(m.radicalism) && m.radicalism >= L.movement);
  if (rad.length) {
    out.push({
      sev: "hi", title: t("Radical movement"),
      detail: rad.map((m) => t("{movement} at {x} radicalism", { movement: names.key(m.ideology), x: pct(m.radicalism) })).join("; "),
      rule: t("radicalism from {x}", { x: p0(L.movement) }), view: "politics",
    });
  }

  for (const i of [...(model.igs ?? [])].sort((a, b) => (b.clout ?? 0) - (a.clout ?? 0))) {
    if (has(i.approval) && i.approval < 0) {
      out.push({
        sev: "md", title: t("Unhappy interest group"), detail: t("{group}: approval {x}", { group: names.key(i.definition), x: i.approval }),
        rule: t("approval below 0"), view: "politics",
      });
    }
  }

  const strata = [P.population_lower_strata, P.population_middle_strata, P.population_upper_strata];
  const people = strata.every(has) ? sumOrNull(strata) : null;
  const radicals = P.population_radicals, loyalists = P.population_loyalists;
  const radShare = has(radicals) && people > 0 ? radicals / people : null;
  const radSev = level(radShare, L.radicals) ?? (has(radicals) && has(loyalists) && radicals > loyalists ? "md" : null);
  if (radSev) {
    out.push({
      sev: radSev, title: t("Radicals"), trend: trend("radicals"),
      detail: [
        t("{n} radical pops", { n: fmt(radicals) }),
        radShare !== null ? t("({x} of population)", { x: pct(radShare) }) : null,
        has(loyalists) ? t("vs {n} loyalists", { n: fmt(loyalists) }) : null,
      ].filter(Boolean).join(" "),
      rule: t("watch from {md} of population or when they outnumber loyalists, high from {hi}", { md: p0(L.radicals.md), hi: p0(L.radicals.hi) }), view: "states",
    });
  }

  const loss = (model.buildings ?? [])
    .filter((b) => has(b.profit) && b.profit < 0 && isPrivate(b.b))
    .sort((a, b) => a.profit - b.profit);
  if (loss.length) {
    const where = (b) => {
      const s = (model.states ?? []).find((x) => x.id === b.state);
      return s?.region ? names.state(s.region) : `${t("State")} #${b.state}`;
    };
    const worst = loss.slice(0, 3).map((b) => t("{building} in {state}", { building: names.key(b.b), state: where(b) })).join(", ");
    out.push({
      sev: "md", title: t("Buildings losing money"),
      detail: tn("{n} private building reports a weekly loss: {worst}", "{n} private buildings report a weekly loss; worst: {worst}", loss.length, { worst }),
      rule: t("weekly profit below 0"), view: "states", stateId: loss[0].state,
    });
  }

  // The save counts the unemployed apart from the salaried (as the Map view also assumes).
  const jobless = P.population_unemployed_workforce, salaried = P.population_salaried_workforce;
  const workforce = has(jobless) && has(salaried) ? jobless + salaried : null;
  const joblessShare = workforce > 0 ? jobless / workforce : null;
  const joblessSev = level(joblessShare, L.unemployment);
  if (joblessSev) {
    out.push({
      sev: joblessSev, title: t("Unemployment"), trend: trend("unemployed"),
      detail: t("{n} unemployed in a workforce of {total} ({x})", { n: fmt(jobless), total: fmt(workforce), x: pct(joblessShare) }),
      rule: t("note from {lo} of the workforce, watch from {md}", { lo: p0(L.unemployment.lo), md: p0(L.unemployment.md) }), view: "states",
    });
  }
  return out.sort((a, b) => RANK[a.sev] - RANK[b.sev]);
}
