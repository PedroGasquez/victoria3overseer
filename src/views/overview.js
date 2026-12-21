import { buildAlerts } from "../alerts.js";
import { esc, escNames, fmt, pct, has, sumOrNull, ratio, last, money, bar, spark, igsByClout, WEEKLY_NOTE, NOT_IN_SAVE } from "./common.js";

const SEV = { hi: "HIGH", md: "WATCH", lo: "NOTE" };

/** The alert's title as a link to its page (and state, when one is to blame). */
const alertLink = (a) =>
  `<a class="t" href="#${a.view}" data-view="${a.view}"${has(a.stateId) ? ` data-state="${a.stateId}"` : ""}>${esc(a.title)}</a>`;

export function render(model, names) {
  const N = escNames(names);
  const C = model.country ?? {}, B = C.budget ?? {}, P = C.pop ?? {}, S = C.series ?? {};
  const inc = sumOrNull(B.weeklyIncome), exp = sumOrNull(B.weeklyExpenses);
  const bal = has(inc) && has(exp) ? inc - exp : null;
  const gdp = S.gdp ?? [];
  const gdpNow = last(gdp), gdpThen = gdp.length ? gdp[Math.max(0, gdp.length - 13)] : null;
  const gdpChg = ratio(gdpNow, gdpThen);
  const strata = [P.population_upper_strata, P.population_middle_strata, P.population_lower_strata];
  const popTot = strata.every(has) ? strata.reduce((s, x) => s + x, 0) : null;
  const sol = last(S.sol);
  const alerts = buildAlerts(model, names);
  const gov = igsByClout(model).filter((i) => i.inGovernment);
  const debtUsed = ratio(B.principal, B.credit);

  const gdpLine = has(gdpChg)
    ? `<div class="s ${gdpChg >= 1 ? "up" : "dn"}">${gdpChg >= 1 ? "▲" : "▼"} ${pct(Math.abs(gdpChg - 1))} over the last samples</div>`
    : `<div class="s">change ${NOT_IN_SAVE}</div>`;

  return `
<div class="grid g4">
 <div class="card stat"><div class="v">${money(gdpNow)}</div><div class="l">GDP</div>${gdpLine}</div>
 <div class="card stat"><div class="v ${has(bal) ? (bal >= 0 ? "up" : "dn") : ""}">${has(bal) && bal >= 0 ? "+" : ""}${fmt(bal)}</div><div class="l">Weekly balance</div><div class="s">${fmt(inc)} in · ${fmt(exp)} out</div><div class="s" style="font-size:11.5px;color:var(--muted)">In and out are ${WEEKLY_NOTE}.</div></div>
 <div class="card stat"><div class="v ${has(B.principal) && B.principal > 0 ? "dn" : ""}">${money(B.principal)}</div><div class="l">Debt</div><div class="s">${has(debtUsed) ? pct(debtUsed) + " of " : ""}${money(B.credit)} credit</div></div>
 <div class="card stat"><div class="v">${fmt(popTot)}</div><div class="l">Population</div><div class="s">literacy ${pct(last(S.literacy))} · avg SoL ${has(sol) ? sol.toFixed(1) : NOT_IN_SAVE}</div></div>
</div>
<div class="grid g21" style="margin-top:22px">
 <div class="card"><h3>Gross Domestic Product<span>history kept in the save</span></h3>${spark(gdp)}</div>
 <div class="card"><h3>Needs attention<span>${alerts.length}</span></h3>${alerts.map((a) => `<div class="alert"><span class="sev ${a.sev}">${SEV[a.sev]}</span><div>${alertLink(a)}<div class="d">${esc(a.detail)}</div><div class="r">${esc(a.rule)}</div></div></div>`).join("") || `<div class="note" style="margin:0">Nothing flagged.</div>`}<div class="note">Limits are the Overseer's own, not the game's.</div></div>
</div>
<div class="grid g3" style="margin-top:22px">
 <div class="card"><h3>Society<span>strata</span></h3>
  <table>${[["Upper", strata[0]], ["Middle", strata[1]], ["Lower", strata[2]]].map((r) => `<tr><td>${r[0]}</td><td style="width:45%">${bar(ratio(r[1], popTot))}</td><td class="n">${fmt(r[1])}</td></tr>`).join("")}
  <tr><td>Voters</td><td>${bar(ratio(P.population_eligible_voters, popTot), "y")}</td><td class="n">${fmt(P.population_eligible_voters)}</td></tr></table></div>
 <div class="card"><h3>Government<span>${gov.length} groups</span></h3>
  ${gov.map((i) => `<div style="display:flex;justify-content:space-between;padding:4px 0"><span>${N.key(i.definition)}</span><span class="n" style="font-family:var(--mono)">${pct(i.clout)}</span></div>`).join("")}
  <div class="note">Combined clout ${pct(sumOrNull(gov.map((i) => i.clout)))}</div></div>
 <div class="card"><h3>Prestige<span>now ${fmt(last(S.prestige))}</span></h3>${spark(S.prestige, 360, 130, "var(--ink)")}</div>
</div>`;
}

/** An alert's link → "openview" event ({view, stateId|null}) for the app; modified clicks stay with the browser. */
export function bind(root) {
  root.querySelectorAll("a[data-view]").forEach((a) => a.addEventListener("click", (e) => {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const { view, state } = a.dataset;
    root.dispatchEvent(new CustomEvent("openview", { detail: { view, stateId: state === undefined ? null : Number(state) } }));
  }));
}
