// Folder logic, free of DOM and of the real File System Access API so it can be
// tested with fake handles: a "directory" is anything with async values() over
// {kind, name, getFile()} / {kind:"directory", getDirectoryHandle()} entries.
import { mergeLocalisation, parseGoods } from "./gamefiles.js";
import { msg } from "./i18n.js";

const PERMISSION_ERRORS = new Set(["NotAllowedError", "SecurityError"]);
export const isPermissionError = (e) => PERMISSION_ERRORS.has(e?.name);

/** Permission state of a handle; "granted" when the API has no queryPermission (tests, old builds). */
async function permission(h) {
  if (typeof h.queryPermission !== "function") return "granted";
  return h.queryPermission({ mode: "read" });
}

/**
 * The *.v3 files directly in `dir` → [{name, handle, size, lastModified}].
 * A file that vanishes while listing (autosave rotation) is skipped.
 * Errors from listing the directory itself propagate.
 */
export async function listSaves(dir) {
  const out = [];
  for await (const h of dir.values()) {
    if (h.kind !== "file" || !/\.v3$/i.test(h.name)) continue;
    try {
      const f = await h.getFile();
      out.push({ name: h.name, handle: h, size: f.size, lastModified: f.lastModified });
    } catch (e) {
      if (isPermissionError(e)) throw e;
    }
  }
  return out;
}

/** Newest by lastModified (ties: the later name), or null. */
export function pickNewest(list) {
  let best = null;
  for (const s of list) {
    if (!best || s.lastModified > best.lastModified || (s.lastModified === best.lastModified && s.name > best.name)) best = s;
  }
  return best;
}

const key = (name, lastModified) => `${name}\u0000${lastModified}`;

/**
 * Follow the newest save in `dir`. Each poll():
 *  - "lost"        permission gone or the folder can no longer be listed → stop polling, offer reconnect
 *  - "empty"       no .v3 files
 *  - "current"     the newest file is not newer than the one shown
 *  - "skip-failed" the newest (name, lastModified) already failed to parse; wait for it to change
 *  - "writing"     its size/time changed during the stableMs wait (or it vanished) → try next poll
 *  - "loaded"      parsed and shown; `shown` updated
 *  - "failed"      parse failed; remembered so it is not retried until the file changes
 *  - "busy"        the previous poll is still running
 * @param opts {load(buf, name) → Promise<{ok}>, sleep(ms) → Promise, stableMs=1000}
 */
export function createFollower(dir, opts) {
  const { load } = opts;
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const stableMs = opts.stableMs ?? 1000;
  const failed = new Set();
  let busy = false;
  const f = { shown: null, failed, poll };

  async function step() {
    let newest;
    try {
      if ((await permission(dir)) !== "granted") return { status: "lost" };
      newest = pickNewest(await listSaves(dir));
    } catch {
      return { status: "lost" };
    }
    if (!newest) return { status: "empty" };
    const { name, lastModified, size } = newest;
    if (f.shown && lastModified <= f.shown.lastModified) return { status: "current", name };
    if (failed.has(key(name, lastModified))) return { status: "skip-failed", name };

    await sleep(stableMs);
    let file;
    try {
      file = await newest.handle.getFile();
    } catch (e) {
      return isPermissionError(e) ? { status: "lost" } : { status: "writing", name };
    }
    if (file.size !== size || file.lastModified !== lastModified) return { status: "writing", name };

    let buf;
    try {
      buf = await file.arrayBuffer();
    } catch (e) {
      return isPermissionError(e) ? { status: "lost" } : { status: "writing", name };
    }
    const result = await load(buf, name);
    if (result?.ok) {
      f.shown = { name, lastModified };
      return { status: "loaded", name };
    }
    failed.add(key(name, lastModified));
    return { status: "failed", name, result };
  }

  async function poll() {
    if (busy) return { status: "busy" };
    busy = true;
    try {
      return await step();
    } finally {
      busy = false;
    }
  }
  return f;
}

// ---------- game folder ----------

async function child(dir, name) {
  try {
    return await dir.getDirectoryHandle(name);
  } catch {
    return null;
  }
}

async function childPath(dir, names) {
  let d = dir;
  for (const n of names) {
    d = await child(d, n);
    if (!d) return null;
  }
  return d;
}

/** Files under `dir` (recursively when deep) whose name matches `re` → [{path, read()}]. */
async function collect(dir, re, deep, prefix = "") {
  const out = [];
  for await (const h of dir.values()) {
    const path = prefix + h.name;
    if (h.kind === "file" && re.test(h.name)) out.push({ path, read: async () => (await h.getFile()).text() });
    else if (deep && h.kind === "directory") out.push(...(await collect(h, re, deep, path + "/")));
  }
  return out;
}

/** Localisation folders the page can add over English, by interface language. */
export const LOC_FOLDER = { pt: "braz_por" };
const locRe = (folder) => new RegExp(`_l_${folder}\\.yml$`, "i");
const LOC_RE = locRe("english"), GOODS_RE = /\.txt$/i, PNG_NAME = "provinces.png";

/** The file handle named `name` directly in `dir`, or null. */
async function fileIn(dir, name) {
  for await (const h of dir.values()) if (h.kind === "file" && h.name.toLowerCase() === name) return h;
  return null;
}

/** Directory handle → the localisation, goods and map files it holds (unsorted). */
async function fromHandle(dir, extra) {
  const game = (await child(dir, "game")) ?? dir;
  const english = await childPath(game, ["localization", "english"]);
  const extraDir = extra ? await childPath(game, ["localization", extra]) : null;
  const goodsDir = await childPath(game, ["common", "goods"]);
  const mapDir = await child(game, "map_data");
  const regionsDir = mapDir && (await child(mapDir, "state_regions"));
  const png = mapDir && (await fileIn(mapDir, PNG_NAME));
  return {
    loc: english ? await collect(english, LOC_RE, true) : [],
    extra: extraDir ? await collect(extraDir, locRe(extra), true) : [],
    goods: goodsDir ? await collect(goodsDir, GOODS_RE, false) : [],
    regions: regionsDir ? await collect(regionsDir, GOODS_RE, false) : [],
    provinces: png ? () => png.getFile() : null,
  };
}

/**
 * File list from <input webkitdirectory> → the same. `path` is webkitRelativePath,
 * whose first segment is the chosen folder ("Victoria 3" or "game").
 */
function fromList(list, extra) {
  const rel = list.map((x) => ({ p: String(x.path).replace(/\\/g, "/").split("/").slice(1).join("/"), file: x.file }));
  const inGame = rel.some((x) => x.p.startsWith("game/"));
  const loc = [], goods = [], regions = [], more = [];
  const extraPath = `localization/${extra}/`;
  let provinces = null;
  for (const { p, file } of rel) {
    if (inGame && !p.startsWith("game/")) continue;
    const q = inGame ? p.slice(5) : p;
    const name = q.slice(q.lastIndexOf("/") + 1);
    const read = () => file.text();
    if (q.startsWith("localization/english/") && LOC_RE.test(name)) loc.push({ path: q.slice(21), read });
    else if (extra && q.startsWith(extraPath) && locRe(extra).test(name)) more.push({ path: q.slice(extraPath.length), read });
    else if (q.startsWith("common/goods/") && !q.slice(13).includes("/") && GOODS_RE.test(name)) goods.push({ path: q.slice(13), read });
    else if (q.startsWith("map_data/state_regions/") && !q.slice(23).includes("/") && GOODS_RE.test(name)) regions.push({ path: q.slice(23), read });
    else if (q.toLowerCase() === "map_data/" + PNG_NAME) provinces = async () => file;
  }
  return { loc, extra: more, goods, regions, provinces };
}

// The game applies localization/english/replace/ last, so it overrides every other file.
const isReplace = (p) => p.startsWith("replace/");
const byPath = (a, b) =>
  isReplace(a.path) - isReplace(b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/** Map with at most `limit` calls in flight; results keep the order of `items`. */
export async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export const NOT_GAME_FOLDER = msg(
  "That doesn't look like the Victoria 3 folder — pick …/steamapps/common/Victoria 3 (or its \"game\" folder).");

/**
 * Read names from a Victoria 3 install: `source` is a directory handle, or the
 * [{path, file}] list of an <input webkitdirectory> (path = webkitRelativePath;
 * only the files needed are read). Accepts the "Victoria 3" folder or its
 * "game" subfolder. English localisation (game/localization/english/**\/*_l_english.yml)
 * is merged in sorted path order with replace/ last (later wins) before $KEY$
 * references resolve; goods come from game/common/goods/*.txt in filename order
 * (that order is the goods index). Files are read at most `concurrency` at a time.
 * @param opts {concurrency=24, onProgress(done, total), lang: "pt" adds localization/braz_por over English}
 * Map files (optional, for the Map view): game/map_data/provinces.png is handed
 * over as a File/Blob (not read here) and game/map_data/state_regions/*.txt are
 * read as text in filename order.
 * @returns {Promise<{loc, goods, locFiles, goodsFiles, hasNames, missing: string[],
 *   map: {provinces: Blob, regions: [{path, text}]}|null, mapMissing: string[]}>}
 *   hasNames: English localisation actually loaded; missing: name parts not found;
 *   map: null unless both map parts were found; mapMissing: map parts not found.
 * @throws when neither part is present.
 */
export async function readGameFolder(source, opts = {}) {
  const concurrency = opts.concurrency ?? 24;
  const onProgress = opts.onProgress ?? (() => {});
  const found = Array.isArray(source) ? fromList(source, LOC_FOLDER[opts.lang]) : await fromHandle(source, LOC_FOLDER[opts.lang]);
  const locFiles = [...found.loc.sort(byPath), ...found.extra.sort(byPath)]; // later files win
  const goodsFiles = found.goods.sort(byPath);
  const regionFiles = found.regions.sort(byPath);
  if (!locFiles.length && !goodsFiles.length) throw new Error(NOT_GAME_FOLDER);

  const all = [...locFiles, ...goodsFiles, ...(found.provinces ? regionFiles : [])];
  let done = 0;
  onProgress(0, all.length);
  const texts = await mapPool(all, concurrency, async (x) => {
    const t = await x.read();
    onProgress(++done, all.length);
    return t;
  });
  const loc = mergeLocalisation(texts.slice(0, locFiles.length));
  const goods = texts.slice(locFiles.length, locFiles.length + goodsFiles.length).flatMap((t) => parseGoods(t));
  const missing = [];
  if (!found.loc.length) missing.push("localization/english");
  if (!goodsFiles.length) missing.push("common/goods");
  const mapMissing = [];
  if (!found.provinces) mapMissing.push("map_data/" + PNG_NAME);
  if (!regionFiles.length) mapMissing.push("map_data/state_regions");
  const map = mapMissing.length ? null : {
    provinces: await found.provinces(),
    regions: regionFiles.map((f, i) => ({ path: f.path, text: texts[locFiles.length + goodsFiles.length + i] })),
  };
  return {
    loc, goods, locFiles: locFiles.length, goodsFiles: goodsFiles.length,
    hasNames: Object.keys(loc).length > 0, missing, map, mapMissing,
  };
}

/**
 * Ask for each item in turn (never two prompts at once) → [granted?] in the same order.
 * A null item is skipped (false); an ask that throws counts as refused (e.g. Chrome wants a new click).
 */
export async function askInSequence(items, ask) {
  const out = [];
  for (const it of items) {
    if (it == null) { out.push(false); continue; }
    try { out.push(!!(await ask(it))); } catch { out.push(false); }
  }
  return out;
}
