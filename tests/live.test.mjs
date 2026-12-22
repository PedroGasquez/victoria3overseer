import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { createLive, createMemory, fromServer, newToken, LIVE_ERRORS } from "../src/live.js";
import { liveFromHash, matchFromHash, viewFromHash } from "../src/route.js";
import { inviteText, cleanMatch, startMinutes, startFields } from "../src/match.js";
import { renderLive, ago, renderLiveMessage } from "../src/views/live.js";
import { renderEditor } from "../src/views/match.js";
import { liveConfig } from "../build.mjs";

const answer = (over = {}) => ({ id: "abc", rev: 3, name: "Mesa", start: 29000000, version: "1.15", mods: "", rules: "r", expires: 1.8e12, owner: false,
  seats: [{ id: 7, country: "França", player: "Ana", sure: true, joined: 1.79e12, mine: true }, { id: 8, country: "<b>Japão", player: null, sure: false, joined: null, mine: false }], ...over });
const server = (status, body, calls = []) => createLive({ url: "https://x.supabase.co", key: "k" }, { fetch: async (u, o) => { calls.push([u, o]); return { ok: status < 300, status, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) }; } });
const code = (p, c) => assert.rejects(p, (e) => (assert.equal(e.code, c), true));

describe("live match calls", () => {
  test("creating sends only the match, with the public key", async () => {
    const calls = [], m = cleanMatch({ name: " Mesa ", date: "2026-12-27", time: "20:00", rows: [{ player: "Ana", country: "França", sure: true }, {}] });
    await server(200, { id: "a", key: "b" }, calls).create(m);
    const [u, o] = calls[0];
    assert.equal(u, "https://x.supabase.co/rest/v1/rpc/match_create");
    assert.deepEqual(o.headers, { apikey: "k", "content-type": "application/json" });
    assert.deepEqual(JSON.parse(o.body), { p_data: { name: "Mesa", start: startMinutes(m), version: "", mods: "", rules: "", seats: [{ country: "França", player: "Ana", sure: true }] } });
  });
  test("an answer becomes a match; unchanged is null", async () => {
    const m = await server(200, answer()).get("abc");
    assert.deepEqual(m.rows.map((r) => [r.seat, r.player, r.mine]), [[7, "Ana", true], [8, "", false]]);
    assert.equal(startMinutes(m), 29000000);
    assert.equal(m.owner, false);
    assert.equal(await server(200, { same: true }).get("abc", { rev: 3 }), null);
    assert.equal(fromServer(answer({ start: null })).date, "");
  });
  test("known failures keep their name, everything else is offline", async () => {
    await code(server(400, { message: "taken" }).take("a", "t", 1, "x"), "taken");
    for (const s of [server(500, { message: "taken" }), server(400, { message: "toString" }), server(540, "<html>paused"), server(200, "not json"), server(200, { odd: 1 }), server(404, { message: "no function" })]) await code(s.get("a"), "offline");
    await code(createLive({ url: "u", key: "k" }, { fetch: async () => { throw new TypeError("network"); } }).get("a"), "offline");
  });
  test("no answer in time is offline", () => code(createLive({ url: "u", key: "k" }, { timeoutMs: 20, fetch: (u, o) => new Promise((_, no) => o.signal.addEventListener("abort", () => no(new Error("aborted")))) }).get("a"), "offline"));
  test("a token is 32 hex digits and new each time", () => { assert.match(newToken(), /^[0-9a-f]{32}$/); assert.notEqual(newToken(), newToken()); });
});

describe("what the browser remembers", () => {
  const box = () => { const d = {}; return { getItem: (k) => d[k] ?? null, setItem: (k, v) => { d[k] = v; } }; };
  test("kept across visits; only matches organized or joined are listed", () => {
    const s = box(), a = createMemory(s);
    assert.equal(a.set("m1", { key: "k", name: "A" }), true);
    a.set("m2", { token: "t", nick: "n" });
    a.set("m3", { token: "t", joined: true, name: "C" });
    const b = createMemory(s);
    assert.equal(b.get("m1").key, "k");
    assert.deepEqual(b.list().map((x) => [x.id, x.owner]).sort(), [["m1", true], ["m3", false]]);
    b.forget("m1");
    assert.deepEqual(createMemory(s).get("m1"), {});
    assert.deepEqual(b.get("constructor"), {});
  });
  test("old player entries go, organizer keys never do", () => {
    const a = createMemory(box());
    a.set("own", { key: "k" });
    for (let i = 0; i < 60; i++) a.set("p" + i, { token: "t", joined: true });
    assert.equal(a.get("own").key, "k");
    assert.ok(a.list().length <= 42);
  });
  test("refused or broken storage: this visit only", () => {
    for (const s of [null, { getItem: () => "{bad", setItem: () => { throw new Error("no"); } }, { getItem: () => "[1]", setItem: () => { throw new Error("no"); } }]) {
      const a = createMemory(s);
      assert.equal(a.set("x", { key: "k" }), false);
      assert.equal(a.get("x").key, "k");
    }
  });
});

describe("pages and address", () => {
  test("#live links", () => {
    assert.deepEqual(liveFromHash("#live=abc"), { id: "abc", key: null });
    assert.deepEqual(liveFromHash("#live=abc.def"), { id: "abc", key: "def" });
    assert.equal(liveFromHash("#match=abc"), null);
    assert.equal(matchFromHash("#live=abc"), null);
    assert.equal(viewFromHash("#live=abc"), null);
  });
  test("a player's page has no organizer tools, and text is escaped", () => {
    const m = fromServer(answer({ name: "<img src=x>" }));
    const html = renderLive(m, { nick: '"><script>' });
    assert.ok(!/secret|data-op="erase"|data-addseat/.test(html));
    assert.ok(!html.includes("<script>"));
    assert.ok(renderLive({ ...m, owner: true }).includes('data-copy="secret"'));
    assert.ok(!renderLiveMessage("<i>", "<i>").includes("<i>"));
  });
  test("the editor offers live matches only when the build has them", () => {
    const m = cleanMatch({ rows: [{}] });
    assert.ok(!renderEditor(m).includes("data-golive"));
    assert.ok(renderEditor(m, []).includes("data-golive"));
    assert.ok(renderEditor(m, [{ id: "a", name: "<b>x", owner: true }]).includes("&lt;b&gt;x"));
  });
  test("invitation with the link; relative times; start fields", () => {
    assert.ok(inviteText(cleanMatch({ name: "M" }), { link: "https://e.x/#live=a" }).endsWith("Pick your country here: https://e.x/#live=a"));
    assert.equal(ago(0, 3 * 3600e3), "3 hours ago");
    assert.equal(ago(5000, 0), "now");
    assert.deepEqual(startFields(NaN), { date: "", time: "" });
  });
  test("every failure has a text", () => assert.ok(Object.values(LIVE_ERRORS).every((s) => s.length > 10)));
});

describe("live.json", () => {
  const jwt = (role) => "e30." + Buffer.from(JSON.stringify({ role })).toString("base64url") + ".x";
  const read = (url, key) => liveConfig({ LIVE_URL: url, LIVE_KEY: key });
  test("the public keys are accepted", () => {
    assert.deepEqual(read("https://abc.supabase.co/", "sb_publishable_a-B_1"), { url: "https://abc.supabase.co", key: "sb_publishable_a-B_1" });
    assert.ok(read("https://abc.supabase.co", jwt("anon")));
  });
  test("secret keys and odd addresses stop the build", () => {
    for (const k of ["sb_secret_abc", jwt("service_role"), "password", undefined]) assert.throws(() => read("https://abc.supabase.co", k), /publishable/);
    for (const u of ["http://abc.supabase.co", "https://a.b/path", "postgresql://x"]) assert.throws(() => read(u, "sb_publishable_a"), /url/);
  });
  test("empty: no live matches", () => assert.equal(liveConfig({}, "/nowhere"), null));
});
