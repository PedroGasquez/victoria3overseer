import { buildAlerts } from "../alerts.js";
import { changeText, figureText, eventLines, rangeLabel } from "../compare.js";
import { dateOfKey } from "../history.js";
import { esc, escNames, fmt, pct, has, fixed, sumOrNull, ratio, last, money, bar, spark, igsByClout, dateLabel, t, tn, msg, WEEKLY_NOTE, NOT_IN_SAVE } from "./common.js";

const SEV = { hi: msg("HIGH"), md: msg("WATCH"), lo: msg("NOTE") };
const EVENTS_SHOWN = 10;

/** The alert's title as a link to its page (and state, when one is to blame). */
const alertLink = (a) =>
  `<a class="t" href="#${a.view}" data-view="${a.view}"${has(a.stateId) ? ` data-state="${a.stateId}"` : ""}>${esc(a.title)}</a>`;
const TREND = { up: () => `<span class="trend">▲ ${esc(t("rising"))}</span>`, down: () => `<span class="trend">▼ ${esc(t("falling"))}</span>` };

/** "Since last save" card. ui.compare: {status: "first"|"ready", diff, options: [key], base} or null (example, no date). */
function changes(model, names, cmp) {
  if (!cmp) return "";
  const title = `<h3>${esc(t("Since last save"))}<span>${cmp.diff ? esc(rangeLabel(cmp.diff)) : ""}</span></h3>`;
  if (!cmp.diff) {
    return `<div class="card gap" id="since">${title}<div class="note" style="margin:0">${esc(t("No earlier save of this campaign yet. Open or follow the next one to see what changed."))}</div></div>`;
  }
  const d = cmp.diff;
  const tone = (f) => (f.delta === 0 || !f.good ? "" : f.delta * f.good > 0 ? "up" : "dn");
  const lines = eventLines(d, model, names);
  const item = (l) => `<li class="${l.kind}">${has(l.state) ? `<a href="#states" data-view="states" data-state="${l.state}">${esc(l.text)}</a>` : esc(l.text)}</li>`;
  return `<div class="card gap" id="since">${title}
<div class="grid g2">
 <div class="tw"><table><tr><th></th><th class="n">${esc(t("Before"))}</th><th class="n">${esc(t("Now"))}</th><th class="n">${esc(t("Change"))}</th></tr>${d.figures.map((f) => `<tr><td>${esc(t(f.label))}</td><td class="n">${figureText(f, f.before)}</td><td class="n">${figureText(f, f.after)}</td><td class="n ${tone(f)}">${changeText(f)}</td></tr>`).join("")}</table></div>
 <div>${lines.length ? `<ul class="events">${lines.slice(0, EVENTS_SHOWN).map(item).join("")}</ul>${lines.length > EVENTS_SHOWN ? `<details><summary>${esc(t("{n} more", { n: lines.length - EVENTS_SHOWN }))}</summary><ul class="events">${lines.slice(EVENTS_SHOWN).map(item).join("")}</ul></details>` : ""}` : `<div class="note" style="margin:0">${esc(t("No change in laws, wars or losing buildings."))}</div>`}
 </div>
</div>
<div class="cmpbar"><label>${esc(t("Compare with"))} <select data-compare>${[...cmp.options].reverse().map((k) => `<option value="${esc(k)}"${k === cmp.base ? " selected" : ""}>${esc(dateLabel(dateOfKey(k)))}</option>`).join("")}</select></label>
<button class="lnk" type="button" data-clear>${esc(t("Clear history"))}</button></div>
<div class="note">${esc(cmp.persistent ? t("A small summary of each save is kept in this browser only.") : t("This browser blocks storage, so the history lasts until you close the page."))}${d.sure ? "" : " " + esc(t("The save does not name its campaign: two campaigns with the same country could be mixed up."))}</div></div>`;
}

export function render(model, names, ui = {}) {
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
  const alerts = buildAlerts(model, names, ui.compare?.diff ?? null);
  const gov = igsByClout(model).filter((i) => i.inGovernment);
  const debtUsed = ratio(B.principal, B.credit);

  const gdpLine = has(gdpChg)
    ? `<div class="s ${gdpChg >= 1 ? "up" : "dn"}">${gdpChg >= 1 ? "▲" : "▼"} ${esc(t("{x} over the last samples", { x: pct(Math.abs(gdpChg - 1)) }))}</div>`
    : `<div class="s">${esc(t("change not in save"))}</div>`;

  return `
<div class="grid g4">
 <div class="card stat"><div class="v">${money(gdpNow)}</div><div class="l">${esc(t("GDP"))}</div>${gdpLine}</div>
 <div class="card stat"><div class="v ${has(bal) ? (bal >= 0 ? "up" : "dn") : ""}">${has(bal) && bal >= 0 ? "+" : ""}${fmt(bal)}</div><div class="l">${esc(t("Weekly balance"))}</div><div class="s">${esc(t("{in} in · {out} out", { in: fmt(inc), out: fmt(exp) }))}</div><div class="s" style="font-size:11.5px;color:var(--muted)">${esc(t("In and out are {note}.", { note: WEEKLY_NOTE }))}</div></div>
 <div class="card stat"><div class="v ${has(B.principal) && B.principal > 0 ? "dn" : ""}">${money(B.principal)}</div><div class="l">${esc(t("Debt"))}</div><div class="s">${esc(has(debtUsed) ? t("{x} of {credit} credit", { x: pct(debtUsed), credit: money(B.credit) }) : t("{credit} credit", { credit: money(B.credit) }))}</div></div>
 <div class="card stat"><div class="v">${fmt(popTot)}</div><div class="l">${esc(t("Population"))}</div><div class="s">${esc(t("literacy {x} · avg SoL {sol}", { x: pct(last(S.literacy)), sol: has(sol) ? fixed(sol, 1) : NOT_IN_SAVE }))}</div></div>
</div>
${changes(model, names, ui.compare)}
<div class="grid g21 gap">
 <div class="card"><h3>${esc(t("Gross Domestic Product"))}<span>${esc(t("history kept in the save"))}</span></h3>${spark(gdp)}
  <div class="cmpbar"><button class="btn alt" type="button" data-cover>${esc(t("Front page image"))}</button><span class="note" style="margin:0">${esc(t("Makes a picture of your campaign to share; it is drawn in this page."))}</span></div></div>
 <div class="card"><h3>${esc(t("Needs attention"))}<span>${alerts.length}</span></h3>${alerts.map((a) => `<div class="alert"><span class="sev ${a.sev}">${esc(t(SEV[a.sev]))}</span><div>${alertLink(a)}${a.trend ? " " + TREND[a.trend]() : ""}<div class="d">${esc(a.detail)}</div><div class="r">${esc(a.rule)}</div></div></div>`).join("") || `<div class="note" style="margin:0">${esc(t("Nothing flagged."))}</div>`}<div class="note">${esc(t("Limits are the Overseer's own, not the game's."))}</div></div>
</div>
<div class="grid g3 gap">
 <div class="card"><h3>${esc(t("Society"))}<span>${esc(t("strata"))}</span></h3>
  <table>${[[t("Upper"), strata[0]], [t("Middle"), strata[1]], [t("Lower"), strata[2]]].map((r) => `<tr><td>${esc(r[0])}</td><td style="width:45%">${bar(ratio(r[1], popTot))}</td><td class="n">${fmt(r[1])}</td></tr>`).join("")}
  <tr><td>${esc(t("Voters"))}</td><td>${bar(ratio(P.population_eligible_voters, popTot), "y")}</td><td class="n">${fmt(P.population_eligible_voters)}</td></tr></table></div>
 <div class="card"><h3>${esc(t("Government"))}<span>${esc(tn("{n} group", "{n} groups", gov.length))}</span></h3>
  ${gov.map((i) => `<div style="display:flex;justify-content:space-between;padding:4px 0"><span>${N.key(i.definition)}</span><span class="n" style="font-family:var(--mono)">${pct(i.clout)}</span></div>`).join("")}
  <div class="note">${esc(t("Combined clout {x}", { x: pct(sumOrNull(gov.map((i) => i.clout))) }))}</div></div>
 <div class="card"><h3>${esc(t("Prestige"))}<span>${esc(t("now {x}", { x: fmt(last(S.prestige)) }))}</span></h3>${spark(S.prestige, 360, 130, "var(--ink)")}</div>
</div>`;
}

/**
 * Events for the app: "openview" {view, stateId|null} from an alert or change (modified
 * clicks stay with the browser), "comparewith" {key}, "clearhistory", "cover".
 */
export function bind(root) {
  const send = (type, detail) => root.dispatchEvent(new CustomEvent(type, { detail }));
  root.querySelectorAll("a[data-view]").forEach((a) => a.addEventListener("click", (e) => {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const { view, state } = a.dataset;
    send("openview", { view, stateId: state === undefined ? null : Number(state) });
  }));
  root.querySelector?.("[data-compare]")?.addEventListener("change", (e) => send("comparewith", { key: e.target.value }));
  root.querySelector?.("[data-clear]")?.addEventListener("click", () => send("clearhistory"));
  root.querySelector?.("[data-cover]")?.addEventListener("click", () => send("cover"));
}
