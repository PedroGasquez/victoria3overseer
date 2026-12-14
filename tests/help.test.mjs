import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createAbortPolicy, HELP_FAST_MS } from "../src/help.js";

describe("when an AbortError from the game picker opens the help card", () => {
  const clock = () => { let t = 1000; return { now: () => t, tick: (ms) => { t += ms; } }; };

  test("a fast abort (Chrome's refusal dialog dismissed quickly) opens the card", () => {
    const c = clock(), p = createAbortPolicy(c.now);
    p.start(); c.tick(HELP_FAST_MS - 1);
    assert.equal(p.aborted(), true);
  });
  test("a slow plain Cancel does not", () => {
    const c = clock(), p = createAbortPolicy(c.now);
    p.start(); c.tick(HELP_FAST_MS + 1);
    assert.equal(p.aborted(), false);
  });
  test("exactly at the limit counts as fast", () => {
    const c = clock(), p = createAbortPolicy(c.now);
    p.start(); c.tick(HELP_FAST_MS);
    assert.equal(p.aborted(), true);
  });
  test("a second consecutive slow abort opens it", () => {
    const c = clock(), p = createAbortPolicy(c.now);
    p.start(); c.tick(5000);
    assert.equal(p.aborted(), false);
    p.start(); c.tick(5000);
    assert.equal(p.aborted(), true);
  });
  test("a success in between resets the streak", () => {
    const c = clock(), p = createAbortPolicy(c.now);
    p.start(); c.tick(5000); p.aborted();
    p.start(); p.succeeded();
    p.start(); c.tick(5000);
    assert.equal(p.aborted(), false);
  });
  test("after opening, the next slow cancel starts a new streak", () => {
    const c = clock(), p = createAbortPolicy(c.now);
    p.start(); c.tick(5000); p.aborted();
    p.start(); c.tick(5000); assert.equal(p.aborted(), true);
    p.start(); c.tick(5000); assert.equal(p.aborted(), false);
  });
});
