import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { Jomini } from "jomini";
import { chooseTable, compareVersions } from "../src/tables.js";
import { binaryVersion } from "../src/binary.js";
import { parseSave } from "../src/parse.js";
import { warningText } from "../src/players.js";
import { findTables, MAX_TABLES } from "../build.mjs";
import { textToBinary, binarySave, bin } from "./binhelp.mjs";

const T = (...v) => v.map((version) => ({ version }));
describe("choosing a code table", () => {
  test("exact, else newest older, else oldest newer; unknown → newest", () => {
    const all = T("1.15.3", "1.9.0", "1.16.0");
    assert.equal(chooseTable(all, "1.9.0").version, "1.9.0");
    assert.equal(chooseTable(all, "1.15.9").version, "1.15.3");
    assert.equal(chooseTable(all, "1.17").version, "1.16.0");
    assert.equal(chooseTable(all, "1.8.7").version, "1.9.0");
    assert.equal(chooseTable(all, null).version, "1.16.0");
    assert.equal(chooseTable([], "1.0"), null);
  });
  test("versions compare numerically", () => assert.ok(compareVersions("1.9.0", "1.15.3") < 0 && compareVersions("1.15", "1.15.0") === 0));
  test("the build takes the newest few", () => {
    const f = ["1.9.0", "1.15.3", "1.16.0", "1.14.2"].map((v) => `vic3-${v}-tokens.json`);
    const got = findTables({}, { tables: f }).map((x) => x.split(/[\\/]/).at(-1));
    assert.equal(got.length, MAX_TABLES);
    assert.deepEqual(got, ["1.16.0", "1.15.3", "1.14.2"].map((v) => `vic3-${v}-tokens.json`));
  });
});

const SAVE = `meta_data={ version="1.15.3" game_date=1840.3.2.6 name="Tiny" playthrough_id="abc" }
country_manager={ database={ 7={ definition="TNY" } } }
states={ database={ } } country_rankings={ country_rankings={ } } interest_groups={ database={ } } laws={ database={ } } pacts={ database={ } }
relations={ database={ } } diplomatic_plays={ database={ } } war_manager={ database={ } } building_manager={ database={ } }
political_movement_manager={ database={ } } player_manager={ database={ 0={ user="me" country=7 } } }`;

describe("a binary save picks its table", () => {
  let jomini;
  before(async () => { jomini = await Jomini.initialize(); });
  const { bytes, table } = textToBinary(SAVE);
  test("version read without a table", () => {
    assert.equal(binaryVersion(bytes), "1.15.3");
    assert.equal(binaryVersion(bin().tok(0x1000).eq().i32(5).bytes()), null);
  });
  test("the matching one of several, no warning; the campaign id is read", () => {
    const wrong = { version: "1.16.0", tokens: {}, rawKeys: [] };
    const r = parseSave(binarySave(bytes), jomini, { tokens: [wrong, table] });
    assert.equal(r.ok, true, r.message);
    assert.equal(warningText(r.model), "");
    assert.equal(r.model.meta.playthrough, "abc");
  });
  test("no exact table: reads with the nearest and warns", () => {
    const r = parseSave(binarySave(bytes), jomini, { tokens: [{ ...table, version: "1.14.0" }] });
    assert.deepEqual(r.model.tableMismatch, { save: "1.15.3", table: "1.14.0" });
    assert.match(warningText(r.model), /1\.15\.3.*1\.14\.0/);
  });
  test("an empty list is like no table", () => assert.equal(parseSave(binarySave(bytes), jomini, { tokens: [] }).reason, "binary"));
});
