import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { Names } from "../src/gamefiles.js";
import { COUNTRY_KEY, readPref, writePref, chooseModel, playerOptions, warningText } from "../src/players.js";

const players = [
  { user: "andy", country: 6, tag: "PRU" },
  { user: "me", country: 1, tag: "GBR" },
];
const model = (id) => ({ playerId: id, players, tags: { 1: "GBR", 6: "PRU" }, warnings: [] });
const result = { ok: true, model: model(1), models: { 1: model(1), 6: model(6) }, defaultId: 1 };

describe("country preference (localStorage, never throws)", () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
  test("write then read", () => {
    const s = mem();
    assert.equal(writePref(s, "PRU"), true);
    assert.equal(s.m.get(COUNTRY_KEY), "PRU");
    assert.equal(readPref(s), "PRU");
  });
  test("storage that throws (blocked cookies, sandboxed frame) → null / false", () => {
    const bad = { getItem() { throw new Error("SecurityError"); }, setItem() { throw new Error("QuotaExceeded"); } };
    assert.equal(readPref(bad), null);
    assert.equal(writePref(bad, "GBR"), false);
    assert.equal(readPref(undefined), null);
    assert.equal(writePref(undefined, "GBR"), false);
  });
});

describe("chooseModel", () => {
  test("a preferred tag among the players wins", () => assert.equal(chooseModel(result, "PRU").playerId, 6));
  test("unknown or no tag → the parser's default", () => {
    assert.equal(chooseModel(result, "XXX").playerId, 1);
    assert.equal(chooseModel(result, null).playerId, 1);
  });
  test("results without models (older shape) → result.model", () => {
    assert.equal(chooseModel({ ok: true, model: model(1) }, "PRU").playerId, 1);
  });
});

describe("playerOptions", () => {
  test("one option per player: tag · localised name (user); the shown country selected", () => {
    const n = new Names({ GBR: "United Kingdom", PRU: "Prussia" });
    assert.deepEqual(playerOptions(model(1), n), [
      { id: 6, label: "PRU · Prussia (andy)", selected: false },
      { id: 1, label: "GBR · United Kingdom (me)", selected: true },
    ]);
  });
  test("without names: just the tag", () => {
    assert.equal(playerOptions(model(6), new Names())[0].label, "PRU (andy)");
  });
  test("a single player → no options (no select shown)", () => {
    assert.deepEqual(playerOptions({ ...model(1), players: [players[1]] }, new Names()), []);
    assert.deepEqual(playerOptions({ playerId: 1 }, new Names()), []);
  });
});

test("warningText joins model warnings, empty when none", () => {
  assert.equal(warningText({ warnings: [] }), "");
  assert.equal(warningText({}), "");
  assert.equal(warningText({ warnings: ["a", "b"] }), "a b");
});
