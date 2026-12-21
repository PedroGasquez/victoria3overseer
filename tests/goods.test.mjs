import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { goodsRows, pickGoods, notableGoods } from "../src/goods.js";
import { Names } from "../src/gamefiles.js";
import { brief, questionText } from "../src/brief.js";
import * as economy from "../src/views/economy.js";
import { headline, coverData, coverName, wrapLines } from "../src/cover.js";

const names = new Names({}, [{ key: "grain", cost: 20 }, { key: "wood", cost: 20 }, { key: "açaí", cost: 40 }, { key: "iron", cost: null }]);
const model = { meta: { name: "Spain", date: "1857.1.1" }, playerId: 1, tags: { 1: "SPA" }, country: { prices: { 0: 25, 1: 15, 2: 40, 3: 9 }, prevPrices: { 0: 24, 1: 20, 2: 40 } } };
const ids = (l) => l.map((g) => g.id);
const rows = goodsRows(model, names);

describe("goods", () => {
  test("missing base or previous price is null", () => {
    assert.equal(rows[3].vsBase, null);
    assert.equal(rows[3].change, null);
    assert.equal(rows[0].vsBase, 0.25);
  });
  test("default order: biggest change either way, unknown last", () => assert.deepEqual(ids(pickGoods(rows)), [1, 0, 2, 3]));
  test("unknown values stay last in both directions", () => {
    assert.deepEqual(ids(pickGoods(rows, { sort: "vsBase", dir: 1 })), [1, 2, 0, 3]);
    assert.deepEqual(ids(pickGoods(rows, { sort: "vsBase", dir: -1 })), [0, 2, 1, 3]);
  });
  test("filters include the exact limit; search ignores case and accents", () => {
    assert.deepEqual(ids(pickGoods(rows, { filter: "expensive" })), [0]);
    assert.deepEqual(ids(pickGoods(rows, { filter: "cheap" })), [1]);
    assert.deepEqual(ids(pickGoods(rows, { q: " ACAI" })), [2]);
  });
  test("notable: by base price when known, else by change", () => {
    assert.equal(notableGoods(rows).byBase, true);
    const n = notableGoods(goodsRows(model, new Names()));
    assert.equal(n.byBase, false);
    assert.deepEqual(ids(n.goods), [1, 0, 2]);
  });
});

describe("economy view", () => {
  test("below base reads as below; choices survive a re-render", () => {
    const html = economy.render(model, names, { goods: { filter: "cheap", q: "wo" } });
    assert.match(html, /25\.0% below base/);
    assert.doesNotMatch(html, /over base|Grain/);
    assert.match(html, /value="wo"/);
  });
  test("no base prices: filters disabled, a remembered filter hides nothing", () => {
    const html = economy.render(model, new Names(), { goods: { filter: "cheap" } });
    assert.equal((html.match(/ disabled/g) ?? []).length, 2);
    assert.match(html, /Good #0/);
  });
  test("12 rows, then all", () => {
    const many = { country: { prices: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i, 1])) } };
    const count = (h) => (h.match(/<td>Good #/g) ?? []).length;
    assert.equal(count(economy.render(many, new Names())), 12);
    assert.equal(count(economy.render(many, new Names(), { goods: { all: true } })), 30);
  });
});

describe("brief: question, prices, wars", () => {
  const war = { ...model, wars: [{ id: 1, sides: [{ country: 1, side: "target", warSupport: 40 }, { country: 9, side: "initiator", warSupport: null }] }] };
  const all = { overview: true, economy: true, diplomacy: true };
  test("the question comes first; without one the brief starts as before", () => {
    assert.match(brief(war, names, all, "md", { question: "Why?" }), /^\*\*Question:\*\* Why\?\n\nBelow is the state/);
    assert.match(brief(war, names, all, "md"), /^# Spain/);
    assert.equal(questionText("own", "  "), null);
    assert.equal(questionText("none"), null);
    assert.equal(questionText("toString"), null);
    assert.match(questionText("debt"), /debt/);
  });
  test("Markdown and JSON carry the same prices and wars", () => {
    const md = brief(war, names, all, "md"), j = JSON.parse(brief(war, names, all, "json", { question: "Why?" }));
    assert.match(md, /- Grain: 25\.0 \(\+25\.0% against base\)/);
    assert.match(md, /SPA \(you\) \[Target, war support 40\], #9 \[Initiator, war support not in save\]/);
    assert.equal(j.economy.prices[0].good, "Grain");
    assert.equal(j.wars[0][1].warSupport, null);
    assert.equal(j.question, "Why?");
  });
});

describe("front page", () => {
  const diff = (o = {}) => ({ figures: [], laws: { added: [], removed: [] }, wars: { started: [], ended: [] }, buildings: { toLoss: [], toProfit: [] }, ...o });
  const gdp = (before, delta) => [{ key: "gdp", before, after: before + delta, delta }];
  test("each headline states the fact that made it", () => {
    const h = (d, m = model) => headline(m, names, d);
    assert.deepEqual(h(diff({ wars: { started: [{ id: 1, foes: ["FRA"] }], ended: [] }, laws: { added: ["law_x"], removed: [] } })), { fact: "war", text: "War with FRA!" });
    assert.equal(h(diff({ wars: { started: [], ended: [{ id: 1, foes: ["FRA"] }] } })).fact, "peace");
    assert.equal(h(diff({ laws: { added: ["law_free_trade"], removed: [] } })).text, "New law: Free Trade");
    assert.equal(h(diff({ figures: gdp(100, 2) })).text, "Economy grows 2.0%");
    assert.equal(h(diff({ figures: gdp(100, -2) })).text, "Economy shrinks 2.0%");
    assert.equal(h(null).fact, "none");
    assert.equal(h(null, { country: { series: { gdp: [5e6] } } }).text, "GDP stands at £5.00M");
  });
  test("missing data says so; the player's name is never used", () => {
    const d = coverData({ ...model, players: [{ user: "SecretUser", country: 1 }] }, names);
    assert.deepEqual(d.stats.map((s) => s[1]), Array(4).fill("not in save"));
    assert.ok(!JSON.stringify(d).includes("SecretUser"));
  });
  test("file name and line wrapping", () => {
    assert.equal(coverName({ country: "República de Ñ/..", date: "1 Jan 1857" }), "republica-de-n-1-jan-1857-gazette.png");
    assert.deepEqual(wrapLines((s) => s.length, "aa bb cccccccc d", 5), ["aa bb", "cccccccc", "d"]);
  });
});
