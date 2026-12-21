import { fmt, pct, has, sumOrNull } from "./format.js";

// Private-building alert ignores state-run and infrastructure types.
const NOT_PRIVATE = /government|barrack|university|naval|army|port|construction|trade_center|power_bloc/;

/** When an alert fires and how grave it is (shares, inclusive). The Overseer's own choice, not game rules. */
export const LIMITS = {
  debt: { md: 0.5, hi: 0.8 }, // of the credit limit; any smaller debt is a note
  radicals: { md: 0.1, hi: 0.2 }, // of the population
  unemployment: { lo: 0.05, md: 0.1 }, // of the salaried workforce
  movement: 0.3, // radicalism
};
const RANK = { hi: 0, md: 1, lo: 2 };
const p0 = (x) => `${Math.round(x * 100)}%`;

/** Gravest level whose limit `x` reaches, or null. */
const level = (x, limits) => (has(x) ? ["hi", "md", "lo"].find((k) => has(limits[k]) && x >= limits[k]) ?? null : null);

/**
 * model, names → [{sev:"hi"|"md"|"lo", title, detail, rule, view, stateId?}], gravest first.
 * rule: why it fired; view: the page to open (a VIEW_KEYS key), with stateId when one state is to blame.
 * Rules whose inputs are missing are skipped.
 */
export function buildAlerts(model, names) {
  const out = [];
  const B = model.country?.budget ?? {};
  const P = model.country?.pop ?? {};
  const L = LIMITS;

  if (has(B.principal) && B.principal > 0) {
    const share = has(B.credit) && B.credit > 0 ? B.principal / B.credit : null;
    const used = share !== null ? ` (${pct(share)} used)` : "";
    const broke = B.money === 0 ? " Treasury holds nothing." : "";
    out.push({
      sev: B.credit === 0 ? "hi" : level(share, L.debt) ?? "lo", title: "In debt",
      detail: `${fmt(B.principal)} owed against a credit limit of ${fmt(B.credit)}${used}.${broke}`,
      rule: `watch from ${p0(L.debt.md)} of credit used, high from ${p0(L.debt.hi)}`, view: "economy",
    });
  }

  const rad = (model.movements ?? []).filter((m) => has(m.radicalism) && m.radicalism >= L.movement);
  if (rad.length) {
    out.push({
      sev: "hi", title: "Radical movement",
      detail: rad.map((m) => `${names.key(m.ideology)} at ${pct(m.radicalism)} radicalism`).join("; "),
      rule: `radicalism from ${p0(L.movement)}`, view: "politics",
    });
  }

  for (const i of [...(model.igs ?? [])].sort((a, b) => (b.clout ?? 0) - (a.clout ?? 0))) {
    if (has(i.approval) && i.approval < 0) {
      out.push({
        sev: "md", title: "Unhappy interest group", detail: `${names.key(i.definition)}: approval ${i.approval}`,
        rule: "approval below 0", view: "politics",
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
      sev: radSev, title: "Radicals",
      detail: `${fmt(radicals)} radical pops${radShare !== null ? ` (${pct(radShare)} of population)` : ""}${has(loyalists) ? ` vs ${fmt(loyalists)} loyalists` : ""}`,
      rule: `watch from ${p0(L.radicals.md)} of population or when they outnumber loyalists, high from ${p0(L.radicals.hi)}`, view: "states",
    });
  }

  const loss = (model.buildings ?? [])
    .filter((b) => has(b.profit) && b.profit < 0 && !NOT_PRIVATE.test(b.b ?? ""))
    .sort((a, b) => a.profit - b.profit);
  if (loss.length) {
    const where = (b) => {
      const s = (model.states ?? []).find((x) => x.id === b.state);
      return s?.region ? names.state(s.region) : `state #${b.state}`;
    };
    const worst = loss.slice(0, 3).map((b) => `${names.key(b.b)} in ${where(b)}`).join(", ");
    out.push({
      sev: "md", title: "Buildings losing money", detail: `${loss.length} private buildings report a weekly loss; worst: ${worst}`,
      rule: "weekly profit below 0", view: "states", stateId: loss[0].state,
    });
  }

  const jobless = P.population_unemployed_workforce, workforce = P.population_salaried_workforce;
  const joblessShare = has(jobless) && workforce > 0 ? jobless / workforce : null;
  const joblessSev = level(joblessShare, L.unemployment);
  if (joblessSev) {
    out.push({
      sev: joblessSev, title: "Unemployment",
      detail: `${fmt(jobless)} unemployed against ${fmt(workforce)} salaried workforce (${pct(joblessShare)})`,
      rule: `note from ${p0(L.unemployment.lo)} of the salaried workforce, watch from ${p0(L.unemployment.md)}`, view: "states",
    });
  }
  return out.sort((a, b) => RANK[a.sev] - RANK[b.sev]);
}
