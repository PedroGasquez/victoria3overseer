import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { buildAlerts } from "../src/alerts.js";
import { brief } from "../src/brief.js";
import { fmt, pct, dateLabel } from "../src/format.js";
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
    assert.equal(a.sev, "hi");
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
    assert.match(loss.detail, /^1 private buildings/);
    assert.match(loss.detail, /Textile Mills in Catalonia/);
    assert.doesNotMatch(loss.detail, /Administration/);
    assert.equal(al.find((x) => x.title === "Unemployment").sev, "lo");
  });
  test("null pop fields skip radicals and unemployment alerts", () => {
    const m = mk(); m.country.pop = {};
    const t = buildAlerts(m, names).map((x) => x.title);
    assert.ok(!t.includes("Radicals") && !t.includes("Unemployment"));
  });
});

describe("brief", () => {
  test("json has header and only selected sections", () => {
    const j = JSON.parse(brief(mk(), names, { overview: true, diplomacy: true }, "json"));
    assert.deepEqual(Object.keys(j), ["name", "date", "version", "government", "overview", "diplomacy"]);
    assert.equal(j.name, "Test");
    assert.equal(j.overview.alerts[0].title, "In debt");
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
