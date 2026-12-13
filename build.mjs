// Bundle src/ into one self-contained page:
// worker (jomini es build, WASM inlined) → string → Blob URL inside app.js → inline <script>.
//
//   node build.mjs            public build → dist/index.html (debug/text saves only, no code table)
//   node build.mjs --private  private build → dist-private/index.html, also reads binary saves.
//                             Code table: $OVERSEER_TOKENS, else private/vic3-*-tokens.json.
//                             Only --private selects this build; OVERSEER_TOKENS just names the file.
//                             The table is not distributed; never publish this page.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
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

/** Code table path: $OVERSEER_TOKENS, else the newest private/vic3-*-tokens.json, else null. */
export function findTokens(env = process.env) {
  if (env.OVERSEER_TOKENS) return env.OVERSEER_TOKENS;
  const dir = join(ROOT, "private");
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => /^vic3-.*-tokens\.json$/.test(f))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  return files.length ? join(dir, files.at(-1)) : null;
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

  const app = await build({
    ...common,
    entryPoints: ["src/app.js"],
    define: {
      __WORKER_SRC__: JSON.stringify(workerSrc),
      __TABLE_VERSION__: table ? JSON.stringify(String(table.version ?? "")) : "null",
    },
  });
  // An inline script must not contain "</script"; "<\/script" means the same in JS strings/regexes.
  const appSrc = app.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

  const TAG = '<script type="module" src="./app.js"></script>';
  const html = readFileSync(join(ROOT, "src/index.html"), "utf8");
  if (!html.includes(TAG)) throw new Error("src/index.html: app script tag not found");
  const out = html.replace(TAG, () => `<script>${appSrc}</script>`);
  if (!table && out.includes(TOKENS_MARK)) throw new Error("public build contains a code table");
  return out;
}

/** Only --private (npm run build:private) selects the private build. */
export const wantsPrivate = (argv) => argv.includes("--private");

async function main(argv) {
  const priv = wantsPrivate(argv);
  let tokens = null;
  if (priv) {
    const file = findTokens();
    if (!file || !existsSync(file)) {
      console.error("No code table: set OVERSEER_TOKENS=path or put private/vic3-<version>-tokens.json in place.");
      process.exit(1);
    }
    tokens = JSON.parse(readFileSync(file, "utf8"));
    console.log(`code table ${file} (game version ${tokens.version ?? "?"}, ${Object.keys(tokens.tokens ?? {}).length} tokens)`);
  }
  const html = await buildHtml({ tokens });
  const dir = join(ROOT, priv ? "dist-private" : "dist");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), html);
  console.log(`${priv ? "dist-private" : "dist"}/index.html ${(html.length / 1024).toFixed(0)} KB${priv ? " (PRIVATE: contains the code table, do not publish)" : ""}`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main(process.argv.slice(2));
