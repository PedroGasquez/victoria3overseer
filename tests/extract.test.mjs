import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Jomini } from "jomini";
import { parseSave } from "../src/parse.js";
import * as X from "../src/extract.js";
import { asArray, gameDate, rotateSeries } from "../src/extract.js";

const enc = (s) => new TextEncoder().encode(s);
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

let jomini;
before(async () => { jomini = await Jomini.initialize(); });

const SAVE = `SAV0100000000
meta_data={
	version="1.15.3"
	game_date=1840.3.2.6
	name="Tiny"
	rank=unrecognized_power
	flag={ color1=red }
}
country_manager={
	database={
		0=none
		7={
			definition="TNY"
			government="gov_chiefdom"
			budget={ weekly_income={ 1 2 } weekly_expenses={ 3 } money=10 }
			gdp={ sample_rate=28 channels={ 0={ index=1 values={ 5 6 4 } } } }
		}
		8={ definition="BIG" }
	}
}
states={ database={ } }
country_rankings={ country_rankings={ } }
interest_groups={ database={ 0={ name="ig_landowners" country=8 definition="ig_landowners" clout=0.5 pops={ 1 2 3 } } } }
laws={ database={ 0={ law=law_chiefdom country=7 active=yes } 1={ law=law_monarchy country=7 } 2={ law=law_monarchy country=8 active=yes } } }
pacts={ database={ } }
relations={ database={ } }
diplomatic_plays={ database={ } }
war_manager={ database={ } }
building_manager={ database={ } }
political_movement_manager={ database={ } }
player_manager={ database={ 0={ user="me" country=7 } } }
`;

describe("helpers", () => {
  test("asArray accepts single, array and missing", () => {
    assert.deepEqual(asArray(undefined), []);
    assert.deepEqual(asArray(null), []);
    assert.deepEqual(asArray(5), [5]);
    assert.deepEqual(asArray({ a: 1 }), [{ a: 1 }]);
    assert.deepEqual(asArray([1, 2]), [1, 2]);
  });

  test("gameDate turns jomini dates into Y.M.D", () => {
    assert.equal(gameDate("1857-12-27T05:00:00.000Z"), "1857.12.27");
    assert.equal(gameDate(new Date(Date.UTC(1836, 0, 1))), "1836.1.1");
    assert.equal(gameDate("1836.1.1"), "1836.1.1");
    assert.equal(gameDate("1857.12.27.6"), "1857.12.27");
    assert.equal(gameDate(undefined), null);
  });

  test("rotateSeries puts the oldest sample first", () => {
    assert.deepEqual(rotateSeries({ channels: { 0: { index: 1, values: [3, 1, 2] } } }), [1, 2, 3]);
    assert.deepEqual(rotateSeries({ channels: { 0: { index: 4, values: [3, 1, 2] } } }), [1, 2, 3]);
    assert.deepEqual(rotateSeries(undefined), []);
  });
});

describe("extractAllStates", () => {
  test("country states lists → [{region, country}] via the region lookup; missing regions skipped", () => {
    const db = { 0: "none", 7: { states: [1, 2] }, 8: { states: 3 }, 9: { definition: "X" } };
    const regions = { 1: "STATE_A", 2: "STATE_B", 3: "STATE_A" };
    assert.deepEqual(X.extractAllStates(db, (sid) => regions[sid]), [
      { region: "STATE_A", country: 7 }, { region: "STATE_B", country: 7 }, { region: "STATE_A", country: 8 },
    ]);
    assert.deepEqual(X.extractAllStates(db, () => undefined), []);
  });
  test("extractState: a count missing inside pop_statistics is 0 (the game omits zeros); no pop_statistics → null", () => {
    const s = X.extractState(1, { pop_statistics: { population_salaried_workforce: 40 } });
    assert.equal(s.salaried, 40);
    assert.equal(s.lower, 0);
    const none = X.extractState(1, {});
    for (const k of ["lower", "middle", "upper", "radicals", "loyalists", "unemployed", "salaried"]) assert.equal(none[k], null, k);
  });
});

describe("wars", () => {
  test("live player wars only; side from country_records or initiators; single participant accepted", () => {
    const db = {
      0: { dead: true, diplomatic_play: 9, war_participants: [{ country: 7, war_support: 1 }] },
      1: "none",
      2: { diplomatic_play: 5, war_participants: [{ diplomatic_play: 5, country: 7, war_support: 40 }, { diplomatic_play: 5, country: 8, war_support: 60 }] },
      3: { diplomatic_play: 6, war_participants: { diplomatic_play: 6, country: 7, war_support: 10 } },
      4: { diplomatic_play: 4, war_participants: [{ country: 1 }, { country: 2 }] },
    };
    const plays = {
      5: { initiator: 8, target: 7, country_records: [{ country: 7, side: "target" }, { country: 8, side: "initiator" }] },
      6: { initiator: 3, initiators: 7, target: 4 },
    };
    const wars = X.extractWars(X.playerWars(db, 7), plays);
    assert.deepEqual(wars, [
      { id: 2, sides: [{ country: 7, side: "target", warSupport: 40 }, { country: 8, side: "initiator", warSupport: 60 }] },
      { id: 3, sides: [{ country: 7, side: "initiator", warSupport: 10 }] },
    ]);
  });
});

describe("parseSave failure modes", () => {
  test("binary save → reason binary", () => {
    const r = parseSave(enc("SAV0103abcdef\n\x00\x01"), jomini);
    assert.deepEqual(r, { ok: false, reason: "binary" });
  });

  test("bad header → reason error, no throw", () => {
    const r = parseSave(enc("not a save"), jomini);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "error");
    assert.match(r.message, /SAV01/);
  });

  test("save cut mid-block → reason error, no throw", () => {
    const r = parseSave(enc(SAVE.slice(0, SAVE.indexOf("laws=") + 30)), jomini);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "error");
  });

  test("save cut cleanly between blocks (player present, later sections missing) → reason error naming them", () => {
    const cut = SAVE.slice(0, SAVE.indexOf("laws=")) + SAVE.slice(SAVE.indexOf("player_manager="));
    assert.ok(cut.includes("player_manager=") && !cut.includes("building_manager="));
    const r = parseSave(enc(cut), jomini);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "error");
    assert.match(r.message, /laws/);
    assert.match(r.message, /building_manager/);
  });

  test("player with no states and no states section → reason error naming states", () => {
    const r = parseSave(enc(SAVE.replace("states={ database={ } }\n", "")), jomini);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "error");
    assert.match(r.message, /missing section\(s\) states/);
  });

  test("save without a player → reason error", () => {
    const r = parseSave(enc("SAV0100000000\nmeta_data={ name=\"X\" }\n"), jomini);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "error");
  });
});

describe("synthetic save: player with no states", () => {
  let r;
  before(() => { r = parseSave(enc(SAVE), jomini); });

  test("parses ok with empty arrays", () => {
    assert.equal(r.ok, true, r.message);
    const m = r.model;
    assert.equal(m.playerId, 7);
    assert.equal(m.meta.name, "Tiny");
    assert.equal(m.meta.date, "1840.3.2");
    assert.deepEqual(m.meta.flagColors, ["red"]);
    assert.deepEqual(m.tags, { 7: "TNY", 8: "BIG" });
    for (const k of ["states", "buildings", "igs", "movements", "relations", "pacts", "greatPowers", "wars"]) {
      assert.deepEqual(m[k], [], k);
    }
    assert.deepEqual(m.laws, ["law_chiefdom"]);
    assert.deepEqual(m.country.budget.weeklyIncome, [1, 2]);
    assert.equal(m.country.budget.money, 10);
    assert.equal(m.country.budget.principal, null);
    assert.deepEqual(m.country.series.gdp, [6, 4, 5]);
    assert.deepEqual(m.country.series.prestige, []);
    assert.deepEqual(m.country.privateQueue, []);
  });
});

const REAL = "/mnt/user-data/uploads/debugmode.v3";
describe("real debug save (Spain)", { skip: !existsSync(REAL) }, () => {
  let r, m, ms;
  before(() => {
    const bytes = readFileSync(REAL);
    const t = performance.now();
    r = parseSave(bytes, jomini);
    ms = performance.now() - t;
    console.log(`# real save parseSave: ${ms.toFixed(0)} ms`);
    m = r.model;
  });

  test("parses ok in under 5 s", () => {
    assert.equal(r.ok, true, r.message);
    assert.ok(ms < 5000, `${ms} ms`);
  });
  test("player and meta", () => {
    assert.equal(m.playerId, 38);
    assert.equal(m.meta.name, "Kingdom of Spain");
    assert.equal(m.meta.date, "1857.12.27");
    assert.equal(m.meta.version, "1.15.3");
    assert.equal(m.meta.rank, "great_power");
    assert.equal(m.tags[38], "SPA");
    assert.equal(m.country.government, "gov_constitutional_kingdom");
  });
  test("states", () => {
    assert.equal(m.states.length, 20);
    const nc = m.states.find((s) => s.region === "STATE_NEW_CASTILE");
    assert.equal(nc.id, 471);
    assert.equal(nc.lower + nc.middle + nc.upper, 2447858);
    near(nc.infra, 371.32631);
  });
  test("interest groups", () => {
    assert.equal(m.igs.length, 8);
    const pb = m.igs.find((g) => g.definition === "ig_petty_bourgeoisie");
    near(pb.clout, 0.23667, 1e-9);
    assert.equal(pb.inGovernment, true);
    assert.deepEqual(pb.enabledTraits, ["ig_trait_middle_managers", "ig_trait_treasury_bonds"]);
  });
  test("laws in force (active=yes only, measured from save: 24)", () => {
    assert.equal(m.laws.length, 24);
    assert.ok(m.laws.includes("law_monarchy"));
    assert.ok(!m.laws.includes("law_slavery_banned"));
  });
  test("budget and series", () => {
    near(m.country.budget.principal, 16622167.54, 0.01);
    near(m.country.series.gdp.at(-1), 63759731.6, 0.01);
    assert.ok(m.country.budget.weeklyIncome.length > 0);
    near(m.country.budget.bld.incomes.income_taxes.building_iron_mine, 10303.38582, 1e-6);
    near(m.country.budget.investment.building_tooling_workshop, 40464.47594, 1e-6);
    near(m.country.prices[0], 75.80637, 1e-6);
    assert.equal(m.country.pop.population_by_strata, undefined);
    assert.equal(m.country.pop.total_wealth, 64519876);
    assert.deepEqual(m.country.taxedGoods, ["liquor", "tobacco", "luxury_furniture", "services", "sugar"]);
    assert.deepEqual(m.country.privateQueue[0], { type: "building_explosives_factory", state: 355, left: 140 });
  });
  test("buildings", () => {
    assert.equal(m.buildings.filter((b) => b.state === 471).length, 26);
    const ids = new Set(m.states.map((s) => s.id));
    assert.ok(m.buildings.every((b) => ids.has(b.state)));
  });
  test("diplomacy", () => {
    assert.equal(m.pacts.length, 10);
    assert.deepEqual(m.pacts[0], { first: 38, second: 178, action: "colony", start: "1836.1.1" });
    assert.equal(m.relations.length, 132);
    assert.equal(m.greatPowers.length, 8);
    assert.ok(m.greatPowers.some((g) => g.country === 38));
    assert.deepEqual(m.wars, []);
  });
  test("movements", () => {
    assert.equal(m.movements.length, 14);
    const rad = m.movements.find((x) => x.id === 16778070);
    assert.equal(rad.ideology, "ideology_radical_movement");
    near(rad.radicalism, 0.46178, 1e-9);
  });
  test("allStates: every state in the save as {region, country}, shared by all models", () => {
    assert.equal(m.allStates.length, 913);
    assert.ok(m.allStates.some((x) => x.region === "STATE_NEW_CASTILE" && x.country === 38));
    assert.equal(m.allStates.filter((x) => x.country === 38).length, 20);
    assert.ok(m.allStates.every((x) => typeof x.region === "string" && Number.isInteger(x.country)));
    assert.deepEqual(Object.keys(m.allStates[0]).sort(), ["country", "region"]);
  });
  test("state salaried workforce", () => {
    const nc = m.states.find((s) => s.region === "STATE_NEW_CASTILE");
    assert.ok(nc.salaried > 0 && nc.salaried < nc.lower + nc.middle + nc.upper, String(nc.salaried));
  });
  test("no pops arrays in the model", () => {
    const s = JSON.stringify(m);
    assert.ok(!/"(supporting_)?pops"/.test(s));
    assert.ok(s.length < 2_000_000, `model is ${s.length} bytes`);
  });
});
