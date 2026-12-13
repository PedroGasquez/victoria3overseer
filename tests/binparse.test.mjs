import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { zipSync } from "fflate";
import { Jomini } from "jomini";
import { readEnvelope } from "../src/envelope.js";
import { parseSave, versionWarning } from "../src/parse.js";
import { textToBinary, binarySave, cat } from "./binhelp.mjs";

const enc = (s) => new TextEncoder().encode(s);
let jomini;
before(async () => { jomini = await Jomini.initialize(); });

const body = ({ players, meta = "", c7 = "", c8 = "" } = {}) => `meta_data={
	version="1.15.3"
	game_date=1840.3.2.6
	name="Tiny"
	rank=unrecognized_power
	flag={ color1=red ${meta} }
}
country_manager={
	database={
		0=none
		7={
			definition="TNY" ${c7}
			government="gov_chiefdom"
			budget={ weekly_income={ 1 2 } weekly_expenses={ 3 } money=10.5 }
			gdp={ sample_rate=28 channels={ 0={ index=1 values={ 5 6 4 } } } }
		}
		8={ definition="BIG" government="gov_big" ${c8} }
	}
}
states={ database={ } }
country_rankings={ country_rankings={ } }
interest_groups={ database={ 0={ name="ig_landowners" country=8 definition="ig_landowners" clout=0.5 } } }
laws={ database={ 0={ law=law_chiefdom country=7 active=yes } 2={ law=law_monarchy country=8 active=yes } } }
pacts={ database={ } }
relations={ database={ } }
diplomatic_plays={ database={ } }
war_manager={ database={ } }
building_manager={ database={ } }
political_movement_manager={ database={ } }
player_manager={ database={ ${players ?? '0={ user="me" country=7 }'} } }
`;
const textSave = (o) => enc("SAV0100000000\n" + body(o));

describe("envelope: binary gamestate on request", () => {
  test("type 01: the body is the binary gamestate", () => {
    const r = readEnvelope(enc("SAV0101abcdef\nxyz"), { binary: true });
    assert.equal(r.kind, "binary");
    assert.equal(new TextDecoder().decode(r.gamestate), "xyz");
  });
  test("type 03: the zip's gamestate entry", () => {
    const zip = zipSync({ gamestate: Uint8Array.of(1, 2, 3), meta: enc("x") });
    const r = readEnvelope(cat(enc("SAV0103ffff\n\x00\x01"), zip), { binary: true });
    assert.equal(r.kind, "binary");
    assert.deepEqual([...r.gamestate], [1, 2, 3]);
  });
  test("type 03 without zip data or without a gamestate entry → clear errors", () => {
    assert.throws(() => readEnvelope(enc("SAV0103ffff\n\x00\x01"), { binary: true }), /no zip data/);
    const zip = zipSync({ other: Uint8Array.of(1) });
    assert.throws(() => readEnvelope(cat(enc("SAV0103ffff\n"), zip), { binary: true }), /no gamestate entry/);
  });
  test("type 03 with a cut zip (autosave still being written) → Incomplete save", () => {
    const zip = zipSync({ gamestate: new Uint8Array(5000).map((_, i) => (i * 7919) % 251) }, { level: 0 });
    const cut = cat(enc("SAV0103ffff\n"), zip.subarray(0, zip.length - 1500));
    assert.throws(() => readEnvelope(cut, { binary: true }), /^Error: Incomplete save \(still being written\?\)/);
  });
  test("without the option, binary saves are not unpacked", () => {
    const zip = zipSync({ gamestate: Uint8Array.of(1, 2, 3) });
    assert.equal(readEnvelope(cat(enc("SAV0103ffff\n"), zip)).gamestate, null);
  });
});

describe("parseSave: binary saves", () => {
  const { bytes, table } = textToBinary(body());
  const save = binarySave(bytes);

  test("without a code table → reason binary (public build)", () => {
    assert.deepEqual(parseSave(save, jomini), { ok: false, reason: "binary" });
    assert.deepEqual(parseSave(save, jomini, {}), { ok: false, reason: "binary" });
  });

  test("zipped binary (03) without a table → reason binary", () => {
    const zipped = cat(enc("SAV0103ffff\n"), zipSync({ gamestate: bytes }));
    assert.equal(parseSave(zipped, jomini).reason, "binary");
  });

  test("with a table → same model as the text save, no warnings", () => {
    const t = parseSave(textSave(), jomini);
    const b = parseSave(save, jomini, { tokens: table });
    assert.equal(t.ok, true, t.message);
    assert.equal(b.ok, true, b.message);
    assert.deepEqual(b.model, t.model);
    assert.deepEqual(b.model.warnings, []);
    assert.equal(b.model.country.budget.money, 10.5);
    assert.equal(b.model.meta.date, "1840.3.2");
  });

  test("zipped binary (03) with a table parses", () => {
    const zipped = cat(enc("SAV0103ffff\n"), zipSync({ gamestate: bytes }));
    const r = parseSave(zipped, jomini, { tokens: table });
    assert.equal(r.ok, true, r.message);
    assert.equal(r.model.playerId, 7);
  });

  test("a table for another version: still read, with a warning", () => {
    const r = parseSave(save, jomini, { tokens: { ...table, version: "1.14.0" } });
    assert.equal(r.ok, true, r.message);
    assert.deepEqual(r.model.warnings, [
      "Binary save from game version 1.15.3; the code table is for 1.14.0 — some values may be missing.",
    ]);
    assert.equal(r.model.playerId, 7);
  });

  test("versionWarning", () => {
    assert.equal(versionWarning("1.15.3", "1.15.3"), null);
    assert.match(versionWarning("1.16.0", "1.15.3"), /^Binary save from game version 1\.16\.0; the code table is for 1\.15\.3/);
    assert.match(versionWarning(null, "1.15.3"), /game version unknown/);
  });

  test("a cut zipped binary save with a table → Incomplete save message", () => {
    const zip = zipSync({ gamestate: bytes }, { level: 0 });
    const r = parseSave(cat(enc("SAV0103ffff\n"), zip.subarray(0, zip.length - 200)), jomini, { tokens: table });
    assert.equal(r.ok, false);
    assert.match(r.message, /^Incomplete save \(still being written\?\)/);
  });

  test("garbage binary with a table → error, not a crash", () => {
    const r = parseSave(binarySave(Uint8Array.of(0x00, 0x10, 0x01)), jomini, { tokens: table });
    assert.equal(r.ok, false);
    assert.equal(r.reason, "error");
  });

  test("text saves carry an empty warnings list", () => {
    assert.deepEqual(parseSave(textSave(), jomini).model.warnings, []);
  });
});

describe("parseSave: multiplayer players", () => {
  const MP = '0={ user="first" country=8 } 1={ user="me" country=7 } 2={ user="dup" country=8 } 3={ user="gone" country=99 } 4={ user="zero" country=0 }';

  test("players: de-duplicated by country, existing countries only, in save order", () => {
    const r = parseSave(textSave({ players: MP }), jomini);
    assert.equal(r.ok, true, r.message);
    assert.deepEqual(r.model.players, [
      { user: "first", country: 8, tag: "BIG" },
      { user: "me", country: 7, tag: "TNY" },
    ]);
  });

  test("one parse builds a model per player country; model is models[defaultId]", () => {
    const r = parseSave(textSave({ players: MP }), jomini);
    assert.deepEqual(Object.keys(r.models).map(Number).sort(), [7, 8]);
    assert.equal(r.models[7].playerId, 7);
    assert.equal(r.models[8].playerId, 8);
    assert.deepEqual(r.models[8].laws, ["law_monarchy"]);
    assert.deepEqual(r.models[7].laws, ["law_chiefdom"]);
    assert.equal(r.models[8].igs.length, 1);
    assert.equal(r.models[8].country.government, "gov_big");
    assert.deepEqual(r.model, r.models[r.defaultId]);
    for (const m of Object.values(r.models)) assert.deepEqual(m.players, r.model.players);
  });

  test("default: first player when nothing else matches", () => {
    assert.equal(parseSave(textSave({ players: MP }), jomini).defaultId, 8);
  });

  test("default: the country whose name field matches meta.name", () => {
    const r = parseSave(textSave({ players: MP, c7: 'name="Tiny"' }), jomini);
    assert.equal(r.defaultId, 7);
    assert.equal(r.model.playerId, 7);
  });

  test("default: the tag named in the meta flag (sub_TAG_…) when it is a unique player tag", () => {
    assert.equal(parseSave(textSave({ players: MP, meta: 'sub={ parent="sub_TNY_coa" color1=blue }' }), jomini).defaultId, 7);
    // ambiguous (both tags) → first player
    assert.equal(parseSave(textSave({ players: MP, meta: 'sub={ parent="sub_TNY_BIG" }' }), jomini).defaultId, 8);
  });

  test("opts.preferTag wins when it is a player; ignored otherwise", () => {
    const save = textSave({ players: MP, c7: 'name="Tiny"' });
    assert.equal(parseSave(save, jomini, { preferTag: "BIG" }).defaultId, 8);
    assert.equal(parseSave(save, jomini, { preferTag: "XXX" }).defaultId, 7);
  });

  test("opts.playerId selects a player country", () => {
    const r = parseSave(textSave({ players: MP }), jomini, { playerId: 7, preferTag: "BIG" });
    assert.equal(r.defaultId, 7);
    assert.equal(r.model.playerId, 7);
  });

  test("metaCountry: the country meta_data describes (null when it cannot be told)", () => {
    assert.equal(parseSave(textSave(), jomini).model.metaCountry, 7);
    const none = parseSave(textSave({ players: MP }), jomini);
    assert.equal(none.models[8].metaCountry, null);
    const flag = parseSave(textSave({ players: MP, meta: 'sub={ parent="sub_TNY_coa" }' }), jomini, { preferTag: "BIG" });
    assert.equal(flag.defaultId, 8);
    assert.equal(flag.models[8].metaCountry, 7);
  });

  test("single player: players has one entry, defaultId is that country", () => {
    const r = parseSave(textSave(), jomini);
    assert.deepEqual(r.model.players, [{ user: "me", country: 7, tag: "TNY" }]);
    assert.equal(r.defaultId, 7);
    assert.deepEqual(Object.keys(r.models), ["7"]);
  });

  test("no player in an existing country → error as before", () => {
    const r = parseSave(textSave({ players: '0={ user="x" country=99 }' }), jomini);
    assert.equal(r.ok, false);
    assert.match(r.message, /not found|No player/);
  });
});
