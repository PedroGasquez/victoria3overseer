// The tools on synthetic saves only: there is no real save in the repository.
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { Jomini } from "jomini";
import { learnTokens } from "../tools/learn-tokens.mjs";
import { demoJson, pack, sizeInPage } from "../tools/make-demo.mjs";
import { binaryToText } from "../src/binary.js";
import { parseSave } from "../src/parse.js";
import { buildHtml } from "../build.mjs";
import { textToBinary, bin } from "./binhelp.mjs";

const enc = (s) => new TextEncoder().encode(s);
const SAVE = `meta_data={ version="1.15.3" game_date=1840.3.2.6 name="Tiny" rank=great_power ironman=no }
country_manager={ database={ 0=none 7={ definition="TNY" government=gov_x budget={ money=10.5 credit=-3 weekly_income={ 1 2.5 } } } 8={ definition="BIG" } } }
laws={ database={ 0={ law=law_a country=7 active=yes } 1={ law=law_b country=7 } } }
player_manager={ database={ 0={ user="SecretUser" country=7 } } }`;

describe("learn-tokens", () => {
  const { bytes, table } = textToBinary(SAVE);
  test("a perfect pair gives back the whole table", () => {
    const r = learnTokens(bytes, enc(SAVE));
    assert.deepEqual(r.tokens, Object.fromEntries(Object.entries(table.tokens)));
    assert.equal(r.stats.conflicting, 0);
  });
  test("saves that differ a little: blocks of other sizes, other numbers; nothing learned wrong", () => {
    const other = SAVE.replace("8={ definition=\"BIG\" }", "8={ definition=\"BIG\" } 9={ definition=\"NEW\" extra_word=1 }")
      .replace("money=10.5", "money=11.5").replace(" 1={ law=law_b country=7 }", "");
    const r = learnTokens(bytes, enc(other));
    for (const [id, name] of Object.entries(r.tokens)) assert.equal(name, table.tokens[id], id);
    for (const w of ["meta_data", "country_manager", "definition", "budget", "money", "law", "active"]) assert.ok(Object.values(r.tokens).includes(w), w);
  });
  test("tells raw integers from fixed-point numbers, and the result decodes the save", () => {
    const b = bin().tok(0x1000).eq().f64(1234500).tok(0x1001).eq().f64(42).tok(0x1002).eq().open().tok(0x1003).eq().f64(7).close().bytes();
    const text = "gdp=12.345 count=42 pops={ total=7 }";
    const { stats, ...t } = learnTokens(b, enc(text));
    assert.deepEqual(t.rawKeys, ["count"]);
    assert.deepEqual(t.rawTotalUnder, ["pops"]);
    assert.equal(new TextDecoder().decode(binaryToText(b, t)).replace(/ = /g, "="), text);
  });
  test("a cut save is refused", () => assert.throws(() => learnTokens(bytes, enc(SAVE.slice(0, -4))), /ends inside a block/));
});

describe("make-demo", () => {
  let model;
  before(async () => {
    const rest = ["states", "interest_groups", "pacts", "relations", "war_manager", "building_manager", "political_movement_manager", "diplomatic_plays"].map((k) => `${k}={ database={ } }`).join("\n");
    const r = parseSave(enc(`SAV0100000000\n${SAVE}\n${rest}\ncountry_rankings={ country_rankings={ } }\n`), await Jomini.initialize());
    assert.equal(r.ok, true, r.message);
    model = r.model;
  });
  test("removes the player's name and keeps the country", () => {
    assert.equal(model.players[0].user, "SecretUser");
    const j = demoJson(model, ["grain"]);
    assert.ok(!j.includes("SecretUser"));
    assert.equal(JSON.parse(j).model.country.budget.money, 10.5);
    assert.deepEqual(JSON.parse(j).goods, [{ key: "grain", cost: null }]);
  });
  test("the build carries it, unpacked to the same text; without it there is no example", async () => {
    const j = demoJson(model), gz = pack(j);
    assert.equal(gunzipSync(gz).toString(), j);
    const b64 = gz.toString("base64");
    assert.equal(b64.length, sizeInPage(gz));
    assert.ok((await buildHtml({ demo: gz })).includes(b64));
    assert.ok(!(await buildHtml({ demo: null })).includes(b64));
  });
});
