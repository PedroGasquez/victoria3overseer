import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { listSaves, pickNewest, createFollower, readGameFolder } from "../src/follow.js";

// ---- fake File System Access handles ----
const err = (name) => Object.assign(new Error(name), { name });
function fileH(name, { size = 10, lastModified = 1, text = "", throws = null } = {}) {
  const h = {
    kind: "file", name, size, lastModified, text, throws, reads: 0,
    async getFile() {
      if (h.throws) throw err(h.throws);
      h.reads++;
      const snap = { size: h.size, lastModified: h.lastModified, text: h.text };
      return {
        name, size: snap.size, lastModified: snap.lastModified,
        async arrayBuffer() { return new TextEncoder().encode(snap.text || "x".repeat(snap.size)).buffer; },
        async text() { return snap.text; },
      };
    },
  };
  return h;
}
function dirH(name, children = [], { perm = "granted", listThrows = null } = {}) {
  const d = {
    kind: "directory", name, children, perm, listThrows,
    async queryPermission() { return d.perm; },
    async *values() {
      if (d.listThrows) throw err(d.listThrows);
      for (const c of d.children) yield c;
    },
    async getDirectoryHandle(n) {
      const c = d.children.find((x) => x.kind === "directory" && x.name === n);
      if (!c) throw err("NotFoundError");
      return c;
    },
  };
  return d;
}
const noSleep = () => Promise.resolve();

describe("listSaves / pickNewest", () => {
  test("lists only .v3 files, skips files that vanish, newest by lastModified", async () => {
    const d = dirH("save games", [
      fileH("a.v3", { lastModified: 100 }),
      fileH("autosave.v3", { lastModified: 300 }),
      fileH("b.V3", { lastModified: 200 }),
      fileH("notes.txt", { lastModified: 999 }),
      fileH("gone.v3", { lastModified: 999, throws: "NotFoundError" }),
      dirH("sub.v3"),
    ]);
    const list = await listSaves(d);
    assert.deepEqual(list.map((s) => s.name).sort(), ["a.v3", "autosave.v3", "b.V3"]);
    assert.equal(pickNewest(list).name, "autosave.v3");
    assert.equal(pickNewest([]), null);
  });
});

describe("createFollower.poll", () => {
  const setup = (children, opts = {}) => {
    const d = dirH("save games", children, opts);
    const loads = [];
    let result = { ok: true };
    const f = createFollower(d, {
      load: async (buf, name) => { loads.push({ name, bytes: buf.byteLength }); return typeof result === "function" ? result(name) : result; },
      sleep: opts.sleep ?? noSleep,
    });
    return { d, f, loads, setResult: (r) => { result = r; } };
  };

  test("loads the newest save once; unchanged on the next poll", async () => {
    const { f, loads } = setup([fileH("old.v3", { lastModified: 1 }), fileH("new.v3", { lastModified: 5, size: 7 })]);
    assert.deepEqual(await f.poll(), { status: "loaded", name: "new.v3" });
    assert.deepEqual(loads, [{ name: "new.v3", bytes: 7 }]);
    assert.equal((await f.poll()).status, "current");
    assert.equal(loads.length, 1);
  });

  test("a newer save replaces the shown one", async () => {
    const { d, f, loads } = setup([fileH("a.v3", { lastModified: 5 })]);
    await f.poll();
    d.children.push(fileH("b.v3", { lastModified: 9 }));
    assert.deepEqual(await f.poll(), { status: "loaded", name: "b.v3" });
    assert.deepEqual(loads.map((l) => l.name), ["a.v3", "b.v3"]);
  });

  test("size-stable check: reads size, waits 1 s, reads again; skips while still growing", async () => {
    const h = fileH("auto.v3", { lastModified: 5, size: 100 });
    const waits = [];
    const { f, loads } = setup([h], { sleep: async (ms) => { waits.push(ms); h.size += 50; h.lastModified += 1; } });
    assert.equal((await f.poll()).status, "writing");
    assert.deepEqual(waits, [1000]);
    assert.equal(loads.length, 0);
    assert.equal(f.shown, null);
  });

  test("size-stable check passes when nothing changed during the wait", async () => {
    const h = fileH("auto.v3", { lastModified: 5, size: 100 });
    const waits = [];
    const { f, loads } = setup([h], { sleep: async (ms) => { waits.push(ms); } });
    assert.equal((await f.poll()).status, "loaded");
    assert.deepEqual(waits, [1000]);
    assert.equal(loads[0].bytes, 100);
    assert.equal(h.reads, 2, "two reads of the file metadata, 1 s apart");
  });

  test("a failed parse is remembered by (name, lastModified): no retry until the file changes", async () => {
    const h = fileH("broken.v3", { lastModified: 5 });
    const { f, loads, setResult } = setup([h]);
    setResult({ ok: false, reason: "binary" });
    assert.deepEqual(await f.poll(), { status: "failed", name: "broken.v3", result: { ok: false, reason: "binary" } });
    assert.equal((await f.poll()).status, "skip-failed");
    assert.equal((await f.poll()).status, "skip-failed");
    assert.equal(loads.length, 1, "never loops on the same broken file");
    assert.equal(f.shown, null, "a failure never becomes the shown save");
    // the game finishes writing / saves again → same name, new lastModified → retried
    h.lastModified = 6;
    setResult({ ok: true });
    assert.equal((await f.poll()).status, "loaded");
    assert.equal(loads.length, 2);
  });

  test("failure of a newer save keeps the previous shown save", async () => {
    const { d, f, setResult } = setup([fileH("good.v3", { lastModified: 5 })]);
    await f.poll();
    d.children.push(fileH("bad.v3", { lastModified: 9 }));
    setResult((name) => (name === "bad.v3" ? { ok: false, reason: "error" } : { ok: true }));
    assert.equal((await f.poll()).status, "failed");
    assert.deepEqual(f.shown, { name: "good.v3", lastModified: 5 });
    assert.equal((await f.poll()).status, "skip-failed");
  });

  test("permission loss → 'lost' (permission state, or listing throws)", async () => {
    const a = setup([fileH("a.v3")], { perm: "prompt" });
    assert.equal((await a.f.poll()).status, "lost");
    assert.equal(a.loads.length, 0);
    const b = setup([fileH("a.v3")], { listThrows: "NotAllowedError" });
    assert.equal((await b.f.poll()).status, "lost");
    const c = setup([fileH("a.v3")]);
    await c.f.poll();
    c.d.perm = "denied";
    assert.equal((await c.f.poll()).status, "lost");
  });

  test("permission error while reading the chosen file → 'lost'", async () => {
    const h = fileH("a.v3", { lastModified: 5 });
    const { f } = setup([h], { sleep: async () => { h.throws = "NotAllowedError"; } });
    assert.equal((await f.poll()).status, "lost");
  });

  test("a file that disappears during the wait is skipped, not fatal", async () => {
    const h = fileH("a.v3", { lastModified: 5 });
    const { f } = setup([h], { sleep: async () => { h.throws = "NotFoundError"; } });
    assert.equal((await f.poll()).status, "writing");
  });

  test("empty folder → 'empty'; overlapping polls → 'busy'", async () => {
    assert.equal((await setup([]).f.poll()).status, "empty");
    let release;
    const { f } = setup([fileH("a.v3")], { sleep: () => new Promise((r) => { release = r; }) });
    const p1 = f.poll();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal((await f.poll()).status, "busy");
    release();
    assert.equal((await p1).status, "loaded");
  });
});

describe("readGameFolder", () => {
  const goods = `ammunition = {\n cost = 50\n}\nsmall_arms = {\n cost = 40\n}\n`;
  const goods2 = `grain = {\n cost = 20\n}\n`;
  const game = () => dirH("game", [
    dirH("localization", [
      dirH("english", [
        fileH("zz_l_english.yml", { text: `l_english:\n ESP:0 "España"\n` }),
        fileH("countries_l_english.yml", { text: `l_english:\n ESP:0 "Spain"\n title:0 "Kingdom of $ESP$"\n` }),
        fileH("notes.txt", { text: `ESP:0 "Nope"` }),
        dirH("sub", [fileH("goods_l_english.yml", { text: `l_english:\n grain:0 "Grain"\n` })]),
      ]),
      dirH("french", [fileH("x_l_french.yml", { text: `l_french:\n ESP:0 "Espagne"\n` })]),
    ]),
    dirH("common", [dirH("goods", [
      fileH("10_more.txt", { text: goods2 }),
      fileH("00_goods.txt", { text: goods }),
      fileH("readme.md", { text: "x = { cost = 1 }" }),
    ])]),
  ]);

  test("accepts the 'game' folder: English yml merged in path order, goods in filename order", async () => {
    const r = await readGameFolder(game());
    assert.equal(r.loc.ESP, "España"); // zz_… sorts after countries_…
    assert.equal(r.loc.title, "Kingdom of España");
    assert.equal(r.loc.grain, "Grain");
    assert.deepEqual(r.goods.map((g) => g.key), ["ammunition", "small_arms", "grain"]);
    assert.deepEqual(r.goods.map((g) => g.cost), [50, 40, 20]);
    assert.equal(r.locFiles, 3);
    assert.equal(r.goodsFiles, 2);
  });

  test("accepts the 'Victoria 3' install folder containing game/", async () => {
    const r = await readGameFolder(dirH("Victoria 3", [dirH("binaries"), game()]));
    assert.equal(r.loc.ESP, "España");
    assert.equal(r.goods.length, 3);
  });

  test("any other folder → error naming what to pick", async () => {
    await assert.rejects(readGameFolder(dirH("Documents", [fileH("a.txt")])), /Victoria 3/);
  });
});

describe("readGameFolder fix round 1", () => {
  const yml = (k, v) => `l_english:\n ${k}:0 "${v}"\n`;
  const goodsDir = () => dirH("common", [dirH("goods", [fileH("00_goods.txt", { text: "grain = {\n cost = 20\n}\n" })])]);

  test("localization/english/replace/ is applied last, over files that sort after it", async () => {
    const g = dirH("game", [
      dirH("localization", [dirH("english", [
        fileH("a_l_english.yml", { text: yml("ESP", "A") }),
        dirH("replace", [fileH("r_l_english.yml", { text: yml("ESP", "Replaced") })]),
        fileH("zz_l_english.yml", { text: yml("ESP", "Late") }),
        fileH("t_l_english.yml", { text: `l_english:\n other:0 "$ESP$"\n` }),
      ])]),
      goodsDir(),
    ]);
    const r = await readGameFolder(g);
    assert.equal(r.loc.ESP, "Replaced");
    assert.equal(r.loc.other, "Replaced");
  });

  test("neither part present → clear error", async () => {
    await assert.rejects(readGameFolder(dirH("Victoria 3", [dirH("game", [dirH("gfx")])])),
      /doesn't look like the Victoria 3 folder.*steamapps\/common\/Victoria 3/);
  });

  test("only goods → loads goods, reports missing localisation, hasNames false", async () => {
    const r = await readGameFolder(dirH("game", [goodsDir()]));
    assert.equal(r.goods.length, 1);
    assert.equal(r.hasNames, false);
    assert.deepEqual(r.missing, ["localization/english"]);
  });

  test("only localisation → hasNames true, reports missing goods", async () => {
    const r = await readGameFolder(dirH("game", [dirH("localization", [dirH("english", [fileH("a_l_english.yml", { text: yml("ESP", "Spain") })])])]));
    assert.equal(r.loc.ESP, "Spain");
    assert.equal(r.hasNames, true);
    assert.deepEqual(r.missing, ["common/goods"]);
  });

  test("english folder with no yml files counts as missing localisation", async () => {
    const r = await readGameFolder(dirH("game", [dirH("localization", [dirH("english", [])]), goodsDir()]));
    assert.equal(r.hasNames, false);
    assert.deepEqual(r.missing, ["localization/english"]);
  });

  test("bounded concurrency, results in order, progress reported", async () => {
    let inFlight = 0, peak = 0;
    const files = Array.from({ length: 100 }, (_, i) => ({
      kind: "file", name: `f${String(i).padStart(3, "0")}_l_english.yml`,
      async getFile() {
        inFlight++; peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, (i * 7) % 5));
        inFlight--;
        return { async text() { return `l_english:\n k${i}:0 "v${i}"\n last:0 "${i}"\n`; } };
      },
    }));
    const progress = [];
    const g = dirH("game", [dirH("localization", [dirH("english", files)])]);
    const r = await readGameFolder(g, { concurrency: 8, onProgress: (d, t) => progress.push([d, t]) });
    assert.ok(peak <= 8, `peak ${peak}`);
    assert.ok(peak > 1, "reads run in parallel");
    assert.equal(r.loc.last, "99", "file order kept (last file wins)");
    assert.equal(r.loc.k42, "v42");
    assert.deepEqual(progress[progress.length - 1], [100, 100]);
    assert.ok(progress.length >= 100);
  });

  test("mapPool keeps order and respects the bound", async () => {
    const { mapPool } = await import("../src/follow.js");
    let inFlight = 0, peak = 0;
    const out = await mapPool([5, 1, 4, 2, 3, 0], 2, async (x) => {
      inFlight++; peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, x));
      inFlight--;
      return x * 10;
    });
    assert.deepEqual(out, [50, 10, 40, 20, 30, 0]);
    assert.equal(peak, 2);
    assert.deepEqual(await mapPool([], 4, async () => 1), []);
  });
});

describe("readGameFolder from a file list (<input webkitdirectory>)", () => {
  // Like File objects from an <input webkitdirectory>: {path: webkitRelativePath, file}.
  let reads = 0;
  const f = (path, text) => ({ path, file: { name: path.split("/").pop(), async text() { reads++; return text; } } });
  const yml = (k, v) => `l_english:\n ${k}:0 "${v}"\n`;
  const install = (root = "Victoria 3/game/") => [
    f(`${root}localization/english/zz_l_english.yml`, yml("ESP", "España")),
    f(`${root}localization/english/countries_l_english.yml`, `l_english:\n ESP:0 "Spain"\n title:0 "Kingdom of $ESP$"\n`),
    f(`${root}localization/english/notes.txt`, `ESP:0 "Nope"`),
    f(`${root}localization/english/sub/goods_l_english.yml`, yml("grain", "Grain")),
    f(`${root}localization/english/replace/r_l_english.yml`, yml("grain", "Wheat")),
    f(`${root}localization/french/x_l_french.yml`, `l_french:\n ESP:0 "Espagne"\n`),
    f(`${root}common/goods/10_more.txt`, "grain = {\n cost = 20\n}\n"),
    f(`${root}common/goods/00_goods.txt`, "ammunition = {\n cost = 50\n}\n"),
    f(`${root}common/goods/sub/99_deep.txt`, "deep = {\n cost = 1\n}\n"),
    f(`${root}common/goods/readme.md`, "x = { cost = 1 }"),
    f(`${root}gfx/a.dds`, "binary"),
  ];

  test("the 'Victoria 3' folder: same merge order, replace/ last, goods in filename order, only needed files read", async () => {
    reads = 0;
    const r = await readGameFolder(install());
    assert.equal(r.loc.ESP, "España");
    assert.equal(r.loc.title, "Kingdom of España");
    assert.equal(r.loc.grain, "Wheat");
    assert.deepEqual(r.goods.map((g) => g.key), ["ammunition", "grain"]);
    assert.equal(r.locFiles, 4);
    assert.equal(r.goodsFiles, 2);
    assert.equal(reads, 6);
    assert.deepEqual(r.missing, []);
  });

  test("the 'game' folder itself works too", async () => {
    const r = await readGameFolder(install("game/"));
    assert.equal(r.loc.ESP, "España");
    assert.equal(r.goods.length, 2);
  });

  test("a Windows-style relative path (backslashes) is accepted", async () => {
    const r = await readGameFolder(install().map((x) => ({ ...x, path: x.path.replace(/\//g, "\\") })));
    assert.equal(r.goods.length, 2);
  });

  test("any other folder → the same error", async () => {
    await assert.rejects(readGameFolder([f("Documents/a.txt", "x")]), /doesn't look like the Victoria 3 folder/);
    await assert.rejects(readGameFolder([]), /doesn't look like the Victoria 3 folder/);
  });

  test("goods only → missing localisation; bounded reads with progress", async () => {
    let inFlight = 0, peak = 0;
    const list = Array.from({ length: 50 }, (_, i) => ({
      path: `game/common/goods/${String(i).padStart(2, "0")}.txt`,
      file: { async text() { inFlight++; peak = Math.max(peak, inFlight); await new Promise((r) => setTimeout(r, i % 3)); inFlight--; return `g${i} = {\n cost = ${i}\n}\n`; } },
    }));
    const progress = [];
    const r = await readGameFolder(list, { concurrency: 4, onProgress: (d, t) => progress.push([d, t]) });
    assert.ok(peak <= 4 && peak > 1, `peak ${peak}`);
    assert.equal(r.goods[49].key, "g49");
    assert.deepEqual(r.missing, ["localization/english"]);
    assert.equal(r.hasNames, false);
    assert.deepEqual(progress[progress.length - 1], [50, 50]);
  });
});

describe("readGameFolder: map files", () => {
  const png = "PNGBYTES";
  const regions = `﻿STATE_A = { id = 1 provinces = { "x0000FF" } }\n`;
  const seas = `STATE_SEA = { id = 3000 provinces = { "x000009" } }\n`;
  const loc = `l_english:\n ESP:0 "Spain"\n`;

  test("directory handle: provinces.png as a file (not read as text), state_regions texts", async () => {
    const pngH = fileH("provinces.png", { text: png });
    const g = dirH("game", [
      dirH("localization", [dirH("english", [fileH("a_l_english.yml", { text: loc })])]),
      dirH("map_data", [pngH, fileH("rivers.png"), dirH("state_regions", [fileH("99_seas.txt", { text: seas }), fileH("00_a.txt", { text: regions }), fileH("x.md", { text: "no" })])]),
    ]);
    const r = await readGameFolder(g);
    assert.equal(r.loc.ESP, "Spain");
    assert.deepEqual(r.mapMissing, []);
    assert.equal(await r.map.provinces.text(), png);
    assert.deepEqual(r.map.regions.map((x) => x.path), ["00_a.txt", "99_seas.txt"]);
    assert.equal(r.map.regions[0].text, regions);
    assert.deepEqual(r.missing, ["common/goods"], "map files do not change the names report");
  });

  test("file list: the same from <input webkitdirectory> paths", async () => {
    let reads = 0;
    const f = (path, text) => ({ path, file: { name: path.split("/").pop(), async text() { reads++; return text; }, size: text.length } });
    const list = [
      f("Victoria 3/game/localization/english/a_l_english.yml", loc),
      f("Victoria 3/game/map_data/provinces.png", png),
      f("Victoria 3/game/map_data/state_regions/00_a.txt", regions),
      f("Victoria 3/game/map_data/state_regions/99_seas.txt", seas),
      f("Victoria 3/game/map_data/state_regions/old/zz.txt", "STATE_Z = { provinces = { x000001 } }"),
      f("Victoria 3/game/map_data/heightmap.png", "big"),
    ];
    const r = await readGameFolder(list);
    assert.deepEqual(r.mapMissing, []);
    assert.equal(r.map.provinces, list[1].file, "the File itself (a Blob), not read here");
    assert.deepEqual(r.map.regions.map((x) => x.path), ["00_a.txt", "99_seas.txt"]);
    assert.equal(reads, 3, "the png is not read as text");
  });

  test("no map files → names still load; mapMissing says what is missing", async () => {
    const r = await readGameFolder(dirH("game", [dirH("localization", [dirH("english", [fileH("a_l_english.yml", { text: loc })])])]));
    assert.equal(r.loc.ESP, "Spain");
    assert.equal(r.map, null);
    assert.deepEqual(r.mapMissing, ["map_data/provinces.png", "map_data/state_regions"]);
  });

  test("only state_regions → map null, png missing", async () => {
    const r = await readGameFolder([
      { path: "game/localization/english/a_l_english.yml", file: { async text() { return loc; } } },
      { path: "game/map_data/state_regions/00_a.txt", file: { async text() { return regions; } } },
    ]);
    assert.equal(r.map, null);
    assert.deepEqual(r.mapMissing, ["map_data/provinces.png"]);
  });
});

describe("readGameFolder: the minimal three-folder copy (Program Files workaround)", () => {
  // Documents\Vic3Overseer\game holding only map_data, common\goods, localization\english.
  const regions = `STATE_A = { id = 1 provinces = { "x0000FF" } }\n`;
  const loc = `l_english:\n ESP:0 "Spain"\n g:0 "Grain"\n`;
  const copy = () => dirH("game", [
    dirH("map_data", [fileH("provinces.png", { text: "PNG" }), dirH("state_regions", [fileH("00_a.txt", { text: regions })])]),
    dirH("common", [dirH("goods", [fileH("00_goods.txt", { text: "g = {\n cost = 20\n}\n" })])]),
    dirH("localization", [dirH("english", [fileH("a_l_english.yml", { text: loc })])]),
  ]);

  test("directory handle of the copy reads names, goods and map", async () => {
    const r = await readGameFolder(copy());
    assert.equal(r.loc.ESP, "Spain");
    assert.deepEqual(r.goods, [{ key: "g", cost: 20 }]);
    assert.deepEqual(r.missing, []);
    assert.deepEqual(r.mapMissing, []);
    assert.ok(r.map);
  });

  test("the copy's parent folder (Vic3Overseer containing game/) works too", async () => {
    const r = await readGameFolder(dirH("Vic3Overseer", [copy()]));
    assert.equal(r.hasNames, true);
    assert.ok(r.map);
  });

  test("file list of exactly that shape, chosen as 'game' or as its parent, forward or back slashes", async () => {
    const f = (path, text) => ({ path, file: { name: path.split("/").pop(), async text() { return text; } } });
    const files = (root) => [
      f(`${root}map_data/provinces.png`, "PNG"),
      f(`${root}map_data/state_regions/00_a.txt`, regions),
      f(`${root}common/goods/00_goods.txt`, "g = {\n cost = 20\n}\n"),
      f(`${root}localization/english/a_l_english.yml`, loc),
    ];
    for (const list of [files("game/"), files("Vic3Overseer/game/"), files("game/").map((x) => ({ ...x, path: x.path.replace(/\//g, "\\") }))]) {
      const r = await readGameFolder(list);
      assert.equal(r.loc.g, "Grain");
      assert.deepEqual(r.missing, []);
      assert.deepEqual(r.mapMissing, []);
    }
  });
});

describe("askInSequence (Reconnect folders: one prompt after the other)", () => {
  test("asks in order, never two at once, and keeps going after a refusal", async () => {
    const { askInSequence } = await import("../src/follow.js");
    const log = [];
    let open = 0, maxOpen = 0;
    const ask = async (x) => {
      log.push("start " + x); open++; maxOpen = Math.max(maxOpen, open);
      await new Promise((r) => setTimeout(r, 5));
      open--; log.push("end " + x);
      return x !== "b";
    };
    assert.deepEqual(await askInSequence(["a", "b", "c"], ask), [true, false, true]);
    assert.deepEqual(log, ["start a", "end a", "start b", "end b", "start c", "end c"]);
    assert.equal(maxOpen, 1);
  });
  test("a throwing ask counts as refused", async () => {
    const { askInSequence } = await import("../src/follow.js");
    assert.deepEqual(await askInSequence([1, 2], async (x) => { if (x === 1) throw new Error("no activation"); return true; }), [false, true]);
  });
  test("null items are skipped as false without asking", async () => {
    const { askInSequence } = await import("../src/follow.js");
    const asked = [];
    assert.deepEqual(await askInSequence([null, "g"], async (x) => { asked.push(x); return true; }), [false, true]);
    assert.deepEqual(asked, ["g"]);
  });
});
