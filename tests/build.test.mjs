// The public build must carry no code table; the private build (when the
// table is present locally) must carry it into the worker.
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildHtml, findTokens, TOKENS_MARK, wantsPrivate } from "../build.mjs";

const PRIVATE = new URL("../private/", import.meta.url);
const tableFile = existsSync(PRIVATE) ? readdirSync(PRIVATE).find((f) => /^vic3-.*-tokens\.json$/.test(f)) : undefined;

describe("public build", () => {
  let html;
  before(async () => { html = await buildHtml({ tokens: null }); });

  test("is a whole page with the app inlined", () => {
    assert.ok(html.startsWith("<!DOCTYPE html>"));
    assert.ok(!html.includes('src="./app.js"'));
  });
  test("contains no token table", () => {
    assert.ok(!html.includes(TOKENS_MARK), "token-table marker found in the public build");
    assert.doesNotMatch(html, /\\*"tokens\\*"\s*:\s*\{/);
    assert.doesNotMatch(html, /\\*"rawKeys\\*"\s*:\s*\[/);
  });
  test("token names from the private table do not leak (when the table is present)", { skip: !tableFile }, () => {
    const t = JSON.parse(readFileSync(new URL(tableFile, PRIVATE), "utf8"));
    const names = Object.values(t.tokens).filter((s) => s.length >= 6);
    const found = names.filter((s) => html.includes(s));
    // Only key names the app itself reads (extract.js etc.) may appear, never the table.
    const src = readdirSync(new URL("../src/", import.meta.url), { recursive: true })
      .filter((f) => f.endsWith(".js") || f.endsWith(".html"))
      .map((f) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8")).join("\n");
    const unexplained = found.filter((s) => !src.includes(s));
    assert.ok(unexplained.length < 0.02 * names.length,
      `${unexplained.length} of ${names.length} table names appear in the public build but not in src/`);
  });
});

describe("choosing the build", () => {
  test("only --private selects the private build; OVERSEER_TOKENS only names the table file", () => {
    assert.equal(wantsPrivate(["--private"]), true);
    assert.equal(wantsPrivate([]), false);
  });
  test("npm run build with OVERSEER_TOKENS set in the shell stays public", () => {
    const root = fileURLToPath(new URL("..", import.meta.url));
    const r = spawnSync(process.execPath, ["build.mjs"], { cwd: root, env: { ...process.env, OVERSEER_TOKENS: "/nonexistent/tokens.json" }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^dist\/index\.html/m);
    assert.ok(!readFileSync(new URL("../dist/index.html", import.meta.url), "utf8").includes(TOKENS_MARK));
  });
});

describe("private build", { skip: !tableFile }, () => {
  test("findTokens auto-detects private/vic3-*-tokens.json", () => {
    const f = findTokens({});
    assert.ok(f && f.endsWith(tableFile), String(f));
  });
  test("OVERSEER_TOKENS overrides auto-detection", () => {
    assert.equal(findTokens({ OVERSEER_TOKENS: "/x/y.json" }), "/x/y.json");
  });
  test("a table without rawTotalUnder gets the default", async () => {
    const t = JSON.parse(readFileSync(new URL(tableFile, PRIVATE), "utf8"));
    delete t.rawTotalUnder;
    const html = await buildHtml({ tokens: t });
    assert.match(html, /\\*"rawTotalUnder\\*":\[\\*"pop_by_religion_data\\*"\]/);
  });
  test("carries the table (marker present)", async () => {
    const t = JSON.parse(readFileSync(new URL(tableFile, PRIVATE), "utf8"));
    const html = await buildHtml({ tokens: t });
    assert.ok(html.includes(TOKENS_MARK));
  });
});
