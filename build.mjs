// Bundle src/ into one self-contained page:
// worker (jomini es build, WASM inlined) → string → Blob URL inside app.js → inline <script>;
// the map worker (provinces.png → region raster) is inlined the same way.
//
//   node build.mjs             dist/index.html with the code table, so it reads normal,
//                              Ironman and debug saves. Table: $OVERSEER_TOKENS, else the
//                              newest tables/vic3-*-tokens.json, else private/vic3-*-tokens.json.
//   node build.mjs --no-table  dist/index.html without a table: text (debug) saves only.
//   --out <file>               write somewhere else than dist/index.html.
//                             The table is not distributed; never publish this page.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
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

/**
 * Code table path: $OVERSEER_TOKENS, else the newest tables/vic3-*-tokens.json,
 * else the newest private/vic3-*-tokens.json, else null.
 * listing: {tables, private} file names (tests); read from disk when absent.
 */
export function findTokens(env = process.env, listing = null) {
  if (env.OVERSEER_TOKENS) return env.OVERSEER_TOKENS;
  for (const dir of ["tables", "private"]) {
    const files = (listing?.[dir] ?? list(dir)).filter((f) => /^vic3-.*-tokens\.json$/.test(f))
      .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    if (files.length) return join(ROOT, dir, files.at(-1));
  }
  return null;
}

/**
 * @param {{tokens?: object|null}} opts tokens: the code table ({version, tokens, rawKeys, rawTotalUnder}) or null
 * @returns {Promise<string>} the page
 */
export async function buildHtml({ tokens = null } = {}) {
  const table = tokens && {
    mark: TOKENS_MARK,
    version: tokens.version ?? null,
    tokens: tokens.tokens,
    rawKeys: tokens.rawKeys ?? [],
    rawTotalUnder: tokens.rawTotalUnder ?? DEFAULT_RAW_TOTAL_UNDER,
  };
  if (table && (!table.tokens || typeof table.tokens !== "object")) throw new Error("code table has no tokens");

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
      __TABLE_VERSION__: table ? JSON.stringify(String(table.version ?? "")) : "null",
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
    const file = findTokens();
    if (!file || !existsSync(file)) {
      console.error(file
        ? `Code table not found: ${file}`
        : "No code table: put tables/vic3-<version>-tokens.json in place, set OVERSEER_TOKENS=path, or build with --no-table.");
      process.exit(1);
    }
    tokens = JSON.parse(readFileSync(file, "utf8"));
    console.log(`code table ${file} (game version ${tokens.version ?? "?"}, ${Object.keys(tokens.tokens ?? {}).length} tokens)`);
  }
  const html = await buildHtml({ tokens });
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, html);
  console.log(`${outFile} ${(html.length / 1024).toFixed(0)} KB${noTable ? " (no code table: text saves only)" : ""}`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main(process.argv.slice(2));
