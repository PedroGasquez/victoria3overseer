// Rebuild the code table for a game version from two saves of the same moment:
//
//   node --max-old-space-size=8192 tools/learn-tokens.mjs <normal.v3> <debug.v3> [out.json]
//
// normal.v3: a normal or Ironman (binary) save; debug.v3: the same moment saved with
// -debug_mode (text). Default output: tables/vic3-<version>-tokens.json.
//
// Both files are read as trees and walked side by side. Where the two have the same shape,
// each binary code votes for the word at the same place in the text. Blocks of different
// sizes (the saves are never quite equal) are matched by the keys already known, over
// several passes. A code is kept only when nearly all its votes agree.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readEnvelope } from "../src/envelope.js";
import { binaryVersion } from "../src/binary.js";

const CODE = { EQ: 1, OPEN: 3, CLOSE: 4, I32: 0x0c, F32: 0x0d, BOOL: 0x0e, STR: 0x0f, U32: 0x14, USTR: 0x17, F64: 0x167, U64: 0x29c, I64: 0x317 };
// Item kinds: a name (binary: code; text: bare word), a string, a number, a fixed-point number, yes/no, "=", "{", "}"
const K = { NAME: 1, STR: 2, NUM: 3, FIXED: 4, BOOL: 5, EQ: 6, OPEN: 7, CLOSE: 8 };

/** Growable item list: kind, position (and end) in the file, and for "{" the index of its "}". */
class Items {
  constructor(n) { this.cap = Math.max(1024, n); this.kind = new Uint8Array(this.cap); this.a = new Uint32Array(this.cap); this.b = new Uint32Array(this.cap); this.n = 0; this.stack = []; }
  push(kind, a, b) {
    if (this.n === this.cap) {
      this.cap *= 2;
      for (const k of ["kind", "a", "b"]) { const next = new this[k].constructor(this.cap); next.set(this[k]); this[k] = next; }
    }
    if (kind === K.OPEN) this.stack.push(this.n);
    if (kind === K.CLOSE) {
      if (!this.stack.length) throw new Error("Unbalanced braces: not a Victoria 3 gamestate");
      this.b[this.stack.pop()] = this.n;
    }
    this.kind[this.n] = kind; this.a[this.n] = a; if (kind !== K.OPEN) this.b[this.n] = b;
    this.n++;
  }
  done() { if (this.stack.length) throw new Error("The save ends inside a block (still being written?)"); return this; }
}

function readBinary(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), it = new Items(bytes.length >> 2);
  const size = { [CODE.I32]: 4, [CODE.U32]: 4, [CODE.F32]: 4, [CODE.BOOL]: 1, [CODE.F64]: 8, [CODE.U64]: 8, [CODE.I64]: 8 };
  let p = 0;
  while (p + 2 <= bytes.length) {
    const id = dv.getUint16(p, true); p += 2;
    if (id === CODE.EQ) it.push(K.EQ, p, p);
    else if (id === CODE.OPEN) it.push(K.OPEN, p, 0);
    else if (id === CODE.CLOSE) it.push(K.CLOSE, p, p);
    else if (id === CODE.STR || id === CODE.USTR) { const n = dv.getUint16(p, true); it.push(K.STR, p + 2, p + 2 + n); p += 2 + n; }
    else if (size[id]) { it.push(id === CODE.BOOL ? K.BOOL : id === CODE.F64 ? K.FIXED : K.NUM, p, id); p += size[id]; }
    else it.push(K.NAME, id, 0);
  }
  return it.done();
}

function readText(b) {
  const it = new Items(b.length >> 3);
  let p = b[0] === 0xef ? 3 : 0;
  const n = b.length;
  while (p < n) {
    const c = b[p];
    if (c <= 0x20) { p++; continue; }
    if (c === 0x23) { while (p < n && b[p] !== 10) p++; continue; }
    if (c === 0x3d) { it.push(K.EQ, p, ++p); continue; }
    if (c === 0x7b) { it.push(K.OPEN, p++, 0); continue; }
    if (c === 0x7d) { it.push(K.CLOSE, p, ++p); continue; }
    if (c === 0x22) {
      const s = ++p;
      while (p < n && b[p] !== 0x22) p += b[p] === 0x5c ? 2 : 1;
      it.push(K.STR, s, p++);
      continue;
    }
    const s = p;
    while (p < n && b[p] > 0x20 && b[p] !== 0x3d && b[p] !== 0x7b && b[p] !== 0x7d && b[p] !== 0x22 && b[p] !== 0x23) p++;
    const len = p - s;
    const word = (w) => len === w.length && [...w].every((x, i) => b[s + i] === x.charCodeAt(0));
    let numeric = true;
    for (let i = s; i < p && numeric; i++) numeric = (b[i] >= 0x30 && b[i] <= 0x39) || b[i] === 0x2e || (i === s && b[i] === 0x2d && len > 1);
    it.push(numeric ? K.NUM : word("yes") || word("no") ? K.BOOL : K.NAME, s, p);
  }
  return it.done();
}

/**
 * @param {Uint8Array} bin binary gamestate  @param {Uint8Array} txt text gamestate
 * @returns {{tokens: Object<string,string>, rawKeys: string[], rawTotalUnder: string[], stats: object}}
 */
export function learnTokens(bin, txt, { passes = 5, minShare = 0.9 } = {}) {
  const A = readBinary(bin), B = readText(txt);
  const dec = new TextDecoder(), dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const textOf = (i) => dec.decode(txt.subarray(B.a[i], B.b[i]));
  let known = new Map(), votes, raw;
  const vote = (m, k, v) => { if (!m.has(k)) m.set(k, new Map()); const x = m.get(k); x.set(v, (x.get(v) ?? 0) + 1); };

  /** Children of a block as [key item | -1, value item]. */
  const children = (I, from, to) => {
    const out = [];
    for (let i = from; i < to;) {
      const keyed = I.kind[i + 1] === K.EQ && i + 2 < to;
      const v = keyed ? i + 2 : i;
      out.push([keyed ? i : -1, v]);
      i = (I.kind[v] === K.OPEN ? I.b[v] : v) + 1;
    }
    return out;
  };
  const binKey = (i) => {
    const k = A.kind[i];
    if (k === K.NAME) return known.get(A.a[i]) ?? null;
    if (k === K.STR) return dec.decode(bin.subarray(A.a[i], A.b[i]));
    if (k === K.NUM) return String(A.b[i] === CODE.U32 ? dv.getUint32(A.a[i], true) : dv.getInt32(A.a[i], true));
    return null;
  };
  const scalarFits = (a, b) => {
    const x = A.kind[a], y = B.kind[b];
    if (x === K.NAME) return y === K.NAME;
    if (x === K.OPEN || y === K.OPEN) return x === y;
    if (x === K.BOOL || y === K.BOOL) return x === y;
    if (x === K.STR) return (y === K.STR || y === K.NAME || y === K.NUM) && dec.decode(bin.subarray(A.a[a], A.b[a])) === textOf(b);
    return y === K.NUM || y === K.STR; // numbers and dates: the value may differ a little
  };
  const pair = (ca, cb, ctx) => {
    const [ka, va] = ca, [kb, vb] = cb;
    if (ka >= 0 && A.kind[ka] === K.NAME && B.kind[kb] === K.NAME) vote(votes, A.a[ka], textOf(kb));
    const key = ka >= 0 && B.kind[kb] === K.NAME ? textOf(kb) : null;
    if (A.kind[va] === K.NAME && B.kind[vb] === K.NAME) vote(votes, A.a[va], textOf(vb));
    const near = key ?? ctx.near;
    if (A.kind[va] === K.FIXED && B.kind[vb] === K.NUM && near) {
      const v = Number(dv.getBigInt64(A.a[va], true)), y = Number(textOf(vb));
      // the same number read as an integer or as 1/100000ths
      if (v !== 0 && (v === y || Math.abs(v / 1e5 - y) < 1e-6)) vote(raw, near === "total" ? `total<${ctx.parent}` : near, v === y);
    }
    if (A.kind[va] === K.OPEN) walk(va + 1, A.b[va], vb + 1, B.b[vb], { near, parent: key ? key : ctx.parent });
  };
  const fits = (ca, cb) => {
    if ((ca[0] >= 0) !== (cb[0] >= 0) || !scalarFits(ca[1], cb[1])) return false;
    if (ca[0] < 0) return true;
    const k = binKey(ca[0]);
    if (k !== null) return k === textOf(cb[0]);
    return A.kind[ca[0]] === K.NAME && B.kind[cb[0]] === K.NAME;
  };
  const walk = (a0, a1, b0, b1, ctx) => {
    const x = children(A, a0, a1), y = children(B, b0, b1);
    if (x.length === y.length && x.every((c, i) => fits(c, y[i]))) {
      x.forEach((c, i) => pair(c, y[i], ctx));
      return;
    }
    // Different shapes: only children whose key is known on both sides, in order.
    const at = new Map();
    y.forEach((c, i) => { if (c[0] >= 0) { const k = textOf(c[0]); if (!at.has(k)) at.set(k, []); at.get(k).push(i); } });
    for (const c of x) {
      const k = c[0] >= 0 ? binKey(c[0]) : null;
      const i = k === null ? undefined : at.get(k)?.shift();
      if (i !== undefined && scalarFits(c[1], y[i][1])) pair(c, y[i], ctx);
    }
  };
  const settle = () => {
    const out = new Map();
    for (const [id, m] of votes) {
      const total = [...m.values()].reduce((s, v) => s + v, 0);
      const [name, n] = [...m].sort((p, q) => q[1] - p[1])[0];
      if (n / total >= minShare) out.set(id, name);
    }
    return out;
  };
  let used = 0;
  for (; used < passes; used++) {
    votes = new Map(); raw = new Map();
    walk(0, A.n, 0, B.n, { near: null, parent: null });
    const next = settle();
    const same = next.size === known.size && [...next].every(([k, v]) => known.get(k) === v);
    known = next;
    if (same) break;
  }
  const seen = new Set();
  for (let i = 0; i < A.n; i++) if (A.kind[i] === K.NAME) seen.add(A.a[i]);
  const isRaw = (m) => (m.get(true) ?? 0) / ((m.get(true) ?? 0) + (m.get(false) ?? 0)) >= minShare;
  const rawNames = [...raw].filter(([, m]) => isRaw(m)).map(([k]) => k);
  return {
    tokens: Object.fromEntries([...known].sort((p, q) => p[0] - q[0]).map(([k, v]) => [String(k), v])),
    rawKeys: rawNames.filter((k) => !k.startsWith("total<")).sort(),
    rawTotalUnder: rawNames.filter((k) => k.startsWith("total<") && k !== "total<null").map((k) => k.slice(6)).sort(),
    stats: { codes: seen.size, learned: known.size, conflicting: votes.size - known.size, passes: used + 1 },
  };
}

function main([normal, debug, outArg]) {
  if (!normal || !debug) {
    console.error("Usage: node --max-old-space-size=8192 tools/learn-tokens.mjs <normal.v3> <debug.v3> [out.json]");
    process.exit(2);
  }
  const a = readEnvelope(readFileSync(normal), { binary: true }), b = readEnvelope(readFileSync(debug));
  if (a.kind !== "binary" || !a.gamestate) throw new Error(`${normal} is not a binary save`);
  if (b.kind !== "text") throw new Error(`${debug} is not a debug (text) save`);
  const version = binaryVersion(a.gamestate);
  if (!version && !outArg) throw new Error("The save's game version was not found: give an output file name.");
  const { stats, ...table } = learnTokens(a.gamestate, b.gamestate);
  const out = outArg ?? join(fileURLToPath(new URL("../tables/", import.meta.url)), `vic3-${version}-tokens.json`);
  if (existsSync(out)) throw new Error(`${out} already exists: move it away or give another output name.`);
  writeFileSync(out, JSON.stringify({ version, ...table }, null, 0).replace(/,"/g, ',\n"') + "\n");
  console.log(`${out}: ${stats.learned} of ${stats.codes} codes (${stats.conflicting} dropped for disagreeing), ${stats.passes} passes.`);
  console.log("Check it: build the page, open the normal save and the debug save, and compare the figures.");
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(1); }
}
