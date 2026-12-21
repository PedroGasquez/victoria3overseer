import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { buildAlerts, LIMITS } from "../src/alerts.js";
import { brief } from "../src/brief.js";
import { fmt, pct, dateLabel } from "../src/format.js";
import { VIEW_KEYS } from "../src/route.js";
import { Names } from "../src/gamefiles.js";

const names = new Names();
const mk = (over = {}) => ({
  meta: { name: "Test", date: "1857.12.27", version: "1.15.3", rank: "great_power" },
  tags: { 3: "FRA" },
  country: {
    government: "gov_monarchy",
    budget: { weeklyIncome: [100, 50], weeklyExpenses: [120], credit: 1000, principal: 244, money: 0, bld: { incomes: { tax: { building_a: 5 } }, expenses: { wage: { building_b: 9 } } } },
    pop: { population_lower_strata: 10, population_middle_strata: 5, population_upper_strata: 1, population_radicals: 4, population_loyalists: 2, population_unemployed_workforce: 3, population_salaried_workforce: 30 },
    taxedGoods: ["grain"],
    series: { gdp: [1, 2000], literacy: [0.5], prestige: [], sol: [] },
  },
  states: [{ id: 1, region: "STATE_CATALONIA", lower: 10, middle: 5, upper: 1, radicals: 4, loyalists: 2, unemployed: 3 }],
  buildings: [
    { b: "building_textile_mills", state: 1, levels: 2, profit: -50 },
    { b: "building_government_administration", state: 1, levels: 1, profit: -90 },
    { b: "building_farm", state: 1, levels: 1, profit: null },
  ],
  igs: [{ definition: "ig_landowners", clout: 0.3, approval: -2, inGovernment: true, enabledTraits: [] }],
  laws: ["law_monarchy"],
  movements: [{ id: 1, ideology: "ideology_liberal", radicalism: 0.35 }],
  pacts: [{ first: 7, second: 3, action: "puppet", start: "1850.1.1" }],
  ...over,
});
const withBudget = (b) => { const m = mk(); m.country.budget = { ...m.country.budget, ...b }; return m; };

describe("buildAlerts", () => {
  test("debt alert shows pct used", () => {
    const a = buildAlerts(withBudget({ principal: 244, credit: 1000 }), names).find((x) => x.title === "In debt");
    assert.equal(a.sev, "lo");
    assert.match(a.detail, /24\.4%/);
  });
  test("no debt alert when principal is 0 or null", () => {
    assert.ok(!buildAlerts(withBudget({ principal: 0 }), names).some((x) => x.title === "In debt"));
    assert.ok(!buildAlerts(withBudget({ principal: null }), names).some((x) => x.title === "In debt"));
  });
  test("null credit: no pct, no NaN", () => {
    const a = buildAlerts(withBudget({ credit: null }), names).find((x) => x.title === "In debt");
    assert.match(a.detail, /not in save/);
    assert.doesNotMatch(a.detail, /NaN|%/);
  });
  test("other rules", () => {
    const al = buildAlerts(mk(), names);
    assert.match(al.find((x) => x.title === "Radical movement").detail, /Liberal at 35\.0%/);
    assert.match(al.find((x) => x.title === "Unhappy interest group").detail, /Landowners: approval -2/);
    const loss = al.find((x) => x.title === "Buildings losing money");
    assert.match(loss.detail, /^1 private building reports/);
    assert.match(loss.detail, /Textile Mills in Catalonia/);
    assert.doesNotMatch(loss.detail, /Administration/);
    assert.equal(al.find((x) => x.title === "Unemployment").sev, "lo"); // 3 of 33
  });
  test("null pop fields skip radicals and unemployment alerts", () => {
    const m = mk(); m.country.pop = {};
    const t = buildAlerts(m, names).map((x) => x.title);
    assert.ok(!t.includes("Radicals") && !t.includes("Unemployment"));
  });
});

describe("alert limits", () => {
  const sevOf = (m, title) => buildAlerts(m, names).find((x) => x.title === title)?.sev ?? null;
  const withPop = (pop) => { const m = mk(); m.country.pop = pop; return m; };
  const people = (radicals, loyalists) => withPop({
    population_lower_strata: 900, population_middle_strata: 90, population_upper_strata: 10,
    population_radicals: radicals, population_loyalists: loyalists,
  });

  test("debt: note below 50% of credit, watch from 50%, high from 80%", () => {
    for (const [principal, sev] of [[1, "lo"], [499, "lo"], [500, "md"], [799, "md"], [800, "hi"], [1200, "hi"]]) {
      assert.equal(sevOf(withBudget({ principal, credit: 1000 }), "In debt"), sev, String(principal));
    }
  });
  test("debt with no credit at all is high; with unknown credit a note", () => {
    const a = buildAlerts(withBudget({ credit: 0 }), names).find((x) => x.title === "In debt");
    assert.equal(a.sev, "hi");
    assert.doesNotMatch(a.detail, /Infinity|NaN|not in save/);
    assert.equal(sevOf(withBudget({ credit: null }), "In debt"), "lo");
  });
  test("radicals: watch from 10% of population, high from 20%", () => {
    for (const [r, sev] of [[99, null], [100, "md"], [199, "md"], [200, "hi"]]) {
      assert.equal(sevOf(people(r, 500), "Radicals"), sev, String(r));
    }
  });
  test("radicals: watch when they outnumber loyalists, even when few", () => {
    assert.equal(sevOf(people(20, 20), "Radicals"), null);
    assert.equal(sevOf(people(21, 20), "Radicals"), "md");
  });
  test("radicals: a missing loyalist or population count is not taken as 0", () => {
    assert.equal(sevOf(people(50, undefined), "Radicals"), null);
    const a = buildAlerts(people(100, undefined), names).find((x) => x.title === "Radicals");
    assert.equal(a.sev, "md");
    assert.doesNotMatch(a.detail, /not in save|NaN/);
    const b = buildAlerts(withPop({ population_radicals: 5, population_loyalists: 2 }), names).find((x) => x.title === "Radicals");
    assert.equal(b.sev, "md");
    assert.doesNotMatch(b.detail, /%|not in save|NaN/);
  });
  test("unemployment: note from 5% of the workforce (salaried + unemployed), watch from 10%", () => {
    for (const [u, sev] of [[0, null], [49, null], [50, "lo"], [99, "lo"], [100, "md"]]) {
      assert.equal(sevOf(withPop({ population_unemployed_workforce: u, population_salaried_workforce: 1000 - u }), "Unemployment"), sev, String(u));
    }
    assert.equal(sevOf(withPop({ population_unemployed_workforce: 5, population_salaried_workforce: null }), "Unemployment"), null);
    assert.equal(sevOf(withPop({ population_unemployed_workforce: 0, population_salaried_workforce: 0 }), "Unemployment"), null);
  });
  test("sorted high, watch, note; each has a rule and a page to open", () => {
    const al = buildAlerts(mk(), names);
    assert.deepEqual(al.map((a) => a.sev), ["hi", "hi", "md", "md", "lo", "lo"]);
    for (const a of al) {
      assert.ok(a.rule, a.title);
      assert.ok(VIEW_KEYS.includes(a.view), a.title);
    }
    assert.match(al.find((a) => a.title === "In debt").rule, new RegExp(`${LIMITS.debt.md * 100}%.*${LIMITS.debt.hi * 100}%`));
  });
  test("losing buildings point at the state of the worst one", () => {
    const m = mk();
    m.states.push({ id: 2, region: "STATE_VALENCIA" });
    m.buildings.push({ b: "building_railway", state: 2, levels: 1, profit: -80 });
    const a = buildAlerts(m, names).find((x) => x.title === "Buildings losing money");
    assert.equal(a.view, "states");
    assert.equal(a.stateId, 2);
  });
});

describe("brief", () => {
  test("json has header and only selected sections", () => {
    const j = JSON.parse(brief(mk(), names, { overview: true, diplomacy: true }, "json"));
    assert.deepEqual(Object.keys(j), ["name", "date", "version", "government", "overview", "diplomacy", "wars"]);
    assert.equal(j.name, "Test");
    assert.equal(j.overview.alerts.at(-2).title, "In debt");
    assert.deepEqual(Object.keys(j.overview.alerts[0]), ["sev", "title", "detail"]);
    assert.deepEqual(j.diplomacy[0], { action: "Puppet", from: "#7", to: "FRA", since: "1850.1.1" });
  });
  test("md respects selection and says not in save", () => {
    const m = withBudget({ credit: null });
    const md = brief(m, names, { overview: true }, "md");
    assert.match(md, /^# Test — 27 Dec 1857 \(Victoria 3 1\.15\.3\)\nGovernment: Monarchy · Great Power/);
    assert.match(md, /- Debt: 244 of not in save credit/);
    assert.match(md, /- Weekly: income 150, expenses 120, balance 30/);
    assert.doesNotMatch(md, /## Economy|## States/);
  });
  test("md full sections", () => {
    const md = brief(mk(), names, { overview: true, economy: true, states: true, politics: true, diplomacy: true }, "md");
    assert.match(md, /\| Catalonia \| 16 \| 4 \| 3 \| 3 \|/);
    assert.match(md, /- Taxed goods: Grain/);
    assert.match(md, /- Landowners: clout 30\.0%, approval -2 \(in government\)/);
    assert.match(md, /- Puppet: #7 → FRA since 1850\.1\.1/);
  });
  test("missing weekly data gives not in save, not 0", () => {
    const m = mk(); m.country.budget.weeklyIncome = [];
    assert.match(brief(m, names, { overview: true }, "md"), /income not in save, expenses 120, balance not in save/);
  });
});

test("format", () => {
  assert.equal(fmt(null), "not in save");
  assert.equal(fmt(12345), "12.3k");
  assert.equal(pct(0.244), "24.4%");
  assert.equal(pct(undefined), "not in save");
  assert.equal(dateLabel("1857.12.27"), "27 Dec 1857");
  assert.equal(dateLabel(null), null);
});
