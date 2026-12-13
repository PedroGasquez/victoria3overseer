// The default build carries the code table from tables/ (normal and Ironman
// saves); a --no-table build carries none (text saves only).
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildHtml, findTokens, TOKENS_MARK } from "../build.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TABLE = join(ROOT, "tables", "vic3-1.15.3-tokens.json");
const table = JSON.parse(readFileSync(TABLE, "utf8"));
const out = () => join(mkdtempSync(join(tmpdir(), "v3build-")), "index.html");
const run = (args, env = {}) => spawnSync(process.execPath, ["build.mjs", ...args], { cwd: ROOT, env: { ...process.env, OVERSEER_TOKENS: "", ...env }, encoding: "utf8" });

describe("finding the code table", () => {
  test("tables/ is in the repository", () => assert.ok(existsSync(TABLE)));
  test("default: the newest tables/vic3-*-tokens.json", () => {
    assert.equal(findTokens({}), TABLE);
  });
  test("OVERSEER_TOKENS overrides", () => {
    assert.equal(findTokens({ OVERSEER_TOKENS: "/x/y.json" }), "/x/y.json");
  });
  test("newest by game version, numerically", () => {
    assert.equal(findTokens({}, { tables: ["vic3-1.9.0-tokens.json", "vic3-1.15.3-tokens.json", "x.json"] }), join(ROOT, "tables", "vic3-1.15.3-tokens.json"));
  });
  test("falls back to private/ when tables/ has none", () => {
    assert.equal(findTokens({}, { tables: [], private: ["vic3-1.15.3-tokens.json"] }), join(ROOT, "private", "vic3-1.15.3-tokens.json"));
    assert.equal(findTokens({}, { tables: [], private: [] }), null);
  });
});

describe("default build (npm run build)", () => {
  let html;
  before(() => {
    const f = out();
    const r = run(["--out", f]);
    assert.equal(r.status, 0, r.stderr);
    html = readFileSync(f, "utf8");
  });
  test("carries the table (marker present)", () => assert.ok(html.includes(TOKENS_MARK)));
  test("carries the map worker and the seventh view (Map)", () => {
    assert.ok(html.includes("OffscreenCanvas"), "map worker inlined");
    assert.ok(html.includes('id="v7"'));
  });
  test("says which game version the table is for", () => assert.match(html, /\\?"version\\?":\\?"1\.15\.3\\?"/));
});

describe("OVERSEER_TOKENS chooses the table file", () => {
  test("a missing file fails the build with a clear message", () => {
    const r = run(["--out", out()], { OVERSEER_TOKENS: "/nonexistent/tokens.json" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /nonexistent\/tokens\.json/);
  });
  test("is ignored by --no-table", () => {
    const f = out();
    const r = run(["--no-table", "--out", f], { OVERSEER_TOKENS: "/nonexistent/tokens.json" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!readFileSync(f, "utf8").includes(TOKENS_MARK));
  });
});

describe("--no-table build (text saves only)", () => {
  let html;
  before(async () => { html = await buildHtml({ tokens: null }); });
  test("is a whole page with the app inlined", () => {
    assert.ok(html.startsWith("<!DOCTYPE html>"));
    assert.ok(!html.includes('src="./app.js"'));
  });
  test("contains no token table", () => {
    assert.ok(!html.includes(TOKENS_MARK));
    assert.doesNotMatch(html, /\\*"tokens\\*"\s*:\s*\{/);
  });
  test("token names from the table do not appear unless the app itself uses them", () => {
    const names = Object.values(table.tokens).filter((s) => s.length >= 6);
    const src = readdirSync(join(ROOT, "src"), { recursive: true })
      .filter((f) => f.endsWith(".js") || f.endsWith(".html"))
      .map((f) => readFileSync(join(ROOT, "src", f), "utf8")).join("\n");
    const unexplained = names.filter((s) => html.includes(s) && !src.includes(s));
    assert.ok(unexplained.length < 0.02 * names.length, `${unexplained.length} of ${names.length}`);
  });
});

describe("table defaults", () => {
  test("a table without rawTotalUnder gets the default", async () => {
    const { rawTotalUnder, ...t } = table;
    const html = await buildHtml({ tokens: t });
    assert.match(html, /\\*"rawTotalUnder\\*":\[\\*"pop_by_religion_data\\*"\]/);
  });
});
