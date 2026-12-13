import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Names } from "../src/gamefiles.js";
import { extractMeta } from "../src/extract.js";
import { masthead, flagColor } from "../src/views/common.js";

// Meta flags as the saves write them (trimmed).
const SPAIN = {
  pattern: "pattern_solid.tga", color1: "yellow",
  colored_emblem: { color1: "red", color2: "red", texture: "ce_solid.dds" },
  sub: { parent: "sub_SPA_coa", color1: "red", color2: "yellow", color3: "white", color4: "blue",
    colored_emblem: [{ color1: "red", color2: "white", color3: "white" }, { color1: "yellow", color2: "blue", color3: "blue" }] },
};
const UK = { // only a sub flag: no top-level colours (the header flag used to render dark)
  sub: { parent: "sub_GBR_uk", pattern: "pattern_gironny_8.dds", color1: "blue", color2: "blue", color3: "white", color4: "red",
    colored_emblem: [{ color1: "white", color2: "white" }, { color1: "white", color2: "red" }] },
};

describe("extractMeta: flag colours", () => {
  test("distinct colours in order: flag, its emblems, then sub flags", () => {
    assert.deepEqual(extractMeta({ flag: SPAIN }).flagColors, ["yellow", "red", "white", "blue"]);
    assert.deepEqual(extractMeta({ flag: UK }).flagColors, ["blue", "white", "red"]);
  });
  test("a lone colour; no flag", () => {
    assert.deepEqual(extractMeta({ flag: { color1: "red" } }).flagColors, ["red"]);
    assert.deepEqual(extractMeta({}).flagColors, []);
  });
  test("rgb/hsv blocks are kept as colours", () => {
    assert.deepEqual(extractMeta({ flag: { color1: { rgb: [1, 2, 3] }, color2: { hsv: [0, 1, 1] } } }).flagColors,
      [{ rgb: [1, 2, 3] }, { hsv: [0, 1, 1] }]);
  });
});

describe("masthead flag: stripes, middle band, emblem", () => {
  const flag = (colors) => masthead({ meta: { flagColors: colors }, playerId: 1 }, new Names()).flag;
  test("Spain: red stripes on yellow", () => {
    assert.deepEqual(flag(["yellow", "red", "white", "blue"]), [flagColor("red"), flagColor("yellow"), flagColor("white")]);
  });
  test("United Kingdom: blue band, white stripes, red emblem (not dark)", () => {
    assert.deepEqual(flag(["blue", "white", "red"]), [flagColor("white"), flagColor("blue"), flagColor("red")]);
  });
  test("one colour: colour stripes on paper; none: ink on paper", () => {
    assert.deepEqual(flag(["red"]), [flagColor("red"), "var(--paper)", flagColor("red")]);
    assert.deepEqual(flag([]), ["var(--ink)", "var(--paper)", "var(--ink)"]);
    assert.deepEqual(flag(undefined), ["var(--ink)", "var(--paper)", "var(--ink)"]);
  });
  test("unknown colour names are skipped", () => {
    assert.deepEqual(flag(["no_such", "blue"]), [flagColor("blue"), "var(--paper)", flagColor("blue")]);
  });
});

describe("flagColor", () => {
  test("names from the saves and common Victoria 3 flag colours", () => {
    for (const c of ["red", "blue", "white", "yellow", "black", "green", "orange", "purple", "brown", "grey",
      "red_dark", "blue_light", "blue_dark", "green_light", "green_dark", "yellow_light", "grey_light", "grey_dark", "teal", "pink"]) {
      assert.match(flagColor(c) ?? "", /^#[0-9a-f]{6}$/, c);
    }
    assert.equal(flagColor("BLUE"), flagColor("blue"));
  });
  test("hsv blocks (0..1) → rgb", () => {
    assert.equal(flagColor({ hsv: [0, 1, 1] }), "rgb(255,0,0)");
    assert.equal(flagColor({ hsv: [2 / 3, 1, 0.5] }), "rgb(0,0,128)");
    assert.equal(flagColor({ hsv360: [120, 100, 100] }), "rgb(0,255,0)");
  });
});

describe("masthead in multiplayer saves: meta (name, flag, rank) belongs to one country", () => {
  const players = [{ country: 6, tag: "PRU" }, { country: 1, tag: "GBR" }];
  const mk = (playerId, metaCountry) => ({
    playerId, metaCountry, players, tags: { 1: "GBR", 6: "PRU" },
    meta: { name: "United Kingdom", rank: "great_power", date: "1840.4.14", flagColors: ["blue", "white", "red"] },
  });
  const names = new Names({ PRU: "Prussia", GBR: "Great Britain" });
  test("the meta country: meta name, flag and rank", () => {
    const m = masthead(mk(1, 1), names);
    assert.equal(m.title, "United Kingdom");
    assert.deepEqual(m.flag, [flagColor("white"), flagColor("blue"), flagColor("red")]);
    assert.match(m.dateline, /Great Power/);
  });
  test("another player country: its own name, a plain flag, no rank", () => {
    const m = masthead(mk(6, 1), names);
    assert.equal(m.title, "Prussia");
    assert.deepEqual(m.flag, ["var(--ink)", "var(--paper)", "var(--ink)"]);
    assert.doesNotMatch(m.dateline, /Great Power/);
    assert.equal(masthead(mk(6, 1), new Names()).title, "PRU");
  });
  test("meta country unknown in a multiplayer save: names from tags for everyone", () => {
    assert.equal(masthead(mk(1, null), names).title, "Great Britain");
  });
});

describe("brief text in multiplayer saves names the shown country", async () => {
  const { brief } = await import("../src/brief.js");
  const players = [{ country: 6, tag: "PRU" }, { country: 1, tag: "GBR" }];
  const m = (playerId) => ({
    playerId, metaCountry: 1, players, tags: { 1: "GBR", 6: "PRU" }, country: {},
    meta: { name: "United Kingdom", rank: "great_power", date: "1840.4.14", version: "1.15.3", flagColors: [] },
  });
  const names = new Names({ PRU: "Prussia" });
  test("markdown and JSON", () => {
    assert.match(brief(m(6), names, {}, "md"), /^# Prussia — /);
    assert.doesNotMatch(brief(m(6), names, {}, "md"), /United Kingdom|Great Power/);
    assert.equal(JSON.parse(brief(m(6), names, {}, "json")).name, "Prussia");
    assert.match(brief(m(1), names, {}, "md"), /^# United Kingdom — /);
  });
});
