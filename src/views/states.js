import { t, tn, escNames, esc, fmt, pct, has, sumOrNull, ratio, bar, playerStates } from "./common.js";

// No buildings → a real 0; buildings whose levels are all missing → "not in save".
const levels = (s) => (s.blds.length ? fmt(sumOrNull(s.blds.map((b) => b.levels))) : "0");

const label = (N, s) => (s.region ? N.state(s.region) : `${esc(t("State"))} #${esc(s.id)}`);

/** Inner HTML of the detail card (#sdet) for one state. */
export function detail(model, names, id) {
  const N = escNames(names);
  const s = playerStates(model).find((x) => x.id === id);
  if (!s) return `<h3>${esc(t("State"))}<span>${esc(t("none selected"))}</span></h3><div class="note" style="margin:0">${esc(t("No states in this save."))}</div>`;
  const bl = [...s.blds].sort((a, b) => (b.levels ?? 0) - (a.levels ?? 0));
  return `<h3>${label(N, s)}<span>${esc(tn("{n} building", "{n} buildings", bl.length))}</span></h3>
  <div class="grid g3 keep" style="gap:10px;margin-bottom:12px">
   <div class="stat"><div class="v" style="font-size:24px">${fmt(s.pop)}</div><div class="l">${esc(t("pops"))}</div></div>
   <div class="stat"><div class="v" style="font-size:24px">${pct(ratio(s.infraUse, s.infra))}</div><div class="l">${esc(t("infra used"))}</div></div>
   <div class="stat"><div class="v" style="font-size:24px">${fmt(s.arable)}</div><div class="l">${esc(t("arable land"))}</div></div></div>
  <table><tr><th>${esc(t("Building"))}</th><th class="n">${esc(t("Lvl"))}</th><th class="n">${esc(t("Profit/wk"))}</th></tr>${bl.slice(0, 18).map((b) => `<tr><td>${N.key(b.b)}</td><td class="n">${has(b.levels) ? b.levels : "–"}</td><td class="n ${has(b.profit) && b.profit < 0 ? "dn" : ""}">${fmt(b.profit)}</td></tr>`).join("")}</table>`;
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
    ? states.map((s) => `<tr class="click${s.id === selId ? " sel" : ""}" data-id="${esc(s.id)}"><td>${label(N, s)}${has(s.incorporation) && s.incorporation < 1 ? ` <span class="pill">${esc(t("unincorporated"))}</span>` : ""}</td><td style="width:22%">${bar(ratio(s.pop, maxPop))}</td><td class="n">${fmt(s.pop)}</td><td class="n ${s.radicals > s.loyalists ? "dn" : ""}">${fmt(s.radicals)}</td><td class="n">${fmt(s.unemployed)}</td><td class="n">${s.blds.length}</td><td class="n">${levels(s)}</td></tr>`).join("")
    : `<tr><td colspan="7" style="color:var(--muted);font-style:italic">${esc(t("No states in this save."))}</td></tr>`;
  return `<div class="grid g21"><div class="card"><h3>${esc(t("Your states"))}<span>${esc(t("{n} · click one", { n: states.length }))}</span></h3>
<div class="tw"><table><tr><th>${esc(t("State"))}</th><th>${esc(t("Population"))}</th><th class="n">${esc(t("Pops"))}</th><th class="n">${esc(t("Radicals"))}</th><th class="n">${esc(t("Unemployed"))}</th><th class="n">${esc(t("Bldgs"))}</th><th class="n">${esc(t("Levels"))}</th></tr>
${body}</table></div></div>
<div class="card" id="sdet">${detail(model, names, selId)}</div></div>`;
}

/** Row click → detail card, remembered in ui.stateId. */
export function bind(root, model, names, ui = {}) {
  const select = (id) => {
    root.querySelectorAll("tr.click").forEach((r) => r.classList.toggle("sel", Number(r.dataset.id) === id));
    const det = root.querySelector("#sdet");
    if (!det) return;
    det.innerHTML = detail(model, names, id);
    if (det.getBoundingClientRect().top > innerHeight - 80) det.scrollIntoView({ block: "start" }); // one column: the card is below the list
  };
  root.querySelectorAll("tr.click").forEach((r) => {
    r.tabIndex = 0;
    const open = () => {
      ui.stateId = Number(r.dataset.id);
      select(ui.stateId);
    };
    r.addEventListener("click", open);
    r.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      open();
    });
  });
}
