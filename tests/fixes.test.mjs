import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Names } from "../src/gamefiles.js";
import * as economy from "../src/views/economy.js";
import * as overview from "../src/views/overview.js";
import * as states from "../src/views/states.js";
import * as briefView from "../src/views/brief.js";
import { brief } from "../src/brief.js";
import { masthead } from "../src/views/common.js";

const base = () => ({
  playerId: 1, tags: { 1: "TNY" }, meta: { name: "Tiny" },
  country: {
    prices: { 0: 10, 1: 20, 2: 30, 3: 5 }, prevPrices: { 1: 10, 2: 29, 3: 5 },
    budget: { weeklyIncome: [100, 50], weeklyExpenses: [80] },
  },
  states: [
    { id: 4, region: "STATE_A", lower: 10, middle: 0, upper: 0 },
    { id: 9, region: "STATE_B", lower: 5, middle: 0, upper: 0 },
  ],
  buildings: [],
});

describe("economy: price sort", () => {
  test("biggest change first; goods with no previous price go last (after a 0% change)", () => {
    const html = economy.render(base(), new Names());
    const at = (i) => html.indexOf(`>Good #${i}<`);
    assert.ok(at(1) > 0 && at(2) > 0 && at(3) > 0 && at(0) > 0);
    assert.ok(at(1) < at(2) && at(2) < at(3) && at(3) < at(0), [0, 1, 2, 3].map(at).join(","));
  });
});

describe("weekly income/expenses are labelled as sums of the save's entries", () => {
  const NOTE = /sum of the save(&#39;|')s weekly (income|expense)/i;
  test("overview", () => assert.match(overview.render(base(), new Names()), /pass-through/));
  test("economy", () => {
    const h = economy.render(base(), new Names());
    assert.match(h, NOTE);
    assert.match(h, /pass-through/);
  });
  test("brief markdown and JSON", () => {
    const md = brief(base(), new Names(), { overview: true }, "md");
    assert.match(md, /pass-through/);
    const js = JSON.parse(brief(base(), new Names(), { overview: true }, "json"));
    assert.match(js.overview.weeklyNote, /pass-through/);
    assert.equal(js.overview.weeklyBalance, 70);
  });
});

describe("masthead version", () => {
  test("missing version → null (the kicker omits 'v…')", () => {
    assert.equal(masthead(base(), new Names()).version, null);
  });
  test("present version kept", () => {
    const m = base(); m.meta.version = "1.15.3";
    assert.equal(masthead(m, new Names()).version, "1.15.3");
  });
});

describe("UI choices survive a re-render", () => {
  test("states: the selected state id is rendered as selected with its detail", () => {
    const html = states.render(base(), new Names(), { stateId: 9 });
    assert.match(html, /<tr class="click sel" data-id="9">/);
    assert.doesNotMatch(html, /<tr class="click sel" data-id="4">/);
    assert.match(html, /id="sdet"><h3>STATE_B|id="sdet"><h3>[^<]*B/i);
  });
  test("states: unknown or no id → the most populous state", () => {
    for (const ui of [undefined, {}, { stateId: 777 }]) {
      assert.match(states.render(base(), new Names(), ui), /<tr class="click sel" data-id="4">/);
    }
  });
  test("brief: sections and format from ui", () => {
    const ui = { brief: { sections: { overview: false, economy: true, states: false, politics: false, diplomacy: false }, fmt: "json" } };
    const html = briefView.render(base(), new Names(), ui);
    assert.match(html, /data-s="overview">/);
    assert.match(html, /data-s="economy" checked>/);
    assert.match(html, /value="json" checked>/);
    assert.doesNotMatch(html, /value="md" checked>/);
    assert.match(html, /&quot;economy&quot;/);
    assert.doesNotMatch(html, /&quot;overview&quot;/);
  });
  test("brief: defaults without ui (all sections, Markdown)", () => {
    const html = briefView.render(base(), new Names());
    assert.match(html, /data-s="overview" checked>/);
    assert.match(html, /value="md" checked>/);
  });
});
