import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { isFramed, folderSupport } from "../src/env.js";

describe("isFramed", () => {
  test("top-level window", () => {
    const w = {}; w.top = w;
    assert.equal(isFramed(w), false);
  });
  test("framed: top is another window", () => assert.equal(isFramed({ top: {} }), true));
  test("reading top throws → counts as framed", () => {
    const w = {};
    Object.defineProperty(w, "top", { get() { throw new Error("SecurityError"); } });
    assert.equal(isFramed(w), true);
  });
});

describe("folderSupport", () => {
  const top = (api) => { const w = api ? { showDirectoryPicker() {} } : {}; w.top = w; return w; };
  test("Chromium top-level → picker", () => assert.deepEqual(folderSupport(top(true)), { picker: true, framed: false }));
  test("no API (Firefox/Safari) → no picker", () => assert.deepEqual(folderSupport(top(false)), { picker: false, framed: false }));
  test("framed with the API → no picker", () => {
    assert.deepEqual(folderSupport({ top: {}, showDirectoryPicker() {} }), { picker: false, framed: true });
  });
});
