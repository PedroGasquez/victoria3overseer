// Binary (normal/Ironman) Victoria 3 gamestate → Clausewitz text, so the text
// parser (jomini) and the rest of the app read it unchanged. Pure: no I/O.
//
// Format: a stream of u16 LE codes. A few codes are syntax or typed values
// (below); every other code is a name token, looked up in a code table that is
// NOT part of this repository (see README). Unknown codes become `__tok_<hex>`.

const EQ = 0x0001, OPEN = 0x0003, CLOSE = 0x0004;
const I32 = 0x000c, F32 = 0x000d, BOOL = 0x000e, STR = 0x000f, U32 = 0x0014, USTR = 0x0017;
const F64 = 0x0167, U64 = 0x029c, I64 = 0x0317;

// Key flags (per token id, or computed for a string key)
const NAMED = 1, RAW = 2, RAW_TOTAL_UNDER = 4, TOTAL = 8, DATE = 16;
const DATE_KEY = /date|_sample$|^last_change$|^timeout$/;
const NUMERIC = /^-?\d+$/;
/** Keys under which `total` is a raw integer, for tables that do not say. */
export const DEFAULT_RAW_TOTAL_UNDER = ["pop_by_religion_data"];

// Dates: i32 = (year + 5000) * 8760 + dayOfYear * 24 + hour (365-day years).
const CUM = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const DATE_MIN = (1 + 5000) * 8760, DATE_MAX = (2200 + 5000) * 8760;
const TWO32 = 4294967296;

const C = { SP: 0x20, MINUS: 0x2d, DOT: 0x2e, ZERO: 0x30, QUOTE: 0x22, BSL: 0x5c, EQ: 0x3d, OPEN: 0x7b, CLOSE: 0x7d };
const YES = [0x79, 0x65, 0x73], NO = [0x6e, 0x6f];

function keyFlags(s, rawKeys, rawTotalUnder) {
  if (!s || NUMERIC.test(s)) return 0;
  let f = NAMED;
  if (rawKeys.has(s)) f |= RAW;
  if (rawTotalUnder.has(s)) f |= RAW_TOTAL_UNDER;
  if (s === "total") f |= TOTAL;
  if (DATE_KEY.test(s)) f |= DATE;
  return f;
}

/**
 * @param {Uint8Array} bytes  binary gamestate (starts with the meta_data token)
 * @param {{tokens: Object<string,string>, rawKeys?: string[], rawTotalUnder?: string[]}} table
 *   tokens: {id: name}; rawKeys: keys whose fixed-point values are raw integers;
 *   rawTotalUnder: keys under which `total` is a raw integer as well
 *   (default ["pop_by_religion_data"] when the table has no such field).
 * @returns {Uint8Array} UTF-8 Clausewitz text
 */
export function binaryToText(bytes, table) {
  const rawKeys = new Set(table?.rawKeys ?? []);
  const rawTotalUnder = new Set(table?.rawTotalUnder ?? DEFAULT_RAW_TOTAL_UNDER);
  const enc = new TextEncoder();
  const latin = new TextDecoder("latin1");

  // Token id → UTF-8 name bytes and key flags, filled on first use.
  const names = new Array(65536);
  const flags = new Uint8Array(65536);
  const tokens = table?.tokens ?? {};
  const tokName = (id) => {
    const s = tokens[id] ?? `__tok_${id.toString(16)}`;
    names[id] = enc.encode(s);
    flags[id] = keyFlags(s, rawKeys, rawTotalUnder);
    return names[id];
  };

  const n = bytes.length;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let out = new Uint8Array(Math.max(1024, Math.ceil(n * 1.3)));
  let o = 0;
  const ensure = (k) => {
    if (o + k <= out.length) return;
    const next = new Uint8Array(Math.max(Math.ceil(out.length * 1.5), o + k));
    next.set(out.subarray(0, o));
    out = next;
  };
  const digits = new Uint8Array(24);
  // Non-negative safe integer → ASCII digits (ensure() done by the caller).
  const putUint = (v) => {
    let k = 0;
    do { const q = Math.floor(v / 10); digits[k++] = C.ZERO + (v - q * 10); v = q; } while (v > 0);
    while (k > 0) out[o++] = digits[--k];
  };
  const putInt = (v) => {
    ensure(24);
    if (v < 0) { out[o++] = C.MINUS; v = -v; }
    putUint(v);
  };
  const putAscii = (s) => {
    ensure(s.length);
    for (let i = 0; i < s.length; i++) out[o++] = s.charCodeAt(i);
  };
  const putBytes = (b) => {
    ensure(b.length);
    out.set(b, o);
    o += b.length;
  };
  const truncated = (at) => {
    throw new Error(`Binary save is truncated or not a Victoria 3 gamestate (byte ${at} of ${n})`);
  };
  const need = (k) => { if (p + k > n) truncated(p); };

  // Parser state
  let p = 0;
  let first = true;
  let prevEq = false; // the previous item was '='
  let eqFlags = 0; // flags of the key before that '='
  let curFlags = 0; // flags of the latest item (a key if '=' follows)
  let curStrStart = -1, curStrLen = 0, curStrQuoted = false; // latest item was a string
  // Per depth: flags of the nearest named key, and whether any named ancestor key is raw-ish.
  let depth = 0;
  let nearFlags = new Uint8Array(256), anyRaw = new Uint8Array(256);

  const fmtFixed = (lo, hi, raw) => {
    // signed 64-bit value = hi * 2^32 + lo
    if (hi >= -0x100000 && hi < 0x100000) {
      const v = hi * TWO32 + lo;
      if (raw) return putInt(v);
      const neg = v < 0, a = neg ? -v : v;
      let ip = Math.floor(a / 100000), fp = a - ip * 100000;
      if (fp < 0) { ip--; fp += 100000; } else if (fp >= 100000) { ip++; fp -= 100000; }
      ensure(32);
      if (neg) out[o++] = C.MINUS;
      putUint(ip);
      if (fp) {
        out[o++] = C.DOT;
        let d = 10000;
        while (fp) { const q = Math.floor(fp / d); out[o++] = C.ZERO + q; fp -= q * d; d /= 10; }
      }
      return;
    }
    const big = (BigInt(hi) << 32n) | BigInt(lo);
    if (raw) return putAscii(big.toString());
    const neg = big < 0n, a = neg ? -big : big;
    const fp = a % 100000n;
    putAscii((neg ? "-" : "") + (a / 100000n).toString() + (fp ? "." + fp.toString().padStart(5, "0").replace(/0+$/, "") : ""));
  };

  const putDate = (v) => {
    const y = Math.floor(v / 8760) - 5000;
    const r = v % 8760, day = Math.floor(r / 24), h = r % 24;
    let mo = 11;
    while (CUM[mo] > day) mo--;
    ensure(32);
    putUint(y); out[o++] = C.DOT; putUint(mo + 1); out[o++] = C.DOT; putUint(day - CUM[mo] + 1);
    if (h) { out[o++] = C.DOT; putUint(h); }
  };

  const isRaw = () => {
    if (prevEq && eqFlags & NAMED) return eqFlags & TOTAL ? anyRaw[depth] : eqFlags & RAW;
    const f = nearFlags[depth];
    return f & TOTAL ? anyRaw[depth] : f & RAW;
  };

  const putString = (start, len, quoted) => {
    // Unquoted strings that would not survive as a bare word are written quoted.
    if (!quoted) {
      quoted = len === 0;
      for (let i = start; i < start + len && !quoted; i++) {
        const c = bytes[i];
        quoted = c <= C.SP || c === C.QUOTE || c === C.EQ || c === C.OPEN || c === C.CLOSE || c === 0x23;
      }
    }
    if (!quoted) {
      ensure(len);
      out.set(bytes.subarray(start, start + len), o);
      o += len;
      return;
    }
    ensure(2 * len + 2);
    out[o++] = C.QUOTE;
    for (let i = start; i < start + len; i++) {
      const c = bytes[i];
      if (c === C.QUOTE || c === C.BSL) out[o++] = C.BSL;
      out[o++] = c;
    }
    out[o++] = C.QUOTE;
  };

  while (p < n) {
    if (p + 2 > n) truncated(p);
    const id = bytes[p] | (bytes[p + 1] << 8);
    p += 2;
    if (first) first = false;
    else { ensure(1); out[o++] = C.SP; }

    if (id === EQ) {
      ensure(1);
      out[o++] = C.EQ;
      eqFlags = curStrStart >= 0
        ? keyFlags(curStrQuoted ? `"${latin.decode(bytes.subarray(curStrStart, curStrStart + curStrLen))}"` : latin.decode(bytes.subarray(curStrStart, curStrStart + curStrLen)), rawKeys, rawTotalUnder)
        : curFlags;
      prevEq = true;
      curFlags = 0;
      curStrStart = -1;
      continue;
    }

    if (id === OPEN) {
      ensure(1);
      out[o++] = C.OPEN;
      const d = depth + 1;
      if (d >= nearFlags.length) {
        const a = new Uint8Array(nearFlags.length * 2), b = new Uint8Array(nearFlags.length * 2);
        a.set(nearFlags); b.set(anyRaw);
        nearFlags = a; anyRaw = b;
      }
      if (prevEq && eqFlags & NAMED) {
        nearFlags[d] = eqFlags;
        anyRaw[d] = anyRaw[depth] || (eqFlags & (RAW | RAW_TOTAL_UNDER) ? 1 : 0);
      } else {
        nearFlags[d] = nearFlags[depth];
        anyRaw[d] = anyRaw[depth];
      }
      depth = d;
    } else if (id === CLOSE) {
      ensure(1);
      out[o++] = C.CLOSE;
      if (depth > 0) depth--;
    } else if (id === I32) {
      need(4);
      const v = dv.getInt32(p, true);
      p += 4;
      if (prevEq && eqFlags & DATE && v >= DATE_MIN && v <= DATE_MAX) putDate(v);
      else putInt(v);
    } else if (id === U32) {
      need(4);
      putInt(dv.getUint32(p, true));
      p += 4;
    } else if (id === F32) {
      need(4);
      const v = Math.round(dv.getFloat32(p, true) * 1e5) / 1e5;
      p += 4;
      if (Number.isSafeInteger(v)) putInt(v);
      else putAscii(String(v));
    } else if (id === BOOL) {
      need(1);
      putBytes(bytes[p] ? YES : NO);
      p += 1;
    } else if (id === STR || id === USTR) {
      need(2);
      const len = bytes[p] | (bytes[p + 1] << 8);
      p += 2;
      need(len);
      putString(p, len, id === STR);
      prevEq = false;
      curFlags = 0;
      curStrStart = p;
      curStrLen = len;
      curStrQuoted = id === STR;
      p += len;
      continue;
    } else if (id === F64) {
      need(8);
      fmtFixed(dv.getUint32(p, true), dv.getInt32(p + 4, true), isRaw());
      p += 8;
    } else if (id === U64 || id === I64) {
      need(8);
      const lo = dv.getUint32(p, true), hi = id === U64 ? dv.getUint32(p + 4, true) : dv.getInt32(p + 4, true);
      if (hi >= -0x100000 && hi < 0x100000) putInt(hi * TWO32 + lo);
      else putAscii((id === U64 ? dv.getBigUint64(p, true) : dv.getBigInt64(p, true)).toString());
      p += 8;
    } else {
      putBytes(names[id] ?? tokName(id));
      prevEq = false;
      curFlags = flags[id];
      curStrStart = -1;
      continue;
    }
    // Every non-name, non-string item: not a named key.
    prevEq = false;
    curFlags = 0;
    curStrStart = -1;
  }
  return out.subarray(0, o);
}

/**
 * The game version a binary gamestate was saved with ("1.15.3"), read without a code
 * table: the first string near the start that looks like a version. Null when none does.
 */
export function binaryVersion(bytes, limit = 65536) {
  const end = Math.min(bytes.length, limit) - 4;
  for (let i = 0; i < end; i++) {
    if (bytes[i + 1] !== 0 || (bytes[i] !== STR && bytes[i] !== USTR)) continue;
    const len = bytes[i + 2] | (bytes[i + 3] << 8);
    if (len < 3 || len > 16 || i + 4 + len > bytes.length) continue;
    const s = String.fromCharCode(...bytes.subarray(i + 4, i + 4 + len));
    if (/^\d+\.\d+(\.\d+){0,2}$/.test(s)) return s;
  }
  return null;
}
