import { esc, escNames, fmt, fixed, pct, has, sumOrNull, ratio, bar, stateName, t, msg, NOT_IN_SAVE } from "./common.js";
import { goodsRows, pickGoods, SORTS, PRICE_LIMIT } from "../goods.js";

const rows = (obj) =>
  Object.entries(obj ?? {})
    .flatMap(([cat, vals]) => Object.entries(vals ?? {}).map(([b, v]) => ({ cat, b, v })))
    .filter((r) => has(r.v))
    .sort((a, b) => b.v - a.v);

const maxOf = (a) => (a.length ? Math.max(...a) : null);
const chg = (c) => (has(c) ? `${c >= 0 ? "+" : ""}${pct(c)}` : NOT_IN_SAVE);
const vsBase = (x) => (!has(x) ? NOT_IN_SAVE : x === 0 ? t("at base") : t(x > 0 ? msg("{x} above base") : msg("{x} below base"), { x: pct(Math.abs(x)) }));

const SHOWN = 12; // rows before "Show all"
const FILTERS = { all: msg("All"), expensive: msg("Expensive"), cheap: msg("Cheap") };
const COLS = { name: msg("Good"), price: msg("Price"), change: msg("Change"), vsBase: msg("Vs base") };

/** The market table's rows for the choices in ui.goods {all, sort, dir, filter, q}. */
function marketRows(model, names, g = {}) {
  const rows = goodsRows(model, names);
  const anyBase = rows.some((r) => r.vsBase !== null);
  const list = pickGoods(rows, { ...g, filter: anyBase ? g.filter : "all" });
  const narrowed = g.all || g.q || (anyBase && g.filter && g.filter !== "all");
  const shown = narrowed ? list : list.slice(0, SHOWN);
  const head = Object.entries(COLS).filter(([k]) => anyBase || k !== "vsBase").map(([k, label]) => {
    const on = g.sort === k;
    return `<th class="${k === "name" ? "" : "n"}" aria-sort="${on ? (g.dir > 0 ? "ascending" : "descending") : "none"}"><button class="sort" type="button" data-sort="${k}">${esc(t(label))}${on ? (g.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`;
  }).join("");
  const body = shown.map((r) => `<tr><td>${esc(r.name)}</td><td class="n">${fixed(r.price, 1)}</td><td class="n ${has(r.change) ? (r.change >= 0 ? "up" : "dn") : ""}">${chg(r.change)}</td>${anyBase ? `<td class="n">${esc(vsBase(r.vsBase))}</td>` : ""}</tr>`).join("");
  return `<div class="tw"><table><tr>${head}</tr>${body}</table></div>
  ${list.length ? "" : `<div class="note">${esc(t("No goods match."))}</div>`}
  ${!narrowed && list.length > SHOWN ? `<button class="lnk more" type="button" data-all="1">${esc(t("Show all {n} goods", { n: list.length }))}</button>` : g.all && !g.q ? `<button class="lnk more" type="button" data-all="">${esc(t("Show fewer"))}</button>` : ""}`;
}

/** Market card: search and filters around the rows (#mrows), which are redrawn alone. */
function market(model, names, g = {}) {
  const rows = goodsRows(model, names);
  const anyBase = rows.some((r) => r.vsBase !== null);
  const anyName = rows.some((r) => names.goodBase(r.id) !== null || !/^#\d+$/.test(r.name.split(" ").pop()));
  const filter = anyBase ? g.filter ?? "all" : "all";
  return `<h3>${esc(t("Market prices"))}<span>${esc(t("your market · {n} goods", { n: rows.length }))}</span></h3>
  <div class="gbar"><input type="search" data-q placeholder="${esc(t("Find a good"))}" aria-label="${esc(t("Find a good"))}" value="${esc(g.q ?? "")}">${Object.entries(FILTERS).map(([k, v]) => `<button class="chip" type="button" data-filter="${k}" aria-pressed="${k === filter}"${anyBase || k === "all" ? "" : " disabled"}>${esc(t(v))}</button>`).join("")}</div>
  <div id="mrows">${marketRows(model, names, g)}</div>
  <div class="note">${esc(anyBase ? t("Expensive and cheap: {x} or more above or below the base price (our own limit).", { x: `${PRICE_LIMIT * 100}%` }) : t("Expensive and Cheap need base prices: choose your game folder."))}${anyName ? "" : " " + esc(t("The save stores goods by number. Choose your game folder to see their names and base prices."))}</div>`;
}

/** Sorting, search and filters; the choices live in ui.goods so a new save keeps them. */
export function bind(root, model, names, ui = {}) {
  const card = root.querySelector("#market");
  if (!card) return;
  const set = (o) => {
    ui.goods = { ...ui.goods, ...o };
    card.querySelector("#mrows").innerHTML = marketRows(model, names, ui.goods);
    card.querySelectorAll("[data-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.filter === (ui.goods.filter ?? "all"))));
  };
  card.querySelector("[data-q]").addEventListener("input", (e) => set({ q: e.target.value }));
  card.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.filter) set({ filter: b.dataset.filter });
    else if (b.dataset.all !== undefined) set({ all: b.dataset.all === "1" });
    else if (b.dataset.sort) {
      const k = b.dataset.sort, g = ui.goods ?? {};
      set({ sort: k, dir: g.sort === k ? -g.dir : SORTS[k] });
      card.querySelector(`[data-sort="${k}"]`).focus(); // the button was redrawn
    }
  });
}

export function render(model, names, ui = {}) {
  const N = escNames(names);
  const C = model.country ?? {}, B = C.budget ?? {}, bb = B.bld ?? {};
  const inc = sumOrNull(B.weeklyIncome), exp = sumOrNull(B.weeklyExpenses);
  const ex = rows(bb.expenses), ic = rows(bb.incomes);
  const exMax = maxOf(ex.map((r) => r.v)), icMax = maxOf(ic.map((r) => r.v));

  const inv = Object.entries(B.investment ?? {}).filter(([, v]) => has(v)).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const queue = C.privateQueue ?? [];
  const taxed = (C.taxedGoods ?? []).map((g) => N.key(g)).join(", ") || esc(t("none"));

  return `
<div class="grid g4">
 <div class="card stat"><div class="v up">${fmt(inc)}</div><div class="l">${esc(t("Weekly income"))}</div><div class="s">${esc(t("sum of the save's weekly income entries; may include pass-through items"))}</div></div>
 <div class="card stat"><div class="v dn">${fmt(exp)}</div><div class="l">${esc(t("Weekly expenses"))}</div><div class="s">${esc(t("sum of the save's weekly expense entries; may include pass-through items"))}</div></div>
 <div class="card stat"><div class="v">${fmt(B.investmentPool)}</div><div class="l">${esc(t("Investment pool"))}</div></div>
 <div class="card stat"><div class="v">${has(B.avgProductivity) ? fixed(B.avgProductivity, 1) : NOT_IN_SAVE}</div><div class="l">${esc(t("Avg productivity"))}</div><div class="s">${esc(t("base wage {x}", { x: has(B.baseWage) ? B.baseWage.toFixed(0) : NOT_IN_SAVE }))}</div></div>
</div>
<div class="grid g2 gap">
 <div class="card"><h3>${t("Where the state's money goes")}<span>${esc(t("government buildings · weekly"))}</span></h3>
  <table><tr><th>${esc(t("Building"))}</th><th>${esc(t("Item"))}</th><th></th><th class="n">${esc(t("£/wk"))}</th></tr>${ex.slice(0, 14).map((r) => `<tr><td>${N.key(r.b)}</td><td style="font-size:12px;color:var(--muted)">${N.key(r.cat)}</td><td style="width:30%">${bar(ratio(r.v, exMax), "r")}</td><td class="n">${fmt(r.v)}</td></tr>`).join("")}</table>
  <div class="note">${esc(t("Total {x} a week across government buildings.", { x: fmt(bb.expense) }))}</div></div>
 <div class="card"><h3>${esc(t("Where it comes from"))}<span>${esc(t("taxes by building · weekly"))}</span></h3>
  <table><tr><th>${esc(t("Building"))}</th><th>${esc(t("Tax"))}</th><th></th><th class="n">${esc(t("£/wk"))}</th></tr>${ic.slice(0, 14).map((r) => `<tr><td>${N.key(r.b)}</td><td style="font-size:12px;color:var(--muted)">${N.key(r.cat)}</td><td style="width:30%">${bar(ratio(r.v, icMax))}</td><td class="n">${fmt(r.v)}</td></tr>`).join("")}</table>
  <div class="note">${esc(t("Total {x} a week from buildings.", { x: fmt(bb.income) }))} ${esc(t("Taxed goods:"))} ${taxed}.</div></div>
</div>
<div class="grid g2 gap">
 <div class="card" id="market">${market(model, names, ui.goods)}</div>
 <div class="card"><h3>${esc(t("Private investment"))}<span>${esc(t("top 10 · per week"))}</span></h3>
  <table>${inv.map(([b, v]) => `<tr><td>${N.key(b)}</td><td style="width:40%">${bar(ratio(v, inv[0][1]), "y")}</td><td class="n">${fmt(v)}</td></tr>`).join("")}</table>
  <h3 style="margin:16px -16px 10px">${esc(t("Private construction queue"))}<span>${queue.length}</span></h3>
  <table>${queue.slice(0, 8).map((q) => `<tr><td>${N.key(q.type)}</td><td>${stateName(model, N, q.state)}</td><td class="n">${esc(t("{x} left", { x: fmt(q.left) }))}</td></tr>`).join("")}</table></div>
</div>`;
}
