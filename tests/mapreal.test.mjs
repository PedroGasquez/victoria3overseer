// The map on the user's real game files and the UK binary save (read-only fixtures,
// not in the repository). Skipped when they are absent.
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Jomini } from "jomini";
import { regionTable } from "../src/map/regions.js";
import { buildRegionRaster, regionBoxes, fitCluster, downsample, labelAnchors, renderScreen, rgba32 } from "../src/map/raster.js";
import { regionFills } from "../src/map/metrics.js";
import { parseSave } from "../src/parse.js";
import { decodePng } from "./pnghelp.mjs";

const MAP = "/tmp/shots/game/game/map_data";
const UK = "/mnt/user-data/uploads/b5a92cb3-autosave_exit.v3";
const tableIn = (dir) => {
  const u = new URL(`../${dir}/`, import.meta.url);
  const f = existsSync(u) ? readdirSync(u).find((x) => /^vic3-.*-tokens\.json$/.test(x)) : undefined;
  return f ? JSON.parse(readFileSync(new URL(f, u), "utf8")) : null;
};
const tokens = tableIn("tables") ?? tableIn("private");

let jomini;
before(async () => { jomini = await Jomini.initialize(); });

describe("real map_data", { skip: !existsSync(join(MAP, "provinces.png")) }, () => {
  let t, raster, boxes;
  before(() => {
    const dir = join(MAP, "state_regions");
    t = regionTable(readdirSync(dir).filter((f) => f.endsWith(".txt")).map((f) => ({ path: f, text: readFileSync(join(dir, f), "utf8") })));
    const png = decodePng(readFileSync(join(MAP, "provinces.png")));
    assert.deepEqual([png.width, png.height], [8192, 3616]);
    const t0 = performance.now();
    raster = buildRegionRaster(png.rgba, png.width, png.height, 1, t.lut);
    console.log(`# buildRegionRaster 8192×3616 → ${raster.w}×${raster.h}: ${(performance.now() - t0).toFixed(0)} ms`);
    boxes = regionBoxes(raster, t.names.length - 1);
  });
  test("≥ 600 land regions, sea provinces known", () => {
    assert.ok(t.names.length - 1 >= 600, String(t.names.length - 1));
    assert.equal(t.seas, 1);
    assert.ok([...t.lut.values()].filter((k) => k === -1).length > 100);
  });
  test("raster: full resolution 8192×3616, mostly known colours", () => {
    assert.deepEqual([raster.w, raster.h], [8192, 3616]);
    let unknown = 0, sea = 0;
    for (const k of raster.ids) { if (k === 0) unknown++; else if (k < 0) sea++; }
    const all = raster.ids.length;
    console.log(`# raster: sea ${(100 * sea / all).toFixed(1)}%, unknown ${(100 * unknown / all).toFixed(1)}%`);
    assert.ok(sea / all > 0.4 && unknown / all < 0.1);
  });
  test("north up: Svealand (Sweden) lies above Andalusia", () => {
    const k = (r) => boxes[t.names.indexOf(r)];
    assert.ok(k("STATE_SVEALAND").y1 < k("STATE_LOWER_ANDALUSIA").y0);
  });

  test("label anchors (on the ×4 raster) lie inside their regions", () => {
    const small = downsample(raster, 4);
    const t0 = performance.now();
    const a = labelAnchors(small, t.names.length - 1);
    console.log(`# labelAnchors on ${small.w}×${small.h}: ${(performance.now() - t0).toFixed(0)} ms`);
    for (const r of ["STATE_HOME_COUNTIES", "STATE_SVEALAND", "STATE_LOWER_ANDALUSIA"]) {
      const k = t.names.indexOf(r), p = a[k];
      assert.equal(small.ids[Math.floor(p.y) * small.w + Math.floor(p.x)], k, r);
      assert.ok(p.r >= 2, `${r} r=${p.r}`);
    }
  });
  test("one repaint at 1400×700 (screen-space sampling) is fast", () => {
    const n = t.names.length;
    const colours = { fill: new Uint32Array(n).fill(rgba32([200, 100, 50])), sea: 1, land: 2, coast: 3, mineLine: 4, foreignLine: 5, hover: 6, hatch: 7, dot: 8 };
    const o = { x0: 3800, y0: 600, step: 0.5, cw: 1400, ch: 700, colours, mine: new Uint8Array(n), marks: new Uint8Array(n), hover: 0 };
    renderScreen(raster, o);
    const t0 = performance.now();
    renderScreen(raster, o);
    const ms = performance.now() - t0;
    console.log(`# renderScreen 1400×700: ${ms.toFixed(1)} ms`);
    assert.ok(ms < 100, `${ms} ms`);
  });

  describe("UK binary save", { skip: !tokens || !existsSync(UK) }, () => {
    let model;
    before(() => {
      const r = parseSave(readFileSync(UK), jomini, { tokens });
      model = r.model;
    });
    test("all 28 player regions are in the raster and coloured", () => {
      assert.equal(model.states.length, 28);
      for (const s of model.states) {
        const k = t.names.indexOf(s.region);
        assert.ok(k > 0, `${s.region} in state_regions`);
        assert.ok(boxes[k]?.px > 0, `${s.region} has pixels`);
      }
      const f = regionFills(t.names, model, "pop");
      assert.equal(model.states.filter((s) => f.fills[t.names.indexOf(s.region)]).length, 28);
    });
    test("Fit my states: the British Isles group, not the whole empire", () => {
      const list = model.states.map((s) => ({ ...boxes[t.names.indexOf(s.region)], weight: s.lower + s.middle + s.upper }));
      const c = fitCluster(list, Math.round(raster.w * 0.03));
      const hc = boxes[t.names.indexOf("STATE_HOME_COUNTIES")];
      assert.ok(c.x0 <= hc.x0 && c.x1 >= hc.x1 && c.y0 <= hc.y0 && c.y1 >= hc.y1, "contains the Home Counties");
      assert.ok(c.n < 28 && c.x1 - c.x0 < raster.w / 8, JSON.stringify(c));
    });
  });
});
