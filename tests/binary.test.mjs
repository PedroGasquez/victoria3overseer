import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { Jomini } from "jomini";
import { binaryToText } from "../src/binary.js";
import { bin, dateInt } from "./binhelp.mjs";

// Own tiny table (never the private one).
const T = {
  version: "1.0.0",
  tokens: {
    0x100: "meta_data", 0x101: "name", 0x102: "date", 0x103: "value", 0x104: "total",
    0x105: "raw_thing", 0x106: "pop_by_religion_data", 0x107: "x", 0x108: "last_change",
    0x109: "start_date", 0x10a: "timeout", 0x10b: "gdp_sample", 0x10c: "list",
  },
  rawKeys: ["raw_thing"],
  rawTotalUnder: ["pop_by_religion_data"],
};
const tok = Object.fromEntries(Object.entries(T.tokens).map(([id, n]) => [n, Number(id)]));
const text = (b, table = T) => {
  const out = binaryToText(b.bytes(), table);
  assert.ok(out instanceof Uint8Array, "returns bytes");
  return new TextDecoder("utf-8", { fatal: true }).decode(out);
};

describe("binaryToText: structure and tokens", () => {
  test("name tokens, =, { and }", () => {
    assert.equal(text(bin().tok(tok.meta_data).eq().open().tok(tok.name).eq().tok(tok.x).close()),
      "meta_data = { name = x }");
  });
  test("unknown token ids become __tok_<hex> keys", () => {
    assert.equal(text(bin().tok(0x1ff).eq().i32(1).tok(0xbeef)), "__tok_1ff = 1 __tok_beef");
  });
  test("empty input → empty output", () => {
    assert.equal(text(bin()), "");
  });
  test("a truncated value throws a clear error", () => {
    const b = bin().tok(tok.x).eq().i32(5).bytes();
    assert.throws(() => binaryToText(b.subarray(0, b.length - 2), T), /truncated/i);
    assert.throws(() => binaryToText(bin().tok(tok.x).raw([0x01]).bytes(), T), /truncated/i);
  });
});

describe("binaryToText: scalar types", () => {
  test("i32, u32, i64, u64 (exact beyond 2^53)", () => {
    assert.equal(text(bin().tok(tok.x).eq().i32(-42).tok(tok.x).eq().u32(4294967295)),
      "x = -42 x = 4294967295");
    assert.equal(text(bin().tok(tok.x).eq().u64("18446744073709551615").tok(tok.x).eq().i64("-9007199254740993")),
      "x = 18446744073709551615 x = -9007199254740993");
  });
  test("f32 rounded to 5 decimals", () => {
    assert.equal(text(bin().tok(tok.x).eq().f32(0.1).tok(tok.x).eq().f32(-1.5).tok(tok.x).eq().f32(3)),
      "x = 0.1 x = -1.5 x = 3");
  });
  test("bool → yes/no", () => {
    assert.equal(text(bin().tok(tok.x).eq().bool(true).tok(tok.x).eq().bool(false)), "x = yes x = no");
  });
  test("fixed-point f64: value / 100000, up to 5 decimals, trailing zeros trimmed", () => {
    const b = bin();
    for (const raw of [150000, -250, 100000, 0, 1, -100000, 12345678901, "1152921504606846977"]) b.tok(tok.value).eq().f64(raw);
    assert.equal(text(b),
      "value = 1.5 value = -0.0025 value = 1 value = 0 value = 0.00001 value = -1 value = 123456.78901 " +
      "value = 11529215046068.46977");
  });
  test("quoted strings are UTF-8, with \" and \\ escaped; unquoted strings raw", () => {
    const s = text(bin().tok(tok.name).eq().str("népi").tok(tok.name).eq().str('a"b\\c').tok(tok.name).eq().ustr("gov_x"));
    assert.equal(s, 'name = "népi" name = "a\\"b\\\\c" name = gov_x');
  });
});

describe("binaryToText: raw (unscaled) f64 keys", () => {
  test("a raw key keeps the integer, also for values in its blocks", () => {
    assert.equal(text(bin().tok(tok.raw_thing).eq().f64(123)), "raw_thing = 123");
    assert.equal(text(bin().tok(tok.raw_thing).eq().open().f64(5).f64(7).close()), "raw_thing = { 5 7 }");
    assert.equal(text(bin().tok(tok.raw_thing).eq().open().i32(3).eq().f64(9).close()), "raw_thing = { 3 = 9 }");
  });
  test("other keys are scaled, also inside a raw key's named children", () => {
    assert.equal(text(bin().tok(tok.value).eq().f64(123)), "value = 0.00123");
    assert.equal(text(bin().tok(tok.raw_thing).eq().open().tok(tok.value).eq().f64(100000).close()),
      "raw_thing = { value = 1 }");
  });
  test("a table without rawTotalUnder still keeps total raw under pop_by_religion_data", () => {
    const { rawTotalUnder, ...noField } = T;
    assert.deepEqual(rawTotalUnder, ["pop_by_religion_data"]);
    const out = new TextDecoder().decode(binaryToText(
      bin().tok(tok.pop_by_religion_data).eq().open().tok(tok.total).eq().f64(7).close().bytes(), noField));
    assert.equal(out, "pop_by_religion_data = { total = 7 }");
  });
  test("total is raw only under a raw key or pop_by_religion_data", () => {
    assert.equal(text(bin().tok(tok.total).eq().f64(100000)), "total = 1");
    assert.equal(text(bin().tok(tok.pop_by_religion_data).eq().open().tok(tok.total).eq().f64(7).close()),
      "pop_by_religion_data = { total = 7 }");
    assert.equal(text(bin().tok(tok.raw_thing).eq().open().open().tok(tok.total).eq().f64(8).close().close()),
      "raw_thing = { { total = 8 } }");
    assert.equal(text(bin().tok(tok.x).eq().open().tok(tok.total).eq().f64(100000).close()), "x = { total = 1 }");
  });
});

describe("binaryToText: dates", () => {
  test("i32 after a date-like key → Y.M.D, with .H when the hour is not 0", () => {
    assert.equal(text(bin().tok(tok.date).eq().i32(dateInt(1836, 1, 1))), "date = 1836.1.1");
    assert.equal(text(bin().tok(tok.start_date).eq().i32(dateInt(1857, 12, 27, 6))), "start_date = 1857.12.27.6");
    assert.equal(text(bin().tok(tok.last_change).eq().i32(dateInt(1900, 3, 1))), "last_change = 1900.3.1");
    assert.equal(text(bin().tok(tok.timeout).eq().i32(dateInt(1836, 2, 28, 18))), "timeout = 1836.2.28.18");
    assert.equal(text(bin().tok(tok.gdp_sample).eq().i32(dateInt(1840, 12, 31))), "gdp_sample = 1840.12.31");
  });
  test("not a date: other keys, values in lists, years outside 1..2200, u32", () => {
    const d = dateInt(1836, 1, 1);
    assert.equal(text(bin().tok(tok.value).eq().i32(d)), `value = ${d}`);
    assert.equal(text(bin().tok(tok.date).eq().open().i32(d).close()), `date = { ${d} }`);
    assert.equal(text(bin().tok(tok.date).eq().i32(dateInt(2300, 1, 1))), `date = ${dateInt(2300, 1, 1)}`);
    assert.equal(text(bin().tok(tok.date).eq().i32(5)), "date = 5");
    assert.equal(text(bin().tok(tok.date).eq().u32(d)), `date = ${d}`);
  });
});

describe("binaryToText output is a valid text gamestate", () => {
  let jomini;
  before(async () => { jomini = await Jomini.initialize(); });
  test("jomini reads it back", () => {
    const b = bin().tok(tok.meta_data).eq().open()
      .tok(tok.name).eq().str("Reino de España")
      .tok(tok.date).eq().i32(dateInt(1840, 3, 2, 6))
      .tok(tok.value).eq().f64(-250)
      .tok(tok.list).eq().open().i32(1).i32(2).close()
      .tok(0x1ff).eq().bool(true)
      .close();
    const v = jomini.parseText(binaryToText(b.bytes(), T), { encoding: "utf8" }, (q) => q.at("/meta_data"));
    assert.equal(v.name, "Reino de España");
    assert.equal(v.value, -0.0025);
    assert.deepEqual(v.list, [1, 2]);
    assert.equal(v.__tok_1ff, true);
    assert.ok(String(v.date instanceof Date ? v.date.toISOString() : v.date).startsWith("1840"), String(v.date));
  });
});
