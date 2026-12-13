import { fmt, pct, has } from "./format.js";

// Private-building alert ignores state-run and infrastructure types.
const NOT_PRIVATE = /government|barrack|university|naval|army|port|construction|trade_center|power_bloc/;

/** model, names → [{sev:"hi"|"md"|"lo", title, detail}]. Rules whose inputs are null are skipped. */
export function buildAlerts(model, names) {
  const out = [];
  const B = model.country?.budget ?? {};
  const P = model.country?.pop ?? {};

  if (has(B.principal) && B.principal > 0) {
    const used = has(B.credit) && B.credit > 0 ? ` (${pct(B.principal / B.credit)} used)` : "";
    const credit = has(B.credit) ? fmt(B.credit) : "not in save";
    const broke = B.money === 0 ? " Treasury holds nothing." : "";
    out.push({ sev: "hi", title: "In debt", detail: `${fmt(B.principal)} owed against a credit limit of ${credit}${used}.${broke}` });
  }

  const rad = (model.movements ?? []).filter((m) => has(m.radicalism) && m.radicalism >= 0.3);
  if (rad.length) {
    out.push({ sev: "hi", title: "Radical movement", detail: rad.map((m) => `${names.key(m.ideology)} at ${pct(m.radicalism)} radicalism`).join("; ") });
  }

  for (const i of [...(model.igs ?? [])].sort((a, b) => (b.clout ?? 0) - (a.clout ?? 0))) {
    if (has(i.approval) && i.approval < 0) {
      out.push({ sev: "md", title: "Unhappy interest group", detail: `${names.key(i.definition)}: approval ${i.approval}` });
    }
  }

  if (has(P.population_radicals) && has(P.population_loyalists)) {
    out.push({ sev: "md", title: "Radicals", detail: `${fmt(P.population_radicals)} radical pops vs ${fmt(P.population_loyalists)} loyalists` });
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
    out.push({ sev: "md", title: "Buildings losing money", detail: `${loss.length} private buildings report a weekly loss; worst: ${worst}` });
  }

  if (has(P.population_unemployed_workforce) && has(P.population_salaried_workforce)) {
    out.push({ sev: "lo", title: "Unemployment", detail: `${fmt(P.population_unemployed_workforce)} unemployed of ${fmt(P.population_salaried_workforce)} salaried workforce` });
  }
  return out;
}
