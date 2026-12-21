import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Jomini } from "jomini";
import { parseSave } from "../src/parse.js";
import { Names } from "../src/gamefiles.js";
import * as overview from "../src/views/overview.js";
import * as economy from "../src/views/economy.js";
import * as states from "../src/views/states.js";
import * as politics from "../src/views/politics.js";
import * as diplomacy from "../src/views/diplomacy.js";
import * as briefView from "../src/views/brief.js";
import { masthead, flagColor, esc, countryName } from "../src/views/common.js";

const enc = (s) => new TextEncoder().encode(s);

// Smallest valid save: every required section, a player (7) with no states,
// buildings, laws in force or series beyond a short GDP.
const EMPTY = `SAV0100000000
meta_data={ version="1.15.3" game_date=1840.3.2.6 name="Tiny" rank=unrecognized_power flag={ color1=red } }
country_manager={ database={ 0=none 7={ definition="TNY" government="gov_chiefdom" budget={ money=10 } } 8={ definition="BIG" } } }
states={ database={ } }
country_rankings={ country_rankings={ } }
interest_groups={ database={ } }
laws={ database={ } }
pacts={ database={ } }
relations={ database={ } }
diplomatic_plays={ database={ } }
war_manager={ database={ } }
building_manager={ database={ } }
political_movement_manager={ database={ } }
player_manager={ database={ 0={ user="me" country=7 } } }
`;

const VIEWS = {
  overview: [overview, ["GDP", "Weekly balance", "Debt", "Population", "Gross Domestic Product", "Needs attention", "Society", "Government", "Prestige"]],
  economy: [economy, ["Weekly income", "Weekly expenses", "Investment pool", "Avg productivity", "Where the state's money goes", "Where it comes from", "Market prices", "Private investment", "Private construction queue"]],
  states: [states, ["Your states"]],
  politics: [politics, ["Laws in force", "Interest groups", "Political movements"]],
  diplomacy: [diplomacy, ["Great powers", "Pacts &amp; actions", "Relations", "Wars"]],
  brief: [briefView, ["Sections", "Status brief", "Copy"]],
};

function checkAll(model, names) {
  for (const [name, [mod, titles]] of Object.entries(VIEWS)) {
    const html = mod.render(model, names);
    assert.equal(typeof html, "string", name);
    for (const t of titles) assert.ok(html.includes(t), `${name}: missing "${t}"`);
    assert.doesNotMatch(html, /undefined|NaN|Infinity/, `${name}: bad value`);
  }
}

let jomini;
before(async () => { jomini = await Jomini.initialize(); });

describe("views on the empty synthetic save", () => {
  let model;
  before(() => {
    const r = parseSave(enc(EMPTY), jomini);
    assert.equal(r.ok, true, r.message);
    model = r.model;
    assert.equal(model.states.length, 0);
  });
  test("every view renders its cards with no undefined/NaN", () => checkAll(model, new Names()));
  test("missing values print 'not in save'", () => {
    assert.match(overview.render(model, new Names()), /not in save/);
  });
  test("states view says there are no states", () => {
    assert.match(states.render(model, new Names()), /No states/);
  });
  test("masthead falls back to the tag-free meta name, flag maps named colour", () => {
    const m = masthead(model, new Names());
    assert.equal(m.title, "Tiny");
    assert.match(m.dateline, /2 Mar 1840/);
    assert.equal(m.version, "1.15.3");
    assert.equal(m.flag[0], flagColor("red"));
    assert.equal(m.flag[1], "var(--paper)");
  });
});

describe("helpers", () => {
  test("flagColor: named colours, rgb lists, fallback", () => {
    assert.match(flagColor("yellow"), /^#/);
    assert.equal(flagColor([255, 0, 0]), "rgb(255,0,0)");
    assert.equal(flagColor({ rgb: [1, 0.5, 0] }), "rgb(255,128,0)");
    assert.equal(flagColor("no_such_colour"), null);
    assert.equal(flagColor(null), null);
  });
  test("esc escapes HTML", () => assert.equal(esc(`<a href="x">&`), "&lt;a href=&quot;x&quot;&gt;&amp;"));
});

const REAL = "/mnt/user-data/uploads/debugmode.v3";
describe("views on the real debug save (Spain)", { skip: !existsSync(REAL) }, () => {
  let model;
  before(() => {
    const r = parseSave(readFileSync(REAL), jomini);
    assert.equal(r.ok, true, r.message);
    model = r.model;
  });
  test("every view renders its cards with no undefined/NaN", () => checkAll(model, new Names()));
  test("no hard-coded Spain: player shown by tag without game files", () => {
    const html = diplomacy.render(model, new Names());
    assert.match(html, /SPA \(you\)/);
    assert.doesNotMatch(html, /Spain/);
  });
  test("goods: Good #N without game files; names and over-base with them", () => {
    assert.match(economy.render(model, new Names()), /Good #\d+/);
    const goods = Array.from({ length: 60 }, (_, i) => ({ key: `good_${i}`, cost: 10 }));
    const html = economy.render(model, new Names({ good_0: "Ammunition" }, goods));
    assert.doesNotMatch(html, /Good #\d+/);
    assert.match(html, /over base/);
  });
  test("states view lists 20 states and a detail card", () => {
    const html = states.render(model, new Names());
    assert.equal((html.match(/<tr class="click( sel)?"/g) ?? []).length, 20);
    assert.match(html, /New Castile/);
  });
  test("brief view textarea holds the Markdown brief", () => {
    assert.match(briefView.render(model, new Names()), /# Kingdom of Spain/);
  });
});

describe("hostile names are escaped in every view", () => {
  const X = `<img src=x onerror=alert(1)>`;
  const model = {
    meta: { name: X, date: "1857.12.27", version: X, rank: X, flagColors: [X, null] },
    playerId: 1,
    tags: { 1: X, 2: X },
    country: { government: X, budget: { investment: { [X]: 5 }, bld: { incomes: { [X]: { [X]: 3 } }, expenses: { [X]: { [X]: 4 } } } },
      prices: { 0: 2 }, prevPrices: { 0: 1 }, pop: {}, taxedGoods: [X], privateQueue: [{ type: X, state: 9, left: 1 }], series: {} },
    states: [{ id: 9, region: X, lower: 1, middle: 1, upper: 1, radicals: 0, loyalists: 0, unemployed: 0 }],
    buildings: [{ b: X, state: 9, levels: 1, profit: -5 }],
    igs: [{ definition: X, clout: 0.5, approval: -1, inGovernment: true, enabledTraits: [X] }],
    laws: [X],
    movements: [{ id: 1, ideology: X, radicalism: 0.5 }],
    relations: [{ other: 2, relations: 10 }],
    pacts: [{ first: 1, second: 2, action: X, start: X }],
    greatPowers: [{ country: 2, score: 1, prestige: 1 }],
    wars: [{ id: 1, sides: [{ country: 2, side: X, warSupport: 1 }] }],
  };
  const names = new Names({ [X]: X }, [{ key: X, cost: 1 }]);
  for (const [name, [mod]] of Object.entries(VIEWS)) {
    test(`${name}: raw tag never appears`, () => {
      const html = mod.render(model, names);
      assert.ok(!html.includes("<img"), `${name} leaked raw HTML`);
      assert.ok(html.includes("&lt;img"), `${name} did not render the escaped name at all`);
    });
  }
  test("states detail escapes too", () => assert.ok(!states.detail(model, names, 9).includes("<img")));
  test("hostile tags without game files (Names.country returns the raw tag)", () => {
    for (const [name, [mod]] of Object.entries(VIEWS)) {
      const html = mod.render(model, new Names());
      assert.ok(!html.includes("<img"), `${name} leaked a raw tag`);
    }
  });
  test("countryName escapes the name itself (raw Names in, HTML out)", () => {
    assert.equal(countryName(model, new Names(), 2), "&lt;img src=x onerror=alert(1)&gt;");
    assert.equal(countryName(model, new Names(), 77), "#77");
  });
});

describe("states: building levels", () => {
  const base = { meta: {}, playerId: 1, tags: {}, country: {}, igs: [], laws: [], movements: [], relations: [], pacts: [], greatPowers: [], wars: [] };
  const st = { id: 9, region: "STATE_X", lower: 1, middle: 0, upper: 0, radicals: 0, loyalists: 0, unemployed: 0 };
  const levelsCell = (html) => html.match(/<tr class="click( sel)?"[\s\S]*?<\/tr>/)[0].match(/<td class="n">([^<]*)<\/td><\/tr>$/)[1];
  test("unknown levels → not in save, never 0", () => {
    const html = states.render({ ...base, states: [st], buildings: [{ b: "building_farm", state: 9, levels: null, profit: 1 }] }, new Names());
    assert.equal(levelsCell(html), "not in save");
  });
  test("no buildings → 0 levels (a real zero)", () => {
    assert.equal(levelsCell(states.render({ ...base, states: [st], buildings: [] }, new Names())), "0");
  });
});

describe("states: population absent from the save", () => {
  const base = { meta: {}, playerId: 1, tags: {}, country: {}, igs: [], laws: [], movements: [], relations: [], pacts: [], greatPowers: [], wars: [], buildings: [] };
  const none = { id: 9, region: "STATE_X", lower: null, middle: null, upper: null, radicals: null, loyalists: null, unemployed: null };
  test("null counts → 'not in save' for pops, never 0 or NaN", () => {
    const html = states.render({ ...base, states: [none, { ...none, id: 10, lower: 5, middle: 0, upper: 0 }] }, new Names());
    const row9 = html.match(/<tr class="click[^"]*" data-id="9">[\s\S]*?<\/tr>/)[0];
    assert.equal(row9.match(/<\/div><\/td><td class="n">([^<]*)<\/td>/)[1], "not in save", "pops cell");
    assert.doesNotMatch(html, /NaN|undefined/);
    assert.ok(html.indexOf('data-id="10"') < html.indexOf('data-id="9"'), "known population sorts first");
  });
});

describe("overview alerts", () => {
  const model = {
    country: { budget: { principal: 900, credit: 1000 } },
    states: [{ id: 4, region: "STATE_VALENCIA" }],
    buildings: [{ b: "building_railway", state: 4, levels: 1, profit: -5 }],
  };
  test("link to their page and show their rule", () => {
    const html = overview.render(model, new Names());
    assert.match(html, /<a class="t" href="#economy" data-view="economy">In debt<\/a>/);
    assert.match(html, /<a class="t" href="#states" data-view="states" data-state="4">Buildings losing money<\/a>/);
    assert.match(html, /high from 80%/);
    assert.match(html, /not the game(&#39;|')s/);
  });
  test("a click asks the app to open the page; Ctrl+click is left to the browser", () => {
    const events = [];
    const link = { dataset: { view: "states", state: "4" }, addEventListener(_, fn) { this.click = fn; } };
    const root = { querySelectorAll: () => [link], dispatchEvent: (e) => events.push(e) };
    overview.bind(root);
    let prevented = 0;
    const ev = (o = {}) => ({ button: 0, preventDefault: () => prevented++, ...o });
    link.click(ev({ ctrlKey: true }));
    assert.equal(events.length + prevented, 0);
    link.click(ev());
    delete link.dataset.state;
    link.click(ev());
    assert.equal(prevented, 2);
    assert.deepEqual(events.map((e) => [e.type, e.detail]), [["openview", { view: "states", stateId: 4 }], ["openview", { view: "states", stateId: null }]]);
  });
});
