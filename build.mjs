// Bundle src/ into one self-contained dist/index.html:
// worker (jomini es build, WASM inlined) → string → Blob URL inside app.js → inline <script>.
import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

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
};

const worker = await build({ ...common, entryPoints: ["src/parse.worker.js"] });
const workerSrc = worker.outputFiles[0].text;

const app = await build({
  ...common,
  entryPoints: ["src/app.js"],
  define: { __WORKER_SRC__: JSON.stringify(workerSrc) },
});
// An inline script must not contain "</script"; "<\/script" means the same in JS strings/regexes.
const appSrc = app.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const TAG = '<script type="module" src="./app.js"></script>';
const html = readFileSync("src/index.html", "utf8");
if (!html.includes(TAG)) throw new Error("src/index.html: app script tag not found");
const out = html.replace(TAG, () => `<script>${appSrc}</script>`);

mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html", out);
console.log(`dist/index.html ${(out.length / 1024).toFixed(0)} KB (worker ${(workerSrc.length / 1024).toFixed(0)} KB)`);
