import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, openSync, readSync, closeSync, readFileSync } from "node:fs";
import { zipSync } from "fflate";
import { readEnvelope } from "../src/envelope.js";

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const cat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

test("plain text save (type 00)", () => {
  const r = readEnvelope(enc("SAV0100000000000000\nmeta_data={}"));
  assert.equal(r.kind, "text");
  assert.equal(r.saveType, "00");
  assert.ok(dec(r.gamestate).startsWith("meta_data"));
});

test("binary save (type 03) has no gamestate", () => {
  const r = readEnvelope(enc("SAV0103abcdef\n\x00\x01\x02"));
  assert.equal(r.kind, "binary");
  assert.equal(r.saveType, "03");
  assert.equal(r.gamestate, null);
});

test("binary save (type 01) has no gamestate", () => {
  const r = readEnvelope(enc("SAV0101abcdef\nxyz"));
  assert.equal(r.kind, "binary");
  assert.equal(r.gamestate, null);
});

test("zipped text save (type 02) round-trips gamestate", () => {
  const content = "date=1857.12.27\ncountry=38\n";
  const zip = zipSync({ gamestate: enc(content), meta: enc("meta_data={}") });
  const r = readEnvelope(cat(enc("SAV0102ffff\nmeta_data={ a=1 }\n"), zip));
  assert.equal(r.kind, "text");
  assert.equal(r.saveType, "02");
  assert.equal(dec(r.gamestate), content);
});

test("unknown header throws", () => {
  assert.throws(() => readEnvelope(enc("hello\nworld")), /SAV01/);
});

test("zipped save without PK or gamestate entry throws", () => {
  assert.throws(() => readEnvelope(enc("SAV0102ff\nno zip here")), /zip/i);
  const zip = zipSync({ other: enc("x") });
  assert.throws(() => readEnvelope(cat(enc("SAV0102ff\n"), zip)), /gamestate/);
});

const REAL = "/mnt/user-data/uploads/debugmode.v3";
test("real debug save is text", { skip: !existsSync(REAL) }, () => {
  const fd = openSync(REAL, "r");
  const buf = new Uint8Array(4096);
  readSync(fd, buf, 0, buf.length, 0);
  closeSync(fd);
  const r = readEnvelope(buf);
  assert.equal(r.kind, "text");
  assert.ok(dec(r.gamestate.subarray(0, 20)).startsWith("meta_data"));
});

const BIN = "/mnt/user-data/uploads/46b169cc-autosave_exit.v3";
test("real binary autosave is binary", { skip: !existsSync(BIN) }, () => {
  const fd = openSync(BIN, "r");
  const buf = new Uint8Array(4096);
  readSync(fd, buf, 0, buf.length, 0);
  closeSync(fd);
  assert.equal(readEnvelope(buf).kind, "binary");
});
