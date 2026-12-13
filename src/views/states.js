import { escNames, esc, fmt, pct, has, sumOrNull, ratio, bar, playerStates } from "./common.js";

// No buildings → a real 0; buildings whose levels are all missing → "not in save".
const levels = (s) => (s.blds.length ? fmt(sumOrNull(s.blds.map((b) => b.levels))) : "0");

const label = (N, s) => (s.region ? N.state(s.region) : `State #${esc(s.id)}`);

/** Inner HTML of the detail card (#sdet) for one state. */
export function detail(model, names, id) {
  const N = escNames(names);
  const s = playerStates(model).find((x) => x.id === id);
  if (!s) return `<h3>State<span>none selected</span></h3><div class="note" style="margin:0">No states in this save.</div>`;
  const bl = [...s.blds].sort((a, b) => (b.levels ?? 0) - (a.levels ?? 0));
  return `<h3>${label(N, s)}<span>${bl.length} buildings</span></h3>
  <div class="grid g3" style="gap:10px;margin-bottom:12px">
   <div class="stat"><div class="v" style="font-size:24px">${fmt(s.pop)}</div><div class="l">pops</div></div>
   <div class="stat"><div class="v" style="font-size:24px">${pct(ratio(s.infraUse, s.infra))}</div><div class="l">infra used</div></div>
   <div class="stat"><div class="v" style="font-size:24px">${fmt(s.arable)}</div><div class="l">arable land</div></div></div>
  <table><tr><th>Building</th><th class="n">Lvl</th><th class="n">Profit/wk</th></tr>${bl.slice(0, 18).map((b) => `<tr><td>${N.key(b.b)}</td><td class="n">${has(b.levels) ? b.levels : "–"}</td><td class="n ${has(b.profit) && b.profit < 0 ? "dn" : ""}">${fmt(b.profit)}</td></tr>`).join("")}</table>`;
}

/**
 * ui.stateId (kept in app state across re-renders) picks the selected state;
 * unknown or missing → the most populous one.
 */
export function render(model, names, ui = {}) {
  const N = escNames(names);
  const states = playerStates(model);
  const maxPop = states.length ? states[0].pop : null;
  const selId = states.some((s) => s.id === ui?.stateId) ? ui.stateId : states[0]?.id;
  const body = states.length
    ? states.map((s) => `<tr class="click${s.id === selId ? " sel" : ""}" data-id="${esc(s.id)}"><td>${label(N, s)}${has(s.incorporation) && s.incorporation < 1 ? ' <span class="pill">unincorporated</span>' : ""}</td><td style="width:22%">${bar(ratio(s.pop, maxPop))}</td><td class="n">${fmt(s.pop)}</td><td class="n ${s.radicals > s.loyalists ? "dn" : ""}">${fmt(s.radicals)}</td><td class="n">${fmt(s.unemployed)}</td><td class="n">${s.blds.length}</td><td class="n">${levels(s)}</td></tr>`).join("")
    : `<tr><td colspan="7" style="color:var(--muted);font-style:italic">No states in this save.</td></tr>`;
  return `<div class="grid g21"><div class="card"><h3>Your states<span>${states.length} · click one</span></h3>
<table><tr><th>State</th><th>Population</th><th class="n">Pops</th><th class="n">Radicals</th><th class="n">Unemployed</th><th class="n">Bldgs</th><th class="n">Levels</th></tr>
${body}</table></div>
<div class="card" id="sdet">${detail(model, names, selId)}</div></div>`;
}

/** Row click → detail card, remembered in ui.stateId. */
export function bind(root, model, names, ui = {}) {
  const select = (id) => {
    root.querySelectorAll("tr.click").forEach((r) => r.classList.toggle("sel", Number(r.dataset.id) === id));
    const det = root.querySelector("#sdet");
    if (det) det.innerHTML = detail(model, names, id);
  };
  root.querySelectorAll("tr.click").forEach((r) => r.addEventListener("click", () => {
    ui.stateId = Number(r.dataset.id);
    select(ui.stateId);
  }));
}
