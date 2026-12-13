// Real binary saves with the code table (tables/, else private/). Skipped when
// the saves or the table are absent.
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { Jomini } from "jomini";
import { parseSave } from "../src/parse.js";

// The code table: tables/ (in the repository), falling back to private/.
const tableIn = (dir) => {
  const u = new URL(`../${dir}/`, import.meta.url);
  const f = existsSync(u) ? readdirSync(u).find((x) => /^vic3-.*-tokens\.json$/.test(x)) : undefined;
  return f ? JSON.parse(readFileSync(new URL(f, u), "utf8")) : null;
};
const table = tableIn("tables") ?? tableIn("private");

const DEBUG = "/mnt/user-data/uploads/debugmode.v3";
const SPAIN = "/mnt/user-data/uploads/46b169cc-autosave_exit.v3";
const UK = "/mnt/user-data/uploads/b5a92cb3-autosave_exit.v3";
const within = (a, b, rel) => assert.ok(Math.abs(a - b) <= Math.abs(b) * rel, `${a} vs ${b} (±${rel * 100}%)`);

let jomini;
before(async () => { jomini = await Jomini.initialize(); });

describe("Spain: binary save vs its debug twin", { skip: !table || !existsSync(SPAIN) || !existsSync(DEBUG) }, () => {
  let b, d;
  before(() => {
    const t = performance.now();
    const r = parseSave(readFileSync(SPAIN), jomini, { tokens: table });
    console.log(`# Spain binary parseSave: ${(performance.now() - t).toFixed(0)} ms`);
    assert.equal(r.ok, true, r.message);
    b = r.model;
    d = parseSave(readFileSync(DEBUG), jomini).model;
  });
  test("same player, states and laws", () => {
    assert.equal(b.playerId, 38);
    assert.equal(d.playerId, 38);
    assert.equal(b.states.length, 20);
    assert.equal(b.laws.length, 24);
    assert.deepEqual([...b.laws].sort(), [...d.laws].sort());
    assert.equal(b.meta.name, "Kingdom of Spain");
    assert.equal(b.tags[38], "SPA");
  });
  test("GDP and debt within 0.1%, lower strata within 1%", () => {
    within(b.country.series.gdp.at(-1), d.country.series.gdp.at(-1), 0.001);
    within(b.country.budget.principal, d.country.budget.principal, 0.001);
    within(b.country.pop.population_lower_strata, d.country.pop.population_lower_strata, 0.01);
  });
  test("version matches the table: no warnings", () => {
    assert.deepEqual(b.warnings, []);
    assert.equal(b.meta.version, table.version);
  });
  test("without the table it is still 'binary'", () => {
    assert.equal(parseSave(readFileSync(SPAIN), jomini).reason, "binary");
  });
});

describe("United Kingdom: multiplayer binary save", { skip: !table || !existsSync(UK) }, () => {
  let r;
  before(() => {
    const t = performance.now();
    r = parseSave(readFileSync(UK), jomini, { tokens: table });
    console.log(`# UK binary parseSave: ${(performance.now() - t).toFixed(0)} ms`);
    assert.equal(r.ok, true, r.message);
  });
  test("the save owner (United Kingdom, id 1) is the default; Prussia (6) is a player", () => {
    assert.equal(r.defaultId, 1);
    assert.equal(r.model.playerId, 1);
    assert.equal(r.model.tags[1], "GBR");
    assert.equal(r.model.meta.name, "United Kingdom");
    const ids = r.model.players.map((p) => p.country);
    assert.ok(ids.includes(6));
    assert.equal(ids[0], 6);
    assert.equal(new Set(ids).size, ids.length, "de-duplicated");
    assert.deepEqual(Object.keys(r.models).map(Number).sort((a, b) => a - b), [...ids].sort((a, b) => a - b));
  });
  test("UK: GDP ≈ 40.95M, 28 states", () => {
    within(r.model.country.series.gdp.at(-1), 40.95e6, 0.001);
    assert.equal(r.model.states.length, 28);
  });
  test("allStates covers the whole world and is the same list in every model", () => {
    assert.ok(r.model.allStates.length > 800, String(r.model.allStates.length));
    assert.equal(r.model.allStates.filter((x) => x.country === 1).length, 28);
    assert.equal(r.models[6].allStates, r.model.allStates);
    assert.ok(r.model.states.some((s) => s.salaried > 0));
  });
  test("Prussia's model is its own", () => {
    const pru = r.models[6];
    assert.equal(pru.playerId, 6);
    assert.ok(pru.states.length > 0);
    assert.notDeepEqual(pru.states.map((s) => s.id), r.model.states.map((s) => s.id));
  });
  test("preferTag picks another player", () => {
    const tag = r.model.tags[6];
    assert.equal(parseSave(readFileSync(UK), jomini, { tokens: table, preferTag: tag }).defaultId, 6);
  });
});
