// Bundle src/ into one self-contained page:
// worker (jomini es build, WASM inlined) → string → Blob URL inside app.js → inline <script>;
// the map worker (provinces.png → region raster) is inlined the same way.
//
//   node build.mjs             dist/index.html with the code tables, so it reads normal,
//                              Ironman and debug saves. Tables: $OVERSEER_TOKENS, else the
//                              newest MAX_TABLES of tables/vic3-*-tokens.json, else of private/.
//   node build.mjs --no-table  dist/index.html without a table: text (debug) saves only.
//   --out <file>               write somewhere else than dist/index.html.
import { build } from "esbuild";
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEFAULT_RAW_TOTAL_UNDER } from "./src/binary.js";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
/** Present in a build only when a code table was injected. */
export const TOKENS_MARK = "overseer-code-table";

const common = {
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  target: "es2022",
  // "import" picks jomini's es build (WASM inlined); never the node build.
  conditions: ["browser", "import"],
  minify: true,
  legalComments: "none",
  logLevel: "warning",
  absWorkingDir: ROOT,
};

const list = (dir) => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir)) : []);

/** How many game versions one page reads (each table adds about 45 KB). */
export const MAX_TABLES = 3;

/**
 * Code table paths, newest game version first: [$OVERSEER_TOKENS], else up to MAX_TABLES
 * tables/vic3-*-tokens.json, else as many from private/, else [].
 * listing: {tables, private} file names (tests); read from disk when absent.
 */
export function findTables(env = process.env, listing = null) {
  if (env.OVERSEER_TOKENS) return [env.OVERSEER_TOKENS];
  for (const dir of ["tables", "private"]) {
    const files = (listing?.[dir] ?? list(dir)).filter((f) => /^vic3-.*-tokens\.json$/.test(f))
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
    if (files.length) return files.slice(0, MAX_TABLES).map((f) => join(ROOT, dir, f));
  }
  return [];
}
/** The newest code table's path, or null. */
export const findTokens = (env, listing) => findTables(env, listing)[0] ?? null;

/**
 * Address and public key of the live-match database, from live.json (or $LIVE_URL and $LIVE_KEY);
 * null when empty: the page then has no live matches. A key that must stay secret stops the build.
 */
export function liveConfig(env = process.env, file = join(ROOT, "live.json")) {
  const c = env.LIVE_URL ? { url: env.LIVE_URL, key: env.LIVE_KEY } : existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  if (!c.url && !c.key) return null;
  if (!/^https:\/\/[\w.-]+\/?$|^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(c.url ?? "")) throw new Error("live.json: url must look like https://<project>.supabase.co");
  let role = "anon";
  if (!/^sb_publishable_[\w-]+$/.test(c.key ?? "")) {
    try { role = JSON.parse(Buffer.from(c.key.split(".")[1], "base64url").toString()).role; } catch { role = null; }
  }
  if (role !== "anon") throw new Error("live.json: key must be the publishable (or anon) key. Never put the secret or service_role key here: the page is public.");
  return { url: c.url.replace(/\/$/, ""), key: c.key };
}

const OG_IMAGE = join(ROOT, "docs", "img", "og.png");
const DEMO = join(ROOT, "demo", "demo.json.gz");

/**
 * @param {{tokens?: object|object[]|null, demo?: Buffer|null}} opts
 *   tokens: code table(s) ({version, tokens, rawKeys, rawTotalUnder}) or null
 *   demo: gzipped example campaign (tools/make-demo.mjs); default demo/demo.json.gz when it exists
 *   live: {url, key} of the live-match database, or null (see liveConfig)
 * @returns {Promise<string>} the page
 */
export async function buildHtml({ tokens = null, demo = existsSync(DEMO) ? readFileSync(DEMO) : null, live = liveConfig() } = {}) {
  const given = tokens === null ? [] : [tokens].flat();
  const tables = given.map((x) => {
    if (!x.tokens || typeof x.tokens !== "object") throw new Error("code table has no tokens");
    return {
      mark: TOKENS_MARK,
      version: x.version ?? null,
      tokens: x.tokens,
      rawKeys: x.rawKeys ?? [],
      rawTotalUnder: x.rawTotalUnder ?? DEFAULT_RAW_TOTAL_UNDER,
    };
  });
  const table = tables.length ? tables : null;

  const worker = await build({
    ...common,
    entryPoints: ["src/parse.worker.js"],
    define: { __TOKENS_JSON__: table ? JSON.stringify(JSON.stringify(table)) : "null" },
  });
  const workerSrc = worker.outputFiles[0].text;
  const mapWorker = await build({ ...common, entryPoints: ["src/map.worker.js"] });

  const app = await build({
    ...common,
    entryPoints: ["src/app.js"],
    define: {
      __WORKER_SRC__: JSON.stringify(workerSrc),
      __MAP_WORKER_SRC__: JSON.stringify(mapWorker.outputFiles[0].text),
      __TABLE_VERSION__: table ? JSON.stringify(table.map((x) => x.version).filter(Boolean).join(", ")) : "null",
      __LIVE__: JSON.stringify(live),
      __DEMO__: demo ? JSON.stringify(Buffer.from(demo).toString("base64")) : "null",
    },
  });
  // An inline script must not contain "</script"; "<\/script" means the same in JS strings/regexes.
  const appSrc = app.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

  const TAG = '<script type="module" src="./app.js"></script>';
  const html = readFileSync(join(ROOT, "src/index.html"), "utf8");
  if (!html.includes(TAG)) throw new Error("src/index.html: app script tag not found");
  const out = html.replace(TAG, () => `<script>${appSrc}</script>`);
  if (!table && out.includes(TOKENS_MARK)) throw new Error("--no-table build contains a code table");
  return out;
}

async function main(argv) {
  const noTable = argv.includes("--no-table");
  const o = argv.indexOf("--out");
  const outFile = o >= 0 && argv[o + 1] ? resolve(argv[o + 1]) : join(ROOT, "dist", "index.html");
  let tokens = null;
  if (!noTable) {
    const files = findTables();
    const gone = files.find((f) => !existsSync(f));
    if (!files.length || gone) {
      console.error(gone
        ? `Code table not found: ${gone}`
        : "No code table: put tables/vic3-<version>-tokens.json in place, set OVERSEER_TOKENS=path, or build with --no-table.");
      process.exit(1);
    }
    tokens = files.map((f) => JSON.parse(readFileSync(f, "utf8")));
    files.forEach((f, i) => console.log(`code table ${f} (game version ${tokens[i].version ?? "?"}, ${Object.keys(tokens[i].tokens ?? {}).length} tokens)`));
  }
  const html = await buildHtml({ tokens });
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, html);
  if (existsSync(OG_IMAGE)) copyFileSync(OG_IMAGE, join(dirname(outFile), "og.png")); // link previews only; the page never loads it
  console.log(`${outFile} ${(html.length / 1024).toFixed(0)} KB${noTable ? " (no code table: text saves only)" : ""}`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main(process.argv.slice(2));
