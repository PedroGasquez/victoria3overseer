// Runs live/schema.sql in a throwaway PostgreSQL and attacks it. Not part of `npm test`: it needs
// a server. PGURL=postgres://user@host/db PG_MODULE=<path to node_modules/pg> node --test live/db.test.mjs
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const pg = createRequire(import.meta.url)(process.env.PG_MODULE ?? "pg");
const SQL = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");
const root = new pg.Client(process.env.PGURL), web = new pg.Pool({ connectionString: process.env.PGURL, max: 20, options: "-c role=anon" });
const call = async (fn, args = {}) => {
  const k = Object.keys(args);
  const r = await web.query(`select public.${fn}(${k.map((n, i) => `${n} => $${i + 1}`).join(", ")}) r`, k.map((n) => (n === "p_data" ? JSON.stringify(args[n]) : args[n])));
  return r.rows[0].r;
};
const fails = (p, code) => assert.rejects(p, (e) => (assert.equal(e.message, code), true));
const token = (c) => c.repeat(32);
const now = () => Math.floor(Date.now() / 60000);
const make = (over = {}) => call("match_create", { p_data: { name: "Mesa", start: now() + 60, version: "1.15.3", mods: "", rules: "a\nb", seats: [{ country: "França", player: "Ana", sure: true }, { country: "Japão" }, { country: "Brasil" }], ...over } });

before(async () => {
  await root.connect();
  await root.query("drop schema if exists overseer cascade; do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;");
  await root.query(SQL);
  await root.query(SQL); // twice: running it again must be safe
});
after(async () => { await web.end(); await root.end(); });

test("create, read, and no secrets in what is read", async () => {
  const { id, key } = await make();
  assert.match(id, /^[0-9a-f]{12}$/); assert.match(key, /^[0-9a-f]{32}$/);
  const m = await call("match_get", { p_id: id });
  assert.equal(m.owner, false); assert.equal(m.name, "Mesa"); assert.equal(m.rules, "a\nb"); assert.equal(m.start, now() + 60);
  assert.deepEqual(m.seats.map((s) => [s.country, s.player, s.sure, s.mine]), [["França", "Ana", true, false], ["Japão", null, false, false], ["Brasil", null, false, false]]);
  assert.ok(!/hash|key|token/.test(JSON.stringify(m)));
  assert.equal((await call("match_get", { p_id: id, p_key: key })).owner, true);
  assert.deepEqual(await call("match_get", { p_id: id, p_rev: m.rev }), { same: true });
  assert.ok(Math.abs(m.expires - (Date.now() + 3600e3 + 30 * 864e5)) < 120e3);
});
test("the public role reaches neither tables nor helpers", async () => {
  for (const q of ["select * from overseer.matches", "insert into overseer.seats(match_id) values('x')", "select overseer.show('a','b','c')", "select overseer.purge()", "delete from overseer.matches"]) {
    await assert.rejects(web.query(q), /permission denied/, q);
  }
});
test("a player takes, changes and leaves only their own seat", async () => {
  const { id } = await make(), seats = (await call("match_get", { p_id: id })).seats;
  const m = await call("match_take", { p_id: id, p_token: token("a"), p_seat: seats[1].id, p_player: "  Eva\n x " });
  assert.equal(m.seats[1].player, "Eva x"); assert.equal(m.seats[1].mine, true);
  await fails(call("match_take", { p_id: id, p_token: token("a"), p_seat: seats[2].id, p_player: "Eva" }), "one_seat");
  await fails(call("match_take", { p_id: id, p_token: token("b"), p_seat: seats[1].id, p_player: "Zé" }), "taken");
  await fails(call("match_take", { p_id: id, p_token: token("b"), p_seat: seats[0].id, p_player: "Zé" }), "taken");
  await fails(call("match_mine", { p_id: id, p_token: token("b"), p_sure: null }), "not_yours");
  await fails(call("match_take", { p_id: id, p_token: token("b"), p_seat: seats[2].id, p_player: "  " }), "no_name");
  await fails(call("match_take", { p_id: id, p_token: "short", p_seat: seats[2].id, p_player: "Zé" }), "bad_data");
  assert.equal((await call("match_mine", { p_id: id, p_token: token("a"), p_sure: false })).seats[1].sure, false);
  assert.equal((await call("match_mine", { p_id: id, p_token: token("a"), p_sure: null })).seats[1].player, null);
});
test("a seat of another match cannot be touched", async () => {
  const a = await make(), b = await make(), s = (await call("match_get", { p_id: b.id })).seats;
  await fails(call("match_take", { p_id: a.id, p_token: token("c"), p_seat: s[1].id, p_player: "X" }), "taken");
  await call("match_seat", { p_id: a.id, p_key: a.key, p_op: "free", p_seat: s[0].id });
  await fails(call("match_seat", { p_id: a.id, p_key: a.key, p_op: "remove", p_seat: s[1].id }), "taken");
  assert.equal((await call("match_get", { p_id: b.id })).seats[0].player, "Ana");
});
test("twenty people click the same country: one gets it", async () => {
  const { id } = await make(), seat = (await call("match_get", { p_id: id })).seats[1].id;
  const r = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => call("match_take", { p_id: id, p_token: i.toString(16).padStart(32, "0"), p_seat: seat, p_player: "P" + i })));
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
  assert.ok(r.filter((x) => x.status === "rejected").every((x) => x.reason.message === "taken"));
});
test("one person clicking three countries at once gets one", async () => {
  const { id } = await make({ seats: [{ country: "A" }, { country: "B" }, { country: "C" }] }), s = (await call("match_get", { p_id: id })).seats;
  const r = await Promise.allSettled(s.map((x) => call("match_take", { p_id: id, p_token: token("d"), p_seat: x.id, p_player: "P" })));
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
});
test("only the key edits, removes and erases", async () => {
  const { id, key } = await make(), s = (await call("match_get", { p_id: id })).seats;
  for (const k of [null, "", "0".repeat(32), key.slice(1)]) {
    await fails(call("match_update", { p_id: id, p_key: k, p_data: { name: "x" } }), "bad_key");
    await fails(call("match_seat", { p_id: id, p_key: k, p_op: "free", p_seat: s[0].id }), "bad_key");
    await fails(call("match_delete", { p_id: id, p_key: k }), "bad_key");
  }
  assert.equal((await call("match_update", { p_id: id, p_key: key, p_data: { name: "Nova", start: null } })).start, null);
  assert.equal((await call("match_seat", { p_id: id, p_key: key, p_op: "free", p_seat: s[0].id })).seats[0].player, null);
  assert.equal((await call("match_seat", { p_id: id, p_key: key, p_op: "assign", p_seat: s[0].id, p_text: "Eu" })).seats[0].player, "Eu");
  await fails(call("match_seat", { p_id: id, p_key: key, p_op: "assign", p_seat: s[0].id, p_text: "Outro" }), "taken");
  await fails(call("match_seat", { p_id: id, p_key: key, p_op: "remove", p_seat: s[0].id }), "taken");
  assert.equal((await call("match_seat", { p_id: id, p_key: key, p_op: "remove", p_seat: s[1].id })).seats.length, 2);
  assert.equal((await call("match_seat", { p_id: id, p_key: key, p_op: "add", p_text: "Peru" })).seats.at(-1).country, "Peru");
  await fails(call("match_seat", { p_id: id, p_key: key, p_op: "drop" }), "bad_data");
  await call("match_delete", { p_id: id, p_key: key });
  await fails(call("match_get", { p_id: id }), "not_found");
});
test("a freed player loses the seat for good, and may take another", async () => {
  const { id, key } = await make(), s = (await call("match_get", { p_id: id })).seats;
  await call("match_take", { p_id: id, p_token: token("e"), p_seat: s[1].id, p_player: "Eva" });
  await call("match_seat", { p_id: id, p_key: key, p_op: "free", p_seat: s[1].id });
  await fails(call("match_mine", { p_id: id, p_token: token("e"), p_sure: true }), "not_yours");
  await call("match_take", { p_id: id, p_token: token("e"), p_seat: s[2].id, p_player: "Eva" });
});
test("strange data is cut or refused", async () => {
  for (const d of [[], 5, "x", null]) await assert.rejects(call("match_create", { p_data: d }), /bad_data/);
  await fails(make({ seats: Array(61).fill({ country: "x" }) }), "full");
  await fails(make({ rules: "x".repeat(50000) }), "bad_data");
  const { id } = await make({ name: "a".repeat(200), rules: "é".repeat(3000), start: 1e30, seats: [{ country: { a: 1 } }, null, 7, { player: "'; drop table overseer.matches; --" }] });
  const m = await call("match_get", { p_id: id });
  assert.equal(m.name.length, 80); assert.equal(m.rules.length, 2000); assert.equal(m.start, null); assert.equal(m.seats.length, 4);
  assert.equal(m.seats[3].player, "'; drop table overseer.matches; --");
});
test("expired matches are gone; creation has a ceiling", async () => {
  const { id } = await make();
  await root.query("update overseer.matches set expires_at = now() - interval '1 second' where id = $1", [id]);
  await fails(call("match_get", { p_id: id }), "not_found");
  await fails(call("match_take", { p_id: id, p_token: token("f"), p_seat: 1, p_player: "x" }), "not_found");
  await make();
  assert.equal((await root.query("select 1 from overseer.matches where id = $1", [id])).rowCount, 0);
  await root.query("insert into overseer.matches(id,key_hash,expires_at) select 'f'||g, 'x', now()+interval '1 day' from generate_series(1,100) g");
  await fails(make(), "busy");
});
