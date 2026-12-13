// Test helpers: hand-built binary gamestates. Uses its own tiny token tables,
// never the private code table.

export const CODE = {
  EQ: 0x0001, OPEN: 0x0003, CLOSE: 0x0004, I32: 0x000c, F32: 0x000d, BOOL: 0x000e,
  STR: 0x000f, U32: 0x0014, USTR: 0x0017, F64: 0x0167, U64: 0x029c, I64: 0x0317,
};

const CUM = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
/** Game date → binary i32. */
export const dateInt = (y, m, d, h = 0) => (y + 5000) * 8760 + (CUM[m - 1] + d - 1) * 24 + h;

/** Builder: b.tok(id).eq().i32(5)… then b.bytes(). */
export function bin() {
  const parts = [];
  const u16 = (v) => { const a = new Uint8Array(2); new DataView(a.buffer).setUint16(0, v, true); return a; };
  const typed = (code, size, set) => {
    const a = new Uint8Array(2 + size);
    const dv = new DataView(a.buffer);
    dv.setUint16(0, code, true);
    set(dv);
    parts.push(a);
    return b;
  };
  const str = (code, s) => {
    const body = typeof s === "string" ? new TextEncoder().encode(s) : s;
    parts.push(u16(code), u16(body.length), body);
    return b;
  };
  const b = {
    tok: (id) => { parts.push(u16(id)); return b; },
    eq: () => b.tok(CODE.EQ),
    open: () => b.tok(CODE.OPEN),
    close: () => b.tok(CODE.CLOSE),
    i32: (v) => typed(CODE.I32, 4, (dv) => dv.setInt32(2, v, true)),
    u32: (v) => typed(CODE.U32, 4, (dv) => dv.setUint32(2, v, true)),
    f32: (v) => typed(CODE.F32, 4, (dv) => dv.setFloat32(2, v, true)),
    bool: (v) => typed(CODE.BOOL, 1, (dv) => dv.setUint8(2, v ? 1 : 0)),
    f64: (raw) => typed(CODE.F64, 8, (dv) => dv.setBigInt64(2, BigInt(raw), true)),
    u64: (v) => typed(CODE.U64, 8, (dv) => dv.setBigUint64(2, BigInt(v), true)),
    i64: (v) => typed(CODE.I64, 8, (dv) => dv.setBigInt64(2, BigInt(v), true)),
    str: (s) => str(CODE.STR, s),
    ustr: (s) => str(CODE.USTR, s),
    raw: (bytes) => { parts.push(Uint8Array.from(bytes)); return b; },
    bytes: () => {
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) { out.set(p, o); o += p.length; }
      return out;
    },
  };
  return b;
}

/**
 * Encode a simple Clausewitz text into a binary gamestate, building the token
 * table as it goes: words → name tokens, integers → i32, decimals → fixed f64,
 * Y.M.D(.H) → i32 date, yes/no → bool, "…" → quoted string.
 * @returns {{bytes: Uint8Array, table: {tokens, rawKeys, rawTotalUnder, version}}}
 */
export function textToBinary(text, { version = "1.15.3" } = {}) {
  const tokens = {};
  const ids = new Map();
  let next = 0x1000;
  const b = bin();
  const re = /"((?:[^"\\]|\\.)*)"|[{}=]|[^\s{}="]+/g;
  let m;
  while ((m = re.exec(text))) {
    const s = m[0];
    if (s === "=") b.eq();
    else if (s === "{") b.open();
    else if (s === "}") b.close();
    else if (m[1] !== undefined) b.str(m[1].replace(/\\(.)/g, "$1"));
    else if (s === "yes" || s === "no") b.bool(s === "yes");
    else if (/^-?\d+$/.test(s)) b.i32(Number(s));
    else if (/^\d+\.\d+\.\d+(\.\d+)?$/.test(s)) {
      const [y, mo, d, h = 0] = s.split(".").map(Number);
      b.i32(dateInt(y, mo, d, h));
    } else if (/^-?\d*\.\d+$/.test(s)) b.f64(Math.round(Number(s) * 100000));
    else {
      if (!ids.has(s)) { ids.set(s, next); tokens[next] = s; next++; }
      b.tok(ids.get(s));
    }
  }
  return { bytes: b.bytes(), table: { version, tokens, rawKeys: [], rawTotalUnder: [] } };
}

const cat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

/** A plain binary save file (SAV0101) around a binary gamestate. */
export const binarySave = (gamestate) => cat(new TextEncoder().encode("SAV0101000000000000\n"), gamestate);
export { cat };
