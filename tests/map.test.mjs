// Map view: state_regions parser, region raster, metrics and colours, the view's HTML.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { parseStateRegions, seaColours, regionTable } from "../src/map/regions.js";
import { buildRegionRaster, regionBoxes, fitCluster, downsample, renderScreen, labelAnchors, labelFits, rgba32, outlineMask } from "../src/map/raster.js";
import { METRICS, stateValue, splitCounts, ownerColours, regionFills, PLAYER_COLOUR, PALETTES, quantileClasses, LAND, SEA } from "../src/map/metrics.js";
import { Names } from "../src/gamefiles.js";
import * as mapView from "../src/views/map.js";

const REGIONS = `﻿STATE_A = {
    id = 1
    subsistence_building = "building_subsistence_farm"
    provinces = { "x0000FF" "xAABBCC" x112233 } # trailing comment "x999999"
    # provinces = { "x555555" }
    city = "x777777"
    capped_resources = {
        building_iron_mine = 60
    }
}

STATE_B={ id=2 provinces={ "x00FF00" # Jhansi
  "x123456" } }
`;

describe("parseStateRegions", () => {
  test("region → province colours (BOM, quotes, comments, nested blocks, city ignored)", () => {
    const r = parseStateRegions(REGIONS);
    assert.deepEqual(Object.keys(r), ["STATE_A", "STATE_B"]);
    assert.deepEqual(r.STATE_A, [0x0000ff, 0xaabbcc, 0x112233]);
    assert.deepEqual(r.STATE_B, [0x00ff00, 0x123456]);
  });
  test("empty or junk text → no regions", () => {
    assert.deepEqual(parseStateRegions(""), {});
    assert.deepEqual(parseStateRegions("# nothing\n"), {});
  });
  test("seaColours: every province of a seas file", () => {
    assert.deepEqual(seaColours(`STATE_SEA_1 = { id = 3000 provinces = { "x08FAFA" } }\nSTATE_SEA_2 = { provinces = { "x341ABA" "x000001" } }`),
      [0x08fafa, 0x341aba, 0x000001]);
  });
  test("regionTable: land regions get 1..n in file order, seas → -1", () => {
    const t = regionTable([
      { path: "99_seas.txt", text: `STATE_SEA = { provinces = { "x000009" } }` },
      { path: "01_b.txt", text: `STATE_C = { provinces = { "x000003" } }` },
      { path: "00_a.txt", text: REGIONS },
    ]);
    assert.deepEqual(t.names, [null, "STATE_A", "STATE_B", "STATE_C"]);
    assert.equal(t.lut.get(0x0000ff), 1);
    assert.equal(t.lut.get(0x123456), 2);
    assert.equal(t.lut.get(0x000003), 3);
    assert.equal(t.lut.get(0x000009), -1);
    assert.equal(t.lut.get(0x777777), undefined);
    assert.equal(t.seas, 1);
  });
});

/** w×h RGBA image from a grid of 0xRRGGBB. */
function rgba(grid) {
  const h = grid.length, w = grid[0].length;
  const a = new Uint8ClampedArray(w * h * 4);
  grid.flat().forEach((c, i) => { a[i * 4] = c >> 16; a[i * 4 + 1] = (c >> 8) & 255; a[i * 4 + 2] = c & 255; a[i * 4 + 3] = 255; });
  return { a, w, h };
}
const S = 0x000009, A = 0x0000ff, B = 0x00ff00, U = 0xabcdef; // sea, region 1, region 2, unknown
const LUT = new Map([[S, -1], [A, 1], [B, 2]]);

describe("buildRegionRaster", () => {
  test("scale 1: sea -1, unknown land 0, regions k", () => {
    const { a, w, h } = rgba([[S, A, B], [U, A, B]]);
    const r = buildRegionRaster(a, w, h, 1, LUT);
    assert.equal(r.w, 3);
    assert.equal(r.h, 2);
    assert.ok(r.ids instanceof Int16Array);
    assert.deepEqual([...r.ids], [-1, 1, 2, 0, 1, 2]);
  });
  test("scale 2: nearest (top-left of each block), size rounds up", () => {
    const { a, w, h } = rgba([
      [A, S, B, S, U],
      [S, S, S, S, S],
      [S, A, B, B, A],
    ]);
    const r = buildRegionRaster(a, w, h, 2, LUT);
    assert.equal(r.w, 3);
    assert.equal(r.h, 2);
    assert.deepEqual([...r.ids], [1, 2, 0, -1, 2, 1]);
  });
  test("regionBoxes: bbox and pixel count per region", () => {
    const { a, w, h } = rgba([[S, A, A], [A, B, S]]);
    const boxes = regionBoxes(buildRegionRaster(a, w, h, 1, LUT), 3);
    assert.equal(boxes.length, 4);
    assert.deepEqual(boxes[1], { x0: 0, y0: 0, x1: 2, y1: 1, px: 3 });
    assert.deepEqual(boxes[2], { x0: 1, y0: 1, x1: 1, y1: 1, px: 1 });
    assert.equal(boxes[3], null);
  });
});

describe("downsample", () => {
  test("nearest, top-left of each block", () => {
    const r = { ids: Int16Array.from([1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4]), w: 4, h: 3 };
    assert.deepEqual(downsample(r, 2), { ids: Int16Array.from([1, 2, 3, 4]), w: 2, h: 2 });
  });
});

describe("renderScreen (screen-space painting)", () => {
  // raster: region 1 (mine) | region 2 (foreign) | region 3 (foreign) ; bottom row sea
  const R = { ids: Int16Array.from([1, 2, 3, 1, 2, 3, -1, -1, -1]), w: 3, h: 3 };
  const C = { fill: [0, 0xff0000ff, 0xff00ff00, 0xff00ff00].map((x) => x >>> 0), sea: 0xff111111, land: 0xff222222,
    coast: 0xff333333, mineLine: 0xff444444, foreignLine: 0xff555555, hover: 0xff666666, hatch: 0xff777777, dot: 0xff888888 };
  const opts = (o = {}) => ({ x0: 0, y0: 0, step: 0.25, cw: 12, ch: 12, colours: C, mine: Uint8Array.from([0, 1, 0, 0]), marks: new Uint8Array(4), hover: 0, ...o });
  const at = (px, cw, x, y) => px[y * cw + x] >>> 0;

  test("4 screen px per raster px: fills, and each border is exactly 1 px wide", () => {
    const px = renderScreen(R, opts());
    assert.equal(at(px, 12, 0, 0), C.fill[1]);
    assert.equal(at(px, 12, 2, 0), C.fill[1]);
    assert.equal(at(px, 12, 3, 0), C.mineLine, "mine | foreign → dark line on the last column only");
    assert.equal(at(px, 12, 4, 0), C.fill[2]);
    assert.equal(at(px, 12, 7, 0), C.foreignLine, "foreign | foreign → faint line");
    assert.equal(at(px, 12, 6, 0), C.fill[2]);
    assert.equal(at(px, 12, 9, 7), C.coast, "land above sea → coastline");
    assert.equal(at(px, 12, 9, 6), C.fill[3]);
    assert.equal(at(px, 12, 5, 10), C.sea);
  });
  test("outside the raster is sea; a region without a fill is plain land", () => {
    const px = renderScreen({ ids: Int16Array.from([3, 3, 3]), w: 3, h: 1 }, opts({ x0: -1, step: 1, cw: 5, ch: 1, colours: { ...C, fill: [0, 0, 0, 0] } }));
    assert.deepEqual([...px].map((x) => x >>> 0), [C.coast, C.land, C.land, C.coast, C.sea]);
  });
  test("id 0 (land outside every state region: lakes, wasteland) is land, with a coastline against the sea", () => {
    const px = renderScreen({ ids: Int16Array.from([-1, 0, 0, 2]), w: 4, h: 1 }, opts({ step: 1, cw: 4, ch: 1 }));
    assert.deepEqual([...px].map((x) => x >>> 0), [C.coast, C.land, C.foreignLine, C.fill[2]]);
  });
  test("scratch buffers are reused for the same size; the screen ids stay available", () => {
    const sc = {};
    const a = renderScreen(R, opts(), sc);
    const sid = sc.sid;
    const b = renderScreen(R, opts({ x0: 0.5 }), sc);
    assert.equal(a, b, "same output buffer");
    assert.equal(sc.sid, sid, "same id buffer");
    assert.equal(sc.sid[0], 1);
    const c = renderScreen(R, opts({ cw: 6 }), sc);
    assert.notEqual(c, a, "new size → new buffers");
    assert.equal(c.length, 6 * 12);
  });
  test("hatched colours come from the caller's cache (rebuilt per metric, not per frame)", () => {
    const hatched = new Map();
    renderScreen(R, opts({ marks: Uint8Array.from([0, 1, 0, 0]), hatched }));
    assert.ok(hatched.has(1));
  });
  test("hatching and dots are in screen pixels (same density at any zoom)", () => {
    const one = { ids: new Int16Array(4).fill(1), w: 2, h: 2 };
    const count = (marks, step) => {
      const px = renderScreen(one, opts({ step, cw: 40, ch: 40, marks: Uint8Array.from([0, marks]), x0: 0.0001, y0: 0.0001 }));
      return [...px].filter((x) => (x >>> 0) !== C.fill[1]).length;
    };
    const h1 = count(1, 0.05), h2 = count(1, 0.02);
    assert.ok(h1 > 100 && h1 < 800 && Math.abs(h1 - h2) < 40, `${h1} ${h2}`);
    assert.ok(count(2, 0.05) > 20 && count(2, 0.05) < 200);
  });
  test("rgba32 packs [r,g,b] for ImageData's little-endian Uint32 view", () => {
    assert.equal(rgba32([1, 2, 3]), (0xff030201) >>> 0);
  });
});

describe("outlineMask (hover overlay)", () => {
  test("2-px outline of one region inside a screen box: its edge pixels and the pixels just outside", () => {
    // screen ids 6×3: region 5 occupies columns 2..3
    const sid = Int16Array.from([1, 1, 5, 5, 2, 2, 1, 1, 5, 5, 2, 2, 1, 1, 5, 5, 2, 2]);
    const m = outlineMask(sid, 6, 3, 5, 0, 0, 6, 3, 0xff000000);
    assert.equal(m.w, 6);
    assert.equal(m.h, 3);
    const row = [...m.px.slice(6, 12)].map((x) => (x ? 1 : 0));
    assert.deepEqual(row, [0, 1, 1, 1, 1, 0]);
  });
  test("the box is clipped to the screen", () => {
    const m = outlineMask(new Int16Array(4).fill(5), 2, 2, 5, -10, -10, 50, 50, 1);
    assert.deepEqual([m.x, m.y, m.w, m.h], [0, 0, 2, 2]);
  });
});

describe("labels", () => {
  // 20×10 region 1 with a notch; region 2 elsewhere
  const w = 30, h = 12, ids = new Int16Array(w * h).fill(-1);
  for (let y = 1; y < 11; y++) for (let x = 1; x < 21; x++) ids[y * w + x] = 1;
  for (let y = 4; y < 7; y++) for (let x = 23; x < 26; x++) ids[y * w + x] = 2;
  const R = { ids, w, h };
  test("labelAnchors: the deepest interior point of each region (and its radius)", () => {
    const a = labelAnchors(R, 2);
    assert.ok(Math.abs(a[1].x - 10.5) <= 3 && Math.abs(a[1].y - 5.5) <= 1.5, JSON.stringify(a[1]));
    assert.ok(a[1].r >= 4 && a[1].r <= 6, String(a[1].r));
    assert.ok(Math.abs(a[2].x - 24) <= 1 && a[2].r >= 1 && a[2].r <= 2.5, JSON.stringify(a[2]));
    assert.equal(a[0], null);
  });
  test("labelFits: the whole label box must lie inside the region", () => {
    const a = labelAnchors(R, 2)[1];
    assert.equal(labelFits(R, 1, a.x, a.y, 14, 4), true);
    assert.equal(labelFits(R, 1, a.x, a.y, 26, 4), false, "wider than the region");
    assert.equal(labelFits(R, 1, a.x, a.y, 14, 14), false, "taller than the region");
  });
});

describe("fitCluster", () => {
  test("one group → its bbox", () => {
    assert.deepEqual(fitCluster([{ x0: 0, y0: 0, x1: 10, y1: 10, weight: 1 }, { x0: 12, y0: 0, x1: 20, y1: 5, weight: 1 }], 5),
      { x0: 0, y0: 0, x1: 20, y1: 10, n: 2, of: 2 });
  });
  test("far-flung states → the heaviest group (by population)", () => {
    const boxes = [
      { x0: 100, y0: 100, x1: 110, y1: 110, weight: 50 },
      { x0: 112, y0: 105, x1: 120, y1: 115, weight: 60 },
      { x0: 900, y0: 500, x1: 950, y1: 560, weight: 70 }, // big colony, far away
      { x0: 400, y0: 800, x1: 405, y1: 805, weight: 1 },
    ];
    assert.deepEqual(fitCluster(boxes, 20), { x0: 100, y0: 100, x1: 120, y1: 115, n: 2, of: 4 });
  });
  test("no boxes → null", () => assert.equal(fitCluster([], 5), null));
});

// ---------- metrics ----------
const st = (id, region, o = {}) => ({
  id, region, infra: 10, infraUse: 5, arable: 1, incorporation: 1,
  lower: 80, middle: 15, upper: 5, radicals: 10, loyalists: 20, unemployed: 4, salaried: 40, ...o,
});
const MODEL = {
  playerId: 1,
  tags: { 1: "GBR", 2: "PRU", 3: "FRA", 4: "XXX" },
  players: [{ country: 1, tag: "GBR" }, { country: 2, tag: "PRU" }],
  states: [st(10, "STATE_A"), st(11, "STATE_B", { salaried: 0, unemployed: 10 }), st(12, "STATE_C", { infra: null, lower: 0, middle: 0, upper: 0, radicals: 0, loyalists: 0 })],
  buildings: [{ state: 10, levels: 3 }, { state: 10, levels: 2 }, { state: 11, levels: null }],
  allStates: [
    { region: "STATE_A", country: 1 }, { region: "STATE_B", country: 1 }, { region: "STATE_C", country: 1 },
    { region: "STATE_A", country: 3 }, { region: "STATE_A", country: 4 }, // STATE_A split three ways
    { region: "STATE_D", country: 2 }, { region: "STATE_E", country: 3 },
    { region: "STATE_F", country: 2 }, { region: "STATE_F", country: 3 },
  ],
};

describe("metrics", () => {
  test("the metric list", () => {
    assert.deepEqual(METRICS.map((m) => m.key), ["pop", "radicals", "loyalists", "unemployed", "infra", "levels", "owner"]);
    assert.equal(METRICS.find((m) => m.key === "radicals").ramp, "bad");
    assert.equal(METRICS.find((m) => m.key === "unemployed").ramp, "bad");
    assert.equal(METRICS.find((m) => m.key === "pop").ramp, "neutral");
  });
  test("population, radicals and loyalists as % of population", () => {
    const [a] = MODEL.states;
    assert.equal(stateValue(MODEL, a, "pop").value, 100);
    assert.equal(stateValue(MODEL, a, "radicals").value, 10);
    assert.equal(stateValue(MODEL, a, "loyalists").value, 20);
  });
  test("unemployed: % of the wage workforce (salaried + unemployed; the save counts them apart), else % of population", () => {
    const [a, b] = MODEL.states;
    assert.deepEqual(stateValue(MODEL, a, "unemployed"), { value: 400 / 44, basis: "salaried workforce" });
    assert.ok(stateValue(MODEL, { ...a, unemployed: 500, salaried: 100 }, "unemployed").value <= 100, "never above 100%");
    assert.deepEqual(stateValue(MODEL, b, "unemployed"), { value: 10, basis: "population" });
  });
  test("infrastructure use and building levels", () => {
    const [a, b] = MODEL.states;
    assert.equal(stateValue(MODEL, a, "infra").value, 50);
    assert.equal(stateValue(MODEL, a, "levels").value, 5);
    assert.equal(stateValue(MODEL, b, "levels"), null, "levels all missing → not in save");
  });
  test("missing values → null, never NaN (no pop → no %; no infra → no use)", () => {
    const c = MODEL.states[2];
    assert.equal(stateValue(MODEL, c, "radicals"), null);
    assert.equal(stateValue(MODEL, c, "infra"), null);
    assert.deepEqual(stateValue(MODEL, c, "levels"), { value: 0 }, "building_manager is required, so no buildings is a real 0 (as in the States view)");
  });
  test("population absent from the save (null counts) → not in save, not 0", () => {
    const s = st(20, "STATE_X", { lower: null, middle: null, upper: null, radicals: null, loyalists: null, unemployed: null, salaried: null });
    assert.equal(stateValue(MODEL, s, "pop"), null);
    assert.equal(stateValue(MODEL, s, "radicals"), null);
    assert.equal(stateValue(MODEL, s, "unemployed"), null);
    assert.equal(stateValue({ ...MODEL, buildings: undefined }, MODEL.states[0], "levels"), null, "buildings not extracted");
  });
  test("split detection: other countries in the same region", () => {
    const s = splitCounts(MODEL);
    assert.equal(s.get("STATE_A"), 2);
    assert.equal(s.get("STATE_B") ?? 0, 0);
  });
  test("owner colours: shown player strong, other players distinct muted, others none", () => {
    const c = ownerColours(MODEL);
    assert.deepEqual(c.get(1), PLAYER_COLOUR);
    assert.ok(c.get(2) && c.get(2).join() !== PLAYER_COLOUR.join());
    assert.equal(c.get(3), undefined);
  });
  test("palettes: 6 classes; bad = yellow → orange → deep red, neutral = light → deep blue; lowest class distinct from land and sea", () => {
    for (const k of ["bad", "neutral"]) {
      assert.equal(PALETTES[k].length, 6);
      const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      assert.ok(d(PALETTES[k][0], LAND) > 40 && d(PALETTES[k][0], SEA) > 40, `${k} lowest vs land/sea`);
    }
    const [y, , , , , r] = PALETTES.bad;
    assert.ok(y[0] > 240 && y[1] > 200 && y[2] < 190, `light yellow ${y}`);
    assert.ok(r[0] > 140 && r[1] < 40, `deep red ${r}`);
    const b = PALETTES.neutral[5];
    assert.ok(b[2] > 120 && b[0] < 40, `deep blue ${b}`);
  });
  test("quantileClasses: up to 6 classes by quantile, ties merged", () => {
    const q = quantileClasses([12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    assert.deepEqual(q.bounds, [1, 3, 5, 7, 9, 11]);
    assert.equal(q.classOf(4), 1);
    assert.equal(q.classOf(12), 5);
    assert.deepEqual(quantileClasses([0, 0, 0, 0, 5, 10]).bounds, [0, 5, 10]);
    assert.deepEqual(quantileClasses([7, 7]).bounds, [7]);
    const t = quantileClasses([0, 0, 0, 0, 0, 0, 0, 5]);
    assert.notEqual(t.classOf(5), t.classOf(0), "a heavy tie must not swallow the one larger value");
    const many = quantileClasses([...Array(100).fill(0), 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.ok(many.bounds.length >= 5 && many.bounds[0] === 0, JSON.stringify(many.bounds));
    assert.deepEqual(quantileClasses([]).bounds, []);
  });
});

describe("regionFills", () => {
  const names = [null, "STATE_A", "STATE_B", "STATE_C", "STATE_D", "STATE_E", "STATE_F", "STATE_G"];
  test("radicals: player regions coloured on the ramp; split hatched; missing dotted; legend min/max", () => {
    const f = regionFills(names, MODEL, "radicals");
    assert.equal(f.fills.length, names.length);
    assert.ok(f.fills[1] && f.fills[2]);
    assert.equal(f.fills[3], null, "STATE_C has no population → not in save");
    assert.equal(f.marks[3] & 2, 2, "dotted");
    assert.equal(f.marks[1] & 1, 1, "STATE_A split → hatched");
    assert.equal(f.marks[2] & 1, 0);
    assert.equal(f.fills[4], null, "not a player state → plain land");
    assert.equal(f.legend.min, 10);
    assert.equal(f.legend.max, 10);
    assert.equal(f.info.get("STATE_A").split, 2);
    assert.equal(f.info.get("STATE_A").stateId, 10);
  });
  test("owner: shown player, other players, plain land; shared regions hatched", () => {
    const f = regionFills(names, MODEL, "owner");
    assert.deepEqual(f.fills[1], PLAYER_COLOUR);
    assert.deepEqual(f.fills[4], ownerColours(MODEL).get(2));
    assert.equal(f.fills[5], null, "France is not a player → plain land");
    assert.deepEqual(f.fills[6], ownerColours(MODEL).get(2), "STATE_F: Prussia (player) + France");
    assert.equal(f.marks[6] & 1, 1);
    assert.equal(f.fills[7], null, "region with no states in the save");
    assert.deepEqual(f.legend.owners.map((o) => o.id), [1, 2]);
  });
  test("no metric chosen yet (null) → population, with values", () => {
    const f = regionFills(names, MODEL, null);
    assert.equal(f.legend.metric.key, "pop");
    assert.equal(f.legend.min, 0);
    assert.equal(f.legend.max, 100);
    assert.ok(f.fills[1]);
  });
  test("classes: legend swatches with value ranges; fills use the class colours spread over the palette", () => {
    const f = regionFills(names, MODEL, "pop"); // pops: A 100, B 100, C 0 → classes [0], [100]
    assert.deepEqual(f.legend.classes.map((c) => [c.lo, c.hi, c.n]), [[0, 0, 1], [100, 100, 2]]);
    assert.deepEqual(f.legend.classes[0].colour, PALETTES.neutral[0]);
    assert.deepEqual(f.legend.classes[1].colour, PALETTES.neutral[5]);
    assert.deepEqual(f.fills[3], PALETTES.neutral[0]);
    assert.deepEqual(f.fills[1], PALETTES.neutral[5]);
  });
  test("unemployed: basis note says which", () => {
    const f = regionFills(names, MODEL, "unemployed");
    assert.match(f.legend.note, /salaried workforce/);
    assert.match(f.legend.note, /population/);
  });
});

describe("map view HTML", () => {
  test("without game files: the add-game-folder card with the folder buttons", () => {
    const html = mapView.render(MODEL, new Names(), { map: { status: "none" } });
    assert.match(html, /Add your game folder/);
    assert.match(html, /nothing is uploaded/);
    assert.match(html, /data-act="game"/);
    assert.match(html, /data-act="gameinput"/);
    assert.doesNotMatch(html, /undefined|NaN/);
  });
  test("game folder without map files: says what is missing", () => {
    const html = mapView.render(MODEL, new Names(), { map: { status: "missing", missing: ["map_data/provinces.png"] } });
    assert.match(html, /map_data\/provinces\.png/);
  });
  test("ready: metric select, legend, canvas, Fit/World/zoom buttons", () => {
    const html = mapView.render(MODEL, new Names(), { map: { status: "ready", names: [null, "STATE_A"] }, mapMetric: "radicals" });
    for (const s of ['id="mmetric"', "<canvas", "Fit my states", "World", 'data-z="in"', 'data-z="out"', "Radicals"]) assert.ok(html.includes(s), s);
    assert.match(html, /<option value="radicals" selected/);
    assert.doesNotMatch(html, /undefined|NaN/);
  });
  test("legend ranges: short, more decimals for tiny percentages, one value when equal", () => {
    const r = METRICS.find((m) => m.key === "radicals"), p = METRICS.find((m) => m.key === "pop");
    assert.equal(mapView.rangeText(r, 0.4, 1.5), "0.4–1.5%");
    assert.equal(mapView.rangeText(r, 0, 0.04), "0.00–0.04%");
    assert.equal(mapView.rangeText(r, 0, 0.001), "0.00%");
    assert.equal(mapView.rangeText(r, 7.7, 44.8), "7.7–44.8%");
    assert.equal(mapView.rangeText(p, 18500, 59200), "18.5k–59.2k");
    assert.equal(mapView.rangeText(p, 120, 120), "120");
  });
  test("tooltip text: state name, value with unit, split note; not-in-save", () => {
    const N = new Names({ STATE_A: "Home Counties" });
    const f = regionFills([null, "STATE_A", "STATE_B", "STATE_C"], MODEL, "radicals");
    assert.equal(mapView.tipText(f, "STATE_A", N, MODEL), "Home Counties · Radicals 10.0% of population · shared with 2 other countries; whole region shaded");
    assert.match(mapView.tipText(f, "STATE_C", N, MODEL), /not in save/);
    assert.equal(mapView.tipText(f, "STATE_D", N, MODEL), "D · PRU");
  });
});
