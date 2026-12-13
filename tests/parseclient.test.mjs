import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createParseClient, latestWins } from "../src/parseclient.js";

class FakeWorker {
  static made = [];
  constructor() { this.sent = []; this.terminated = false; FakeWorker.made.push(this); }
  postMessage(m) { this.sent.push(m); }
  terminate() { this.terminated = true; }
  reply(data) { this.onmessage?.({ data }); }
}
function fakeTimers() {
  const t = { list: [] };
  t.set = (fn, ms) => { const h = { fn, ms, live: true }; t.list.push(h); return h; };
  t.clear = (h) => { if (h) h.live = false; };
  t.fire = () => t.list.filter((h) => h.live).forEach((h) => { h.live = false; h.fn(); });
  return t;
}
const mk = () => {
  FakeWorker.made = [];
  const t = fakeTimers();
  const c = createParseClient(() => new FakeWorker(), { timeoutMs: 60000, setTimer: t.set, clearTimer: t.clear });
  return { c, t };
};
const buf = () => new ArrayBuffer(4);

describe("createParseClient", () => {
  test("replies resolve in order", async () => {
    const { c } = mk();
    const a = c.parse(buf()), b = c.parse(buf());
    const w = FakeWorker.made[0];
    w.reply({ ok: true, model: 1 }); w.reply({ ok: true, model: 2 });
    assert.deepEqual(await a, { ok: true, model: 1 });
    assert.deepEqual(await b, { ok: true, model: 2 });
    assert.equal(FakeWorker.made.length, 1);
  });
  test("timeout (60 s) → error result, worker terminated and recreated next time", async () => {
    const { c, t } = mk();
    const p = c.parse(buf());
    assert.equal(t.list[0].ms, 60000);
    t.fire();
    const r = await p;
    assert.equal(r.ok, false); assert.equal(r.reason, "error"); assert.match(r.message, /timed out|60 s/i);
    assert.equal(FakeWorker.made[0].terminated, true);
    c.parse(buf());
    assert.equal(FakeWorker.made.length, 2);
  });
  test("timer is cleared on reply", async () => {
    const { c, t } = mk();
    const p = c.parse(buf());
    FakeWorker.made[0].reply({ ok: true, model: 1 });
    await p;
    assert.equal(t.list.filter((h) => h.live).length, 0);
  });
  test("onerror and onmessageerror fail all pending and reset", async () => {
    for (const ev of ["onerror", "onmessageerror"]) {
      const { c } = mk();
      const a = c.parse(buf()), b = c.parse(buf());
      FakeWorker.made[0][ev]({ message: "boom", preventDefault() {} });
      for (const r of [await a, await b]) assert.equal(r.ok, false);
      assert.equal(FakeWorker.made[0].terminated, true);
      c.parse(buf());
      assert.equal(FakeWorker.made.length, 2, ev);
    }
  });
  test("a late reply from a reset worker is ignored", async () => {
    const { c, t } = mk();
    const p = c.parse(buf()); t.fire(); await p;
    const q = c.parse(buf());
    FakeWorker.made[0].reply({ ok: true, model: "stale" });
    FakeWorker.made[1].reply({ ok: true, model: "fresh" });
    assert.deepEqual(await q, { ok: true, model: "fresh" });
  });
});

describe("latestWins", () => {
  test("only the newest token is current", () => {
    const g = latestWins();
    const a = g.next(), b = g.next();
    assert.equal(g.isLatest(a), false);
    assert.equal(g.isLatest(b), true);
  });
});

describe("createParseClient when the Worker cannot be created", () => {
  test("makeWorker throws → resolves {ok:false, reason:'error'}, never rejects; next parse retries", async () => {
    let calls = 0;
    const t = fakeTimers();
    const c = createParseClient(() => { calls++; throw new Error("no workers here"); },
      { timeoutMs: 60000, setTimer: t.set, clearTimer: t.clear });
    const r = await c.parse(buf());
    assert.equal(r.ok, false);
    assert.equal(r.reason, "error");
    assert.match(r.message, /no workers here/);
    assert.equal(t.list.filter((h) => h.live).length, 0, "no timer left running");
    await c.parse(buf());
    assert.equal(calls, 2);
  });
});

describe("createParseClient: extra message fields", () => {
  test("parse(buf, {preferTag}) sends them with the bytes", () => {
    const { c } = mk();
    const b = buf();
    c.parse(b, { preferTag: "GBR" });
    c.parse(buf());
    const [m1, m2] = FakeWorker.made[0].sent;
    assert.equal(m1.bytes, b);
    assert.equal(m1.preferTag, "GBR");
    assert.equal(m2.preferTag, undefined);
  });
});
