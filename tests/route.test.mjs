import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { VIEW_KEYS, viewFromHash, hashForView, viewFromKey, pickView } from "../src/route.js";

describe("hash <-> view", () => {
  test("seven keys in nav order", () => {
    assert.deepEqual(VIEW_KEYS, ["overview", "economy", "states", "politics", "diplomacy", "brief", "map"]);
  });
  test("hashForView / viewFromHash round-trip", () => {
    for (let i = 1; i <= 7; i++) assert.equal(viewFromHash(hashForView(i)), i);
    assert.equal(hashForView(7), "#map");
    assert.equal(hashForView(6), "#brief");
  });
  test("tolerant: case, missing #, trailing text", () => {
    assert.equal(viewFromHash("#Economy"), 2);
    assert.equal(viewFromHash("economy"), 2);
    assert.equal(viewFromHash("#states?x=1"), 3);
  });
  test("unknown or empty hash -> null", () => {
    for (const h of ["", "#", "#nope", undefined, null, "#8", "#0"]) assert.equal(viewFromHash(h), null);
  });
  test("hashForView rejects out-of-range", () => {
    assert.equal(hashForView(0), "");
    assert.equal(hashForView(8), "");
  });
});

describe("remembered view", () => {
  test("viewFromKey accepts only known keys", () => {
    assert.equal(viewFromKey("map"), 7);
    assert.equal(viewFromKey("x"), null);
    assert.equal(viewFromKey(null), null);
  });
});

describe("pickView order: hash > remembered > overview", () => {
  test("hash wins", () => assert.equal(pickView({ hash: "#map", remembered: "economy" }), 7));
  test("remembered when no hash", () => assert.equal(pickView({ hash: "", remembered: "economy" }), 2));
  test("remembered when hash is unknown", () => assert.equal(pickView({ hash: "#zzz", remembered: "politics" }), 4));
  test("default overview", () => {
    assert.equal(pickView({ hash: "", remembered: null }), 1);
    assert.equal(pickView({}), 1);
    assert.equal(pickView({ remembered: "garbage" }), 1);
  });
});
