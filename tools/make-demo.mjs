// Make the built-in example campaign from one of your own saves:
//
//   node tools/make-demo.mjs <save.v3> [--game "<…/Victoria 3/game>"]
//
// Writes demo/demo.json.gz, which `npm run build` puts in the page (the "See an example"
// button appears only then). The file is published with the site, so use a save you are
// happy to share. Player names are removed. --game adds the names of the goods (as plain
// words from their keys, in the game's order; no game text or prices are copied).
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Jomini } from "jomini";
import { parseSave } from "../src/parse.js";
import { parseGoodsOrder } from "../src/gamefiles.js";
import { findTables } from "../build.mjs";

export const MAX_BYTES = 150 * 1024; // in the page (base64)

const round = (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e4) / 1e4 : v);

/** Model → the example's JSON text: one country, no player names, nothing only the map needs. */
export function demoJson(model, goodsKeys = []) {
  const m = { ...model, allStates: [], players: [{ user: null, country: model.playerId, tag: model.tags?.[model.playerId] ?? null }], metaCountry: model.playerId, warnings: [] };
  delete m.tableMismatch;
  m.meta = { ...model.meta, playthrough: null };
  if (model.metaCountry !== undefined && model.metaCountry !== model.playerId) Object.assign(m.meta, { name: null, rank: null, flagColors: [] });
  return JSON.stringify({ model: m, goods: goodsKeys.map((key) => ({ key, cost: null })) }, round);
}
export const pack = (json) => gzipSync(Buffer.from(json), { level: 9 });
export const sizeInPage = (gz) => Math.ceil(gz.length / 3) * 4;

async function main(argv) {
  const at = argv.indexOf("--game");
  const game = at >= 0 ? argv[at + 1] : null;
  const save = argv.find((a, i) => !a.startsWith("--") && (at < 0 || i !== at + 1));
  if (!save || (at >= 0 && !game)) {
    console.error('Usage: node tools/make-demo.mjs <save.v3> [--game "<…/Victoria 3/game>"]');
    process.exit(2);
  }
  const tokens = findTables().map((f) => JSON.parse(readFileSync(f, "utf8")));
  const r = parseSave(readFileSync(save), await Jomini.initialize(), { tokens });
  if (!r.ok) throw new Error(`Could not read the save: ${r.message ?? r.reason}`);
  let keys = [];
  if (game) {
    const dir = join(game, "common", "goods");
    keys = readdirSync(dir).filter((f) => f.endsWith(".txt")).sort().flatMap((f) => parseGoodsOrder(readFileSync(join(dir, f), "utf8")));
  }
  const gz = pack(demoJson(r.model, keys));
  const size = sizeInPage(gz);
  if (size > MAX_BYTES) throw new Error(`The example would add ${Math.round(size / 1024)} KB to the page (limit ${MAX_BYTES / 1024} KB). Use a save of a smaller country.`);
  const out = fileURLToPath(new URL("../demo/", import.meta.url));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "demo.json.gz"), gz);
  console.log(`demo/demo.json.gz: ${r.model.meta.name}, ${r.model.meta.date}, ${Math.round(size / 1024)} KB in the page${keys.length ? "" : " (goods show by number: pass --game to name them)"}`);
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}
