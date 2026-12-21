import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { takeSnapshot, dateOrder } from "../src/snapshot.js";
import { compareSnapshots, whyNot, changeText, eventLines } from "../src/compare.js";
import { createHistory, memoryStore, withFallback, snapshotKey, dateOfKey } from "../src/history.js";
import { buildAlerts } from "../src/alerts.js";
import { Names } from "../src/gamefiles.js";

const names = new Names();
const mk = (date = "1857.11.27", over = {}) => ({
  meta: { date, playthrough: "camp" }, playerId: 1, tags: { 1: "SPA", 2: "FRA", 3: "GBR" },
  country: {
    budget: { weeklyIncome: [100], weeklyExpenses: [80], principal: 200, credit: 1000 },
    pop: { population_lower_strata: 80, population_middle_strata: 15, population_upper_strata: 5, population_radicals: 20, population_loyalists: 30 },
    series: { gdp: [1, 1000], prestige: [50], literacy: [0.5] },
  },
  states: [{ id: 9, region: "STATE_VALENCIA" }],
  buildings: [{ b: "building_farm", state: 9, levels: 2, profit: 5 }, { b: "building_railway", state: 9, levels: 1, profit: -3 }, { b: "building_port", state: 9, levels: 1, profit: 4 }],
  laws: ["law_monarchy", "law_serfdom"], wars: [], ...over,
});

describe("snapshot", () => {
  test("keeps the figures; what the save lacks is null, never 0", () => {
    const s = takeSnapshot(mk());
    assert.equal(s.n.gdp, 1000);
    assert.equal(s.n.balance, 20);
    assert.equal(s.n.population, 100);
    assert.equal(s.n.levels, 4);
    assert.equal(s.n.unemployed, null);
    assert.deepEqual(s.buildings["9|building_farm"], [2, 5]);
  });
  test("no date or no tag → no snapshot", () => {
    assert.equal(takeSnapshot(mk(null)), null);
    assert.equal(takeSnapshot(mk("1857.1.1", { tags: {} })), null);
  });
  test("dates sort across month and year ends", () => {
    assert.ok(dateOrder("1857.9.30") < dateOrder("1857.10.1"));
    assert.ok(dateOrder("1857.12.31") < dateOrder("1858.1.1"));
  });
  test("survives storage (structured clone)", () => assert.deepEqual(structuredClone(takeSnapshot(mk())), takeSnapshot(mk())));
});

describe("compare", () => {
  const later = mk("1857.12.27", {
    laws: ["law_monarchy", "law_tenant_farmers"],
    wars: [{ id: 4, sides: [{ country: 1, side: "target" }, { country: 2, side: "initiator" }, { country: 3, side: "target" }] }],
    buildings: [{ b: "building_farm", state: 9, levels: 3, profit: -5 }, { b: "building_railway", state: 9, levels: 1, profit: 6 }, { b: "building_port", state: 9, levels: 1, profit: -4 }],
  });
  later.country.series.gdp = [1020];
  later.country.pop.population_radicals = null;
  const a = takeSnapshot(mk()), b = takeSnapshot(later);
  const d = compareSnapshots(a, b);

  test("figures change; one missing in either save is left out", () => {
    const gdp = d.figures.find((f) => f.key === "gdp");
    assert.equal(gdp.delta, 20);
    assert.equal(changeText(gdp), "+20 (+2.0%)");
    assert.ok(!d.figures.some((f) => f.key === "radicals"));
    assert.equal(changeText({ key: "literacy", share: true, delta: 0.012, before: 0.5 }), "+1.2 points");
    assert.equal(changeText({ key: "debt", delta: 5, before: 0 }), "+5");
  });
  test("laws, wars (only the other side) and private buildings", () => {
    assert.deepEqual(d.laws, { added: ["law_tenant_farmers"], removed: ["law_serfdom"] });
    assert.deepEqual(d.wars.started, [{ id: 4, foes: ["FRA"] }]);
    assert.deepEqual(d.buildings.toLoss.map((x) => x.b), ["building_farm"]);
    assert.deepEqual(d.buildings.toProfit.map((x) => x.b), ["building_railway"]);
    assert.ok(eventLines(d, later, names).some((l) => l.text === "Farm in Valencia now loses money (-5 a week)" && l.state === 9));
  });
  test("refused: other country, other campaign, same or earlier date", () => {
    assert.equal(whyNot({ ...a, tag: "FRA" }, b), "country");
    assert.equal(whyNot({ ...a, playthrough: "other" }, b), "campaign");
    assert.equal(whyNot({ ...a, playthrough: null }, b), "campaign");
    assert.equal(whyNot(b, b), "date");
    assert.equal(whyNot(b, a), "date");
    assert.equal(compareSnapshots(b, a), null);
  });
  test("sure only when the save names its campaign", () => {
    assert.equal(d.sure, true);
    assert.equal(compareSnapshots({ ...a, playthrough: null }, { ...b, playthrough: null }).sure, false);
  });
  test("alerts carry the trend", () => {
    const m = mk("1857.12.27");
    m.country.budget.principal = 300;
    const diff = compareSnapshots(a, takeSnapshot(m));
    const find = (al, title) => al.find((x) => x.title === title);
    assert.equal(find(buildAlerts(m, names, diff), "In debt").trend, "up");
    assert.equal(find(buildAlerts(m, names, diff), "Radicals").trend, null, "unchanged");
    assert.equal(find(buildAlerts(m, names), "In debt").trend, null);
  });
});

describe("history", () => {
  const snap = (date, over = {}) => ({ ...takeSnapshot(mk(date)), ...over });
  test("lists only earlier saves of the same campaign and country, oldest first", async () => {
    const h = createHistory(memoryStore());
    for (const s of [snap("1858.1.1"), snap("1857.2.1"), snap("1857.11.1"), snap("1850.1.1", { tag: "FRA" }), snap("1850.1.1", { playthrough: "x" })]) await h.record(s);
    assert.deepEqual((await h.before(snap("1857.12.1"))).map(dateOfKey), ["1857.2.1", "1857.11.1"]);
  });
  test("a campaign id that starts like another is not mixed in", async () => {
    const h = createHistory(memoryStore());
    await h.record(snap("1850.1.1", { playthrough: "campaign" }));
    assert.deepEqual(await h.before(snap("1860.1.1")), []);
  });
  test("same date replaces; above the limit the oldest go, never the new one", async () => {
    const store = memoryStore(), h = createHistory(store, 3);
    for (const y of [1850, 1851, 1851, 1852, 1853]) await h.record(snap(`${y}.1.1`));
    assert.deepEqual((await h.before(snap("1900.1.1"))).map(dateOfKey), ["1851.1.1", "1852.1.1", "1853.1.1"]);
    await h.record(snap("1840.1.1"));
    assert.ok(await h.get(snapshotKey(snap("1840.1.1"))));
  });
  test("clear keeps only the shown save", async () => {
    const h = createHistory(memoryStore()), now = snap("1857.1.1");
    for (const s of [snap("1850.1.1"), now, snap("1860.1.1")]) await h.record(s);
    await h.clear(now);
    assert.deepEqual((await h.before(snap("1900.1.1"))).map(dateOfKey), ["1857.1.1"]);
  });
  test("blocked storage falls back to memory", async () => {
    const no = async () => { throw new Error("blocked"); };
    const s = withFallback({ keys: no, get: no, put: no, delete: no });
    const h = createHistory(s);
    await h.record(snap("1850.1.1"));
    assert.equal((await h.before(snap("1851.1.1"))).length, 1);
    assert.equal(s.persistent(), false);
  });
});
