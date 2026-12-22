import { test } from "node:test";
import assert from "node:assert/strict";
import { mapKey, mapSeats, COLORS } from "../src/worldmap.js";
import { swatch, renderWorldMap } from "../src/views/worldmap.js";
import { COUNTRIES } from "../src/match.js";
import { PT } from "../src/i18n/pt.js";
import MAP from "../src/map/world1836.json" with { type: "json" };

const row = (country, player = "", sure = true) => ({ country, player, sure });
test("every suggested country has a shape, in both languages, and nothing else does", () => {
  assert.deepEqual(Object.keys(MAP.c).sort(), [...COUNTRIES].sort());
  for (const c of COUNTRIES) {
    assert.equal(mapKey(c), c);
    assert.equal(mapKey(PT[c]), c);
    assert.match(MAP.c[c].d, /^M[\d.]+ [\d.]+l/);
  }
});
test("no shape has a segment that crosses the map", () => {
  for (const [k, c] of [...Object.entries(MAP.c), ["rest", { d: MAP.rest }]]) for (const part of c.d.split("z")) {
    const n = (part.split("l")[1] ?? "").match(/-?[\d.]+/g)?.map(Number) ?? [];
    for (let i = 0; i < n.length; i += 2) assert.ok(Math.hypot(n[i], n[i + 1]) < 130, `${k}: ${n[i]} ${n[i + 1]}`);
  }
});
test("names as people type them", () => {
  for (const [a, b] of [[" franca ", "France"], ["IMPÉRIO OTOMANO", "Ottoman Empire"], ["EUA", "United States"], ["China", "Great Qing"], ["Sardenha Piemonte", "Sardinia-Piedmont"]]) assert.equal(mapKey(a), b);
  for (const x of ["", "Peru", null, "constructor"]) assert.equal(mapKey(x), null);
});
test("colours follow the list; a repeated country shows its player; others are named", () => {
  const rows = [row("Brasil"), row("Peru", "Zé"), row("Brazil", "Ana"), row("")], r = mapSeats(rows);
  assert.equal(r.seats.Brazil.row, rows[2]);
  assert.equal(r.seats.Brazil.color, COLORS[2]);
  assert.deepEqual(r.missing, ["Peru"]);
  assert.equal(mapSeats([...Array(16).fill(row("")), row("Chile")]).seats.Chile.color, COLORS[0]);
  assert.ok(swatch(r.seats, rows[2]).includes(COLORS[2]));
  assert.equal(swatch(r.seats, rows[1]), "");
  assert.ok(renderWorldMap().includes("data-wact"));
});
