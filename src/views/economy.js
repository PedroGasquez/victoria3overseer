import { escNames, fmt, pct, has, sumOrNull, ratio, bar, stateName, NOT_IN_SAVE } from "./common.js";

// Biggest absolute change first; goods with no previous price (c null) go last.
const changeKey = (g) => (g.c == null ? -1 : Math.abs(g.c));

const rows = (obj) =>
  Object.entries(obj ?? {})
    .flatMap(([cat, vals]) => Object.entries(vals ?? {}).map(([b, v]) => ({ cat, b, v })))
    .filter((r) => has(r.v))
    .sort((a, b) => b.v - a.v);

const maxOf = (a) => (a.length ? Math.max(...a) : null);
const chg = (c) => (has(c) ? `${c >= 0 ? "+" : ""}${pct(c)}` : NOT_IN_SAVE);

export function render(model, names) {
  const N = escNames(names);
  const C = model.country ?? {}, B = C.budget ?? {}, bb = B.bld ?? {};
  const inc = sumOrNull(B.weeklyIncome), exp = sumOrNull(B.weeklyExpenses);
  const ex = rows(bb.expenses), ic = rows(bb.incomes);
  const exMax = maxOf(ex.map((r) => r.v)), icMax = maxOf(ic.map((r) => r.v));

  const goods = Object.entries(C.prices ?? {}).map(([k, v]) => {
    const id = +k, prev = C.prevPrices?.[k], base = names.goodBase(id);
    const c = ratio(v, prev);
    const ob = ratio(v, base);
    return { id, v, c: has(c) ? c - 1 : null, ob: has(ob) ? ob - 1 : null };
  });
  const anyBase = goods.some((g) => has(g.ob));
  const anyName = goods.some((g) => names.goodBase(g.id) !== null || !/^Good #/.test(names.good(g.id)));
  goods.sort((a, b) => changeKey(b) - changeKey(a));

  const inv = Object.entries(B.investment ?? {}).filter(([, v]) => has(v)).sort((a, b) => b[1] - a[1]).slice(0, 10);
  const queue = C.privateQueue ?? [];
  const taxed = (C.taxedGoods ?? []).map((g) => N.key(g)).join(", ") || "none";

  return `
<div class="grid g4">
 <div class="card stat"><div class="v up">${fmt(inc)}</div><div class="l">Weekly income</div><div class="s">sum of the save's weekly income entries; may include pass-through items</div></div>
 <div class="card stat"><div class="v dn">${fmt(exp)}</div><div class="l">Weekly expenses</div><div class="s">sum of the save's weekly expense entries; may include pass-through items</div></div>
 <div class="card stat"><div class="v">${fmt(B.investmentPool)}</div><div class="l">Investment pool</div></div>
 <div class="card stat"><div class="v">${has(B.avgProductivity) ? B.avgProductivity.toFixed(1) : NOT_IN_SAVE}</div><div class="l">Avg productivity</div><div class="s">base wage ${has(B.baseWage) ? B.baseWage.toFixed(0) : NOT_IN_SAVE}</div></div>
</div>
<div class="grid g2" style="margin-top:22px">
 <div class="card"><h3>Where the state's money goes<span>government buildings · weekly</span></h3>
  <table><tr><th>Building</th><th>Item</th><th></th><th class="n">£/wk</th></tr>${ex.slice(0, 14).map((r) => `<tr><td>${N.key(r.b)}</td><td style="font-size:12px;color:var(--muted)">${N.key(r.cat)}</td><td style="width:30%">${bar(ratio(r.v, exMax), "r")}</td><td class="n">${fmt(r.v)}</td></tr>`).join("")}</table>
  <div class="note">Total ${fmt(bb.expense)} a week across government buildings.</div></div>
 <div class="card"><h3>Where it comes from<span>taxes by building · weekly</span></h3>
  <table><tr><th>Building</th><th>Tax</th><th></th><th class="n">£/wk</th></tr>${ic.slice(0, 14).map((r) => `<tr><td>${N.key(r.b)}</td><td style="font-size:12px;color:var(--muted)">${N.key(r.cat)}</td><td style="width:30%">${bar(ratio(r.v, icMax))}</td><td class="n">${fmt(r.v)}</td></tr>`).join("")}</table>
  <div class="note">Total ${fmt(bb.income)} a week from buildings. Taxed goods: ${taxed}.</div></div>
</div>
<div class="grid g2" style="margin-top:22px">
 <div class="card"><h3>Market prices<span>your market · ${goods.length} goods</span></h3>
  <table><tr><th>Good</th><th class="n">Price</th><th class="n">Change</th>${anyBase ? `<th class="n">Vs base</th>` : ""}</tr>${goods.slice(0, 12).map((g) => `<tr><td>${N.good(g.id)}</td><td class="n">${g.v.toFixed(1)}</td><td class="n ${has(g.c) ? (g.c >= 0 ? "up" : "dn") : ""}">${chg(g.c)}</td>${anyBase ? `<td class="n">${has(g.ob) ? chg(g.ob) + " over base" : NOT_IN_SAVE}</td>` : ""}</tr>`).join("")}</table>
  ${anyName ? "" : `<div class="note">The save stores goods by number. Choose your game folder to see their names and base prices.</div>`}</div>
 <div class="card"><h3>Private investment<span>top 10 · per week</span></h3>
  <table>${inv.map(([b, v]) => `<tr><td>${N.key(b)}</td><td style="width:40%">${bar(ratio(v, inv[0][1]), "y")}</td><td class="n">${fmt(v)}</td></tr>`).join("")}</table>
  <h3 style="margin:16px -16px 10px">Private construction queue<span>${queue.length}</span></h3>
  <table>${queue.slice(0, 8).map((q) => `<tr><td>${N.key(q.type)}</td><td>${stateName(model, N, q.state)}</td><td class="n">${fmt(q.left)} left</td></tr>`).join("")}</table></div>
</div>`;
}
