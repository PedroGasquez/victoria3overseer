import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { deflateSync, strToU8 } from "fflate";
import { setLang } from "../src/i18n.js";
import { matchFromHash, viewFromHash } from "../src/route.js";
import { MAX, newMatch, cleanMatch, isBlank, startOf, whenText, counts, repeated, isRepeated, statusText, inviteText, encodeMatch, decodeMatch } from "../src/match.js";

const match = (over = {}) => cleanMatch({
  name: "Domingo", date: "2026-12-27", time: "20:00", version: "1.15.3", mods: "", rules: "Sem guerra\naté 1846",
  rows: [{ player: "Ana", country: "França", sure: true }, { player: "Bruno", country: "Prússia" }, { player: "", country: "Japão" }], ...over,
});
const pack = (x) => Buffer.from(deflateSync(strToU8(JSON.stringify(x)))).toString("base64url");

describe("match data", () => {
  after(() => setLang("en"));
  test("a new match is blank; one typed field is enough to keep it", () => {
    assert.ok(isBlank(newMatch()));
    assert.ok(!isBlank({ ...newMatch(), rules: "x" }));
    assert.ok(!isBlank({ ...newMatch(), rows: [{ player: "", country: "Peru", sure: false }] }));
  });
  test("cleanMatch survives anything and cuts long text", () => {
    for (const x of [null, 3, "a", [], { rows: 5 }, { rows: [null, 1] }, { date: {}, name: 7 }]) {
      const m = cleanMatch(x);
      assert.equal(typeof m.name, "string");
      assert.ok(Array.isArray(m.rows));
    }
    const m = cleanMatch({ name: "a".repeat(999), date: "tomorrow", rows: Array(500).fill({ player: "x\ny" }) });
    assert.equal(m.name.length, MAX.name);
    assert.equal(m.date, "");
    assert.equal(m.rows.length, MAX.rows);
    assert.equal(m.rows[0].player, "x y");
  });
  test("start needs both a day and an hour, and a real date", () => {
    assert.equal(startOf(match({ time: "" })), null);
    assert.equal(startOf(match({ date: "" })), null);
    assert.equal(startOf(match({ date: "2026-13-40" })), null);
    assert.equal(whenText(match({ time: "" })), "Date to be decided");
    assert.match(whenText(match()), /Sunday, December 27, 2026/);
  });
  test("counts ignore empty rows", () => {
    assert.deepEqual(counts(match()), { total: 3, taken: 2, free: 1 });
    assert.deepEqual(counts(newMatch()), { total: 0, taken: 0, free: 0 });
  });
  test("repeated countries: case, accents and spaces ignored; empty ones never repeat", () => {
    const m = match({ rows: [{ country: "França" }, { country: " franca" }, { country: "" }, { country: "" }, { country: "Japão" }] });
    assert.deepEqual(repeated(m), ["França"]);
    assert.deepEqual(m.rows.map((r) => isRepeated(m, r)), [true, true, false, false, false]);
  });
  test("status follows the player", () => assert.deepEqual(match().rows.map(statusText), ["Confirmed", "Maybe", "Free"]));
});

describe("invitation", () => {
  after(() => setLang("en"));
  test("Discord time mark, players, free countries and rules", () => {
    const s = inviteText(match()), unix = Math.floor(startOf(match()).getTime() / 1000);
    assert.equal(s, `**Domingo**\n<t:${unix}:F>\nVersion 1.15.3\n\nFrança: Ana\nPrússia: Bruno (maybe)\nJapão: **FREE**\n\nRules:\nSem guerra\naté 1846`);
  });
  test("empty parts are left out", () => assert.equal(inviteText(newMatch()), "**Victoria 3 match**\nDate to be decided"));
  test("in Portuguese", () => {
    setLang("pt");
    assert.match(inviteText(match(), { stamp: false }), /domingo, 27 de dezembro de 2026.*\nVersão 1\.15\.3\n\n.*\nPrússia: Bruno \(talvez\)\nJapão: \*\*LIVRE\*\*\n\nRegras:/);
  });
});

describe("match link", () => {
  test("round trip, with accents, emoji and markup kept as text", () => {
    const m = match({ name: "Partida ção 🎩 <b>", rows: [{ player: "<img src=x>", country: "Índia", sure: true }] });
    const s = encodeMatch(m);
    assert.match(s, /^[\w-]+$/);
    assert.deepEqual(decodeMatch(s), m);
  });
  test("no date stays no date", () => assert.equal(decodeMatch(encodeMatch(match({ time: "" }))).date, ""));
  test("the reader sees the start in their own time zone", () => {
    const run = (tz, code) => execFileSync(process.execPath, ["--input-type=module", "-e", `import * as m from "./src/match.js";${code}`], { env: { ...process.env, TZ: tz }, encoding: "utf8" }).trim();
    const link = run("America/Sao_Paulo", 'console.log(m.encodeMatch(m.cleanMatch({date:"2026-12-27",time:"20:00"})))');
    assert.equal(run("Asia/Tokyo", `const x=m.decodeMatch("${link}");console.log(x.date,x.time)`), "2026-12-28 08:00");
  });
  test("damaged links give null", () => {
    const s = encodeMatch(match());
    for (const x of [null, "", "%%%", s.slice(0, 20), "A" + s, "a".repeat(MAX.link + 1), pack({}), pack([2, "x"]), pack([1, "x", null, "", "", "", 5]), Buffer.from("hello").toString("base64url")]) {
      assert.equal(decodeMatch(x), null, String(x).slice(0, 30));
    }
  });
  test("wrong types inside a well-formed link are dropped", () => {
    const m = decodeMatch(pack([1, { a: 1 }, 1e300, 5, null, ["x"], [null, [1, 2, 3], ["Ana", "Peru", 1]]]));
    assert.equal(m.name + m.date + m.version + m.mods + m.rules, "");
    assert.deepEqual(m.rows.at(-1), { player: "Ana", country: "Peru", sure: true });
  });
  test("a full table of 12 players fits a Discord message", () => {
    const m = match({ rows: Array.from({ length: 12 }, (_, i) => ({ player: "Jogador " + i, country: "País número " + i, sure: true })) });
    assert.ok(encodeMatch(m).length < 600, String(encodeMatch(m).length));
  });
});

describe("address", () => {
  test("#match is the organiser's page, #match=… a shared one", () => {
    assert.deepEqual(matchFromHash("#match"), { shared: null });
    assert.deepEqual(matchFromHash("#match=AbC-_9"), { shared: "AbC-_9" });
    assert.deepEqual(matchFromHash("#match="), { shared: "" });
    for (const h of ["", "#map", "#matches", undefined]) assert.equal(matchFromHash(h), null);
    assert.equal(viewFromHash("#match"), null);
  });
});
