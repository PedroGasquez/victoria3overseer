import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import { PT } from "../src/i18n/pt.js";
import { t, tn, setLang, pickLang } from "../src/i18n.js";
import { fmt, pct, dateLabel, NOT_IN_SAVE } from "../src/format.js";
import { readGameFolder } from "../src/follow.js";
import { translatableTexts } from "./i18nkeys.mjs";

const texts = translatableTexts();
const RANKS = /Power$/; // tidied game keys, not written in src/

describe("Portuguese dictionary", () => {
  test("the scanner finds texts of every kind", () => {
    for (const s of ["In debt", "{n} subjects", "Great powers", "Close", "Jan"]) assert.ok(texts.has(s), s);
    assert.ok(texts.size > 300);
  });
  test("every text has a translation", () => assert.deepEqual([...texts].filter((s) => !Object.hasOwn(PT, s)), []));
  test("no translation is left over", () => assert.deepEqual(Object.keys(PT).filter((s) => !texts.has(s) && !RANKS.test(s)), []));
  test("placeholders and tags survive", () => {
    const marks = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const [en, pt] of Object.entries(PT)) {
      assert.equal(marks(pt), marks(en), en);
      assert.equal((pt.match(/<code>/g) ?? []).length, (pt.match(/<\/code>/g) ?? []).length, en);
    }
  });
});

describe("language", () => {
  after(() => setLang("en"));
  test("remembered, else the browser's, else English", () => {
    assert.equal(pickLang("en", ["pt-BR"]), "en");
    assert.equal(pickLang(null, ["fr-FR", "pt-PT", "en"]), "pt");
    assert.equal(pickLang("toString", ["de"]), "en");
  });
  test("numbers, dates and the not-in-save text follow it, and come back", () => {
    setLang("pt");
    assert.equal(fmt(63.76e6), "63,76 mi");
    assert.equal(fmt(1234), "1.234");
    assert.equal(pct(0.244), "24,4%");
    assert.equal(dateLabel("1857.12.27"), "27 dez 1857");
    assert.equal(fmt(null), "não consta no save");
    assert.equal(NOT_IN_SAVE, "não consta no save");
    setLang("en");
    assert.equal(fmt(63.76e6), "63.76M");
    assert.equal(NOT_IN_SAVE, "not in save");
  });
  test("unknown text stays English; placeholders fill, missing ones stay visible", () => {
    setLang("pt");
    assert.equal(t("No such text {x}", { x: 1 }), "No such text 1");
    assert.equal(t("constructor"), "constructor");
    assert.equal(tn("{n} building", "{n} buildings", 1), "1 prédio");
    assert.equal(t("{x} left", {}), "faltam {x}");
  });
});

describe("game names in the chosen language", () => {
  const file = (path, text) => ({ path: `Victoria 3/game/${path}`, file: { text: async () => text } });
  const list = [
    file("localization/english/a_l_english.yml", 'l_english:\n grain:0 "Grain"\n wood:0 "Wood"\n'),
    file("localization/english/replace/z_l_english.yml", 'l_english:\n grain:0 "Grain!"\n'),
    file("localization/braz_por/a_l_braz_por.yml", 'l_braz_por:\n grain:0 "Grãos"\n'),
  ];
  test("Portuguese over English, English where it is missing", async () => {
    const g = await readGameFolder(list, { lang: "pt" });
    assert.equal(g.loc.grain, "Grãos");
    assert.equal(g.loc.wood, "Wood");
  });
  test("English reads English only; no Portuguese folder is no error", async () => {
    assert.equal((await readGameFolder(list, { lang: "en" })).loc.grain, "Grain!");
    assert.equal((await readGameFolder(list.slice(0, 1), { lang: "pt" })).loc.grain, "Grain");
  });
});
