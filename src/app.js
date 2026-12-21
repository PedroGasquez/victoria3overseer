// App shell: open/drop a save, or follow the newest save in a folder → parse in
// the worker → render the seven views. Optional game folder supplies names and,
// from its map_data, the Map view (decoded once in a second worker).
// Browser glue only; the folder/poll logic lives in follow.js (unit-tested).
import { Names } from "./gamefiles.js";
import { createFollower, readGameFolder, askInSequence } from "./follow.js";
import { folderSupport } from "./env.js";
import { createAbortPolicy } from "./help.js";
import { hashForView, pickView, viewFromHash, viewFromKey, VIEW_KEYS } from "./route.js";
import { masthead } from "./views/common.js";
import { createParseClient, latestWins } from "./parseclient.js";
import { readPref, writePref, chooseModel, playerOptions, warningText } from "./players.js";
import * as overview from "./views/overview.js";
import * as economy from "./views/economy.js";
import * as states from "./views/states.js";
import * as politics from "./views/politics.js";
import * as diplomacy from "./views/diplomacy.js";
import * as brief from "./views/brief.js";
import * as mapView from "./views/map.js";

/* global __WORKER_SRC__, __MAP_WORKER_SRC__, __TABLE_VERSION__ */
// Game version of the binary-save code table built in (null in a --no-table build).
const TABLE_VERSION = typeof __TABLE_VERSION__ === "string" ? __TABLE_VERSION__ : null;
// The page as loaded, captured before init() changes the DOM; "Download this page" saves it
// (the page is self-contained, so this copy works when opened directly).
const PAGE_HTML = "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
export const DOWNLOAD_NAME = "victoria3-overseer.html";

export const VIEWS = [
  ["Overview", overview], ["Economy", economy], ["States", states],
  ["Politics", politics], ["Diplomacy", diplomacy], ["Copy brief", brief], ["Map", mapView],
];
export const MAP_VIEW = VIEWS.findIndex(([, m]) => m === mapView) + 1;

export const BINARY_MSG =
  "This is a binary save, which the Overseer cannot read. Add -debug_mode to Victoria 3's Steam launch options, " +
  "then save again: debug saves are written as text.";

export const state = {
  model: null, names: new Names(), label: "", view: 1,
  result: null, // last good parse result: {model, models: {id: Model}, defaultId}
  countryTag: null, // country chosen in the "Country:" select this session
  source: "file", // "file" (opened/dropped) | "folder" (followed)
  following: null, // name of the followed save folder, or null
  gameFolder: null, // name of the game folder the names came from, or null
  // UI choices that survive re-renders (each followed save re-renders everything):
  // map: the Map view's data, kept across re-renders so the raster is decoded once per game folder:
  //   {status: "none"|"missing"|"loading"|"error"|"ready", missing?, message?, raster?, names?, boxes?, anchors?, ms?}
  // mapMetric / mapView: the chosen metric and the map's position.
  ui: { stateId: null, brief: null, map: { status: "none" }, mapMetric: null, mapView: null }, // brief: {sections, fmt} once the user changes it
};

export const FOLLOW_MS = 5000;
export const NO_FS_NOTE = "Firefox/Safari: drag a save in instead";
export const FRAMED_NOTE = "Folder following needs the page opened directly: download this page and open it in Chrome or Edge.";
export const GAME_INPUT = "Choose folder (upload-free)";
export const GAME_HINT = `If Chrome said it can't open this folder (Steam in Program Files), use '${GAME_INPUT}' instead.`;
export const STEAM_PATH = "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Victoria 3\\game";
const VIEW_PREF = "vic3-overseer.view";

const $ = (s) => document.querySelector(s);

// ---------- worker ----------
const client = createParseClient(
  () => new Worker(URL.createObjectURL(new Blob([__WORKER_SRC__], { type: "text/javascript" }))),
  { timeoutMs: 60000 },
);
const loads = latestWins();

// localStorage may be missing or throw (sandboxed frames, blocked storage).
const store = (() => {
  try { return window.localStorage ?? null; } catch { return null; }
})();
/** Country to prefer in multiplayer saves: this session's choice, else the remembered one. */
const preferredTag = () => state.countryTag ?? readPref(store);

/** Parse bytes (ArrayBuffer, transferred) in the worker → parseSave result (never rejects). */
export const parseInWorker = (buf) => client.parse(buf, { preferTag: preferredTag() ?? undefined });

/**
 * Parse and show; on failure keep whatever model is on screen. Latest wins:
 * if another load starts meanwhile, this one's result is dropped (returned only).
 */
export async function loadBytes(buf, label, source = "file") {
  const token = loads.next();
  setBusy(`Reading ${label}…`);
  const r = await parseInWorker(buf);
  if (!loads.isLatest(token)) return r;
  setBusy("");
  if (r.ok) {
    state.label = label;
    state.source = source;
    state.result = r;
    showModel(chooseModel(r, preferredTag()));
  } else if (r.reason === "binary") {
    showError(BINARY_MSG, { lastGood: true });
  } else {
    showError(`Could not read ${label}: ${r.message ?? "unknown error"}`, { lastGood: true });
  }
  return r;
}

// ---------- rendering ----------
export function showModel(model) {
  if (!state.model) state.view = pickView({ hash: location.hash, remembered: readView() }); // first save of this visit
  state.model = model;
  renderAll();
  $("#err").hidden = true;
  $("#start").hidden = true;
  $("#app").hidden = false;
  go(state.view);
}

/** Re-render the current model (e.g. with new Names) without re-parsing. */
export function renderAll() {
  const model = state.model;
  if (!model) return;
  const m = masthead(model, state.names);
  $("#cname").textContent = m.title;
  $("#dateline").textContent = m.dateline;
  $("#ver").textContent = m.version ? ` · v${m.version}` : "";
  $("#flag").style.setProperty("--f1", m.flag[0]);
  $("#flag").style.setProperty("--f2", m.flag[1]);
  $("#flag").style.setProperty("--f3", m.flag[2]);
  document.title = `${m.title} · Victoria 3 Overseer`;
  renderCountryPick();
  const warn = warningText(model);
  $("#hwarn").textContent = warn;
  $("#hwarn").hidden = !warn;
  renderLive();
  VIEWS.forEach((_, i) => renderView(i + 1));
}

const disposers = {}; // view index → cleanup returned by its bind (the Map view's)

/** Render one view (1-based) of the current model. */
function renderView(i) {
  if (!state.model) return;
  const [, mod] = VIEWS[i - 1];
  const el = $("#v" + i);
  disposers[i]?.(); // stop the old view's animations, timers and observers
  el.innerHTML = mod.render(state.model, state.names, state.ui);
  const d = mod.bind?.(el, state.model, state.names, state.ui);
  disposers[i] = typeof d === "function" ? d : null;
  if (i === MAP_VIEW) wireActs(el);
}

// ---------- map raster (second worker: provinces.png is decoded off the main thread) ----------
const mapLoads = latestWins();
// 1 = full-resolution raster (8192×3616 Int16, ~60 MB); each frame samples it at screen resolution.
const MAP_SCALE = 1;
let mapWorker = null;

/** Decode map files ({provinces: Blob, regions: [{path, text}]}) into the region raster, then show the map. */
function drawMap(files) {
  const token = mapLoads.next();
  mapWorker?.terminate();
  state.ui.map = { status: "loading" };
  renderView(MAP_VIEW);
  const w = new Worker(URL.createObjectURL(new Blob([__MAP_WORKER_SRC__], { type: "text/javascript" })));
  mapWorker = w;
  const done = (map) => {
    w.terminate();
    if (mapWorker === w) mapWorker = null;
    if (!mapLoads.isLatest(token)) return;
    state.ui.map = map;
    renderView(MAP_VIEW);
  };
  w.onmessage = (e) => {
    const r = e.data;
    if (!r?.ok) return done({ status: "error", message: r?.message ?? "unknown error" });
    $("#v" + MAP_VIEW).dataset.mapMs = String(Math.round(r.ms.total));
    done({ status: "ready", raster: { ids: r.ids, w: r.w, h: r.h }, names: r.names, boxes: r.boxes, anchors: r.anchors, ms: r.ms });
  };
  w.onerror = (e) => {
    e?.preventDefault?.();
    done({ status: "error", message: `${e?.message || "the map worker stopped"} (out of memory?)` });
  };
  w.postMessage({ png: files.provinces, regions: files.regions, scale: MAP_SCALE });
}

/** An alert's link in the Overview → its page, with the state to blame selected. */
function openFromAlert({ view, stateId }) {
  if (stateId !== null) pickState(stateId);
  else go(viewFromKey(view) ?? 1);
  scrollTo(0, 0);
}

/** A click on a state in the map → the States view with that state selected. */
function pickState(id) {
  state.ui.stateId = id;
  renderView(3);
  go(3);
}

/** "Country:" select for multiplayer saves (hidden with one player country). */
function renderCountryPick() {
  const opts = playerOptions(state.model, state.names);
  const sel = $("#country");
  sel.textContent = "";
  for (const o of opts) {
    const el = document.createElement("option");
    el.value = String(o.id);
    el.textContent = o.label;
    el.selected = o.selected;
    sel.append(el);
  }
  $("#cpick").hidden = opts.length < 2;
}

/** Switch to another player country of the loaded save (no re-parse) and remember it. */
export function selectCountry(id) {
  const model = state.result?.models?.[id];
  if (!model) return;
  const tag = model.tags?.[id] ?? null;
  state.countryTag = tag;
  if (tag) writePref(store, tag);
  state.model = model;
  renderAll();
  go(state.view);
}

export function renderLive() {
  const live = $("#live");
  live.textContent = "";
  const dot = document.createElement("span");
  dot.className = "dot";
  const following = state.following && state.source === "folder";
  live.append(dot, following ? "FOLLOWING THE NEWEST SAVE" : "LOADED SAVE", document.createElement("br"),
    state.label + (state.gameFolder ? " · names from game files" : ""));
}

/**
 * Show a problem: in the banner when a save is on screen, else on the start screen.
 * lastGood: a save failed to parse → say the previous save stays.
 */
export function showError(msg, { lastGood = false, kind = lastGood ? "save" : "other" } = {}) {
  $("#err").dataset.kind = kind; // "game" notices are cleared by the next game-folder load
  if (state.model) {
    $("#err").textContent = msg + (lastGood ? " The last good save stays on screen." : "");
    $("#err").hidden = false;
  } else {
    setBusy(msg);
  }
}

/** Progress line: #busy on the start screen and #hnote in the header, so it shows in both states. */
function setBusy(msg) {
  $("#busy").textContent = msg;
  $("#hnote").textContent = msg;
}

/** The remembered view key, or null (storage may be missing or throw). */
function readView() {
  try { return store?.getItem(VIEW_PREF) ?? null; } catch { return null; }
}

/** Mirror the shown view into the address (no scroll jump, no history entry) and remember it. */
function publishView(i) {
  const h = hashForView(i);
  try { store?.setItem(VIEW_PREF, VIEW_KEYS[i - 1]); } catch { /* ignore */ }
  try {
    if (h && location.hash !== h) history.replaceState(history.state, "", h);
  } catch { /* sandboxed frames may refuse */ }
}

export function go(i) {
  state.view = i;
  if (state.model) publishView(i);
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("on", v.id === "v" + i));
  document.querySelectorAll("nav a").forEach((a) => a.classList.toggle("on", Number(a.dataset.i) === i));
}

// ---------- IndexedDB (directory handles); every call may fail → ignored ----------
const DB = "vic3-overseer", STORE = "handles";
function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idb(mode, fn) {
  let db;
  try {
    db = await idbOpen();
    return await new Promise((res, rej) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => res(req.result);
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
  } catch {
    return undefined;
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
}
const idbGet = (k) => idb("readonly", (s) => s.get(k));
const idbPut = (k, v) => idb("readwrite", (s) => s.put(v, k));

// ---------- folders (Chromium File System Access API) ----------
const handles = { saves: null, game: null }; // in memory; also stored in IndexedDB
let follower = null, followTimer = null;

const btns = (act) => document.querySelectorAll(`[data-act="${act}"]`);
const shownActs = {}; // which folder buttons are offered, for buttons rendered later (Map view card)
const showBtns = (act, on) => { shownActs[act] = on; btns(act).forEach((b) => { b.hidden = !on; }); };

/** Folder buttons inside a rendered view: same visibility and actions as the static ones. */
function wireActs(root) {
  const actions = { follow: onFollowClick, game: onGameClick, reconnect: onReconnectClick, download: onDownloadClick, gamehelp: openGameHelp };
  root.querySelectorAll("[data-act]").forEach((b) => {
    const act = b.dataset.act;
    b.hidden = !shownActs[act];
    if (actions[act]) b.addEventListener("click", actions[act]);
  });
}

/**
 * Which folder tools to offer. picker: showDirectoryPicker works here (Chromium, top level).
 * framed: inside a frame (e.g. a Claude artifact), where Chrome refuses the picker.
 * Without the picker, the game folder is read through <input webkitdirectory> instead.
 */
function setFolderMode({ picker, framed }) {
  showBtns("follow", picker);
  showBtns("game", picker);
  showBtns("gameinput", !picker);
  showBtns("download", framed);
  document.querySelectorAll(".framed").forEach((n) => { n.hidden = !framed; });
  document.querySelectorAll(".nofs").forEach((n) => { n.hidden = picker || framed; n.textContent = NO_FS_NOTE + "."; });
  document.querySelectorAll(".gnote").forEach((n) => { n.hidden = picker; });
  document.querySelectorAll(".fsonly, [data-picker-only]").forEach((n) => { n.hidden = !picker; });
}

/**
 * → {dir} | {aborted} (cancel, or Chrome refused a blocked folder such as Program Files;
 * the two cannot be told apart) | {blocked} (SecurityError: pickers not allowed here) | {}.
 */
async function pick(id, startIn) {
  try {
    return { dir: await window.showDirectoryPicker({ id, mode: "read", startIn }) };
  } catch (e) {
    if (e?.name === "AbortError") return { aborted: true };
    if (e?.name === "SecurityError") {
      setFolderMode({ picker: false, framed: true });
      showBtns("reconnect", false);
      return { blocked: true };
    }
    showError(`Could not open that folder: ${e?.message ?? e}`);
    return {};
  }
}

/** After the game-folder picker gave up: offer the input fallback and its hint; the card only when asked. */
function showGameHint(openCard) {
  showBtns("gameinput", true);
  document.querySelectorAll(".gnote").forEach((n) => { n.hidden = false; });
  document.querySelectorAll(".ghint").forEach((n) => { n.textContent = GAME_HINT; n.hidden = false; });
  if (openCard) openGameHelp();
}

// ---------- game-folder help card ----------
let helpOpener = null;
const helpOpen = () => !$("#gamehelp").hidden;

const HAS_INERT = typeof HTMLElement !== "undefined" && "inert" in HTMLElement.prototype;
/** While the card is open the page behind it cannot take focus (inert; the Tab trap covers old browsers). */
function setBackgroundInert(on) {
  if (!HAS_INERT) return;
  for (const id of ["#app", "#start"]) $(id).inert = on;
}

export function openGameHelp() {
  if (helpOpen()) return;
  helpOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  $("#gh-copied").textContent = "";
  $("#gamehelp").hidden = false;
  setBackgroundInert(true);
  $("#gh-input").focus();
}

export function closeGameHelp() {
  if (!helpOpen()) return;
  $("#gamehelp").hidden = true;
  setBackgroundInert(false);
  try { helpOpener?.focus(); } catch { /* ignore */ }
  helpOpener = null;
}

async function copyGamePath() {
  const out = $("#gh-copied");
  try {
    await navigator.clipboard.writeText(STEAM_PATH);
    out.textContent = "Copied";
  } catch {
    out.textContent = "Could not copy: select the path above";
  }
}

function initGameHelp() {
  $("#gh-close").addEventListener("click", closeGameHelp);
  $("#gh-copy").addEventListener("click", copyGamePath);
  $("#gh-input").addEventListener("click", () => { closeGameHelp(); $("#gamedir").click(); });
  $("#gamehelp").addEventListener("click", (e) => { if (e.target.id === "gamehelp") closeGameHelp(); });
  addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || !helpOpen()) return;
    const f = [...$("#gamehelp").querySelectorAll("button")].filter((b) => b.offsetParent !== null);
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    const inside = $("#gamehelp").contains(a);
    if (!inside || (e.shiftKey && (a === first || a === $("#gamehelp .card"))) || (!e.shiftKey && a === last)) {
      e.preventDefault();
      (e.shiftKey && inside ? last : first).focus();
    }
  });
}

export function stopFollowing() {
  clearTimeout(followTimer);
  followTimer = null;
  follower = null;
  state.following = null;
  if (state.model) renderLive();
}

export function startFollowing(dir) {
  stopFollowing();
  handles.saves = dir;
  state.following = dir.name;
  follower = createFollower(dir, { load: (buf, name) => loadBytes(buf, name, "folder") });
  if (!state.model) setBusy(`Following ${dir.name}…`);
  if (state.model) renderLive();
  tick(follower);
}

async function tick(f) {
  let r;
  try {
    r = await f.poll();
  } catch (e) {
    r = { status: "error", message: e?.message ?? e };
  }
  if (f !== follower) return; // stopped or replaced meanwhile
  if (r.status === "lost") {
    stopFollowing();
    showBtns("reconnect", true);
    showError("Lost access to the save folder. Click Reconnect folders to keep following it.");
    return;
  }
  if (r.status === "empty" && !state.model) setBusy(`No .v3 saves in ${state.following} yet; waiting for the game to save…`);
  followTimer = setTimeout(() => tick(f), FOLLOW_MS);
}

/** Read names from a directory handle or an <input webkitdirectory> list [{path, file}]. */
export async function useGameFolder(dir, name = dir.name) {
  if ($("#err").dataset.kind === "game") $("#err").hidden = true;
  setBusy("Reading game files…");
  let shown = 0;
  const onProgress = (done, total) => {
    if (done === total || done - shown >= 20) { shown = done; setBusy(`Reading game files… ${done}/${total}`); }
  };
  let g;
  try {
    g = await readGameFolder(dir, { onProgress });
  } catch (e) {
    setBusy("");
    showError(`Could not read game files: ${e?.message ?? e}`, { kind: "game" });
    return false;
  }
  if (!Array.isArray(dir)) handles.game = dir; // a file list is a one-shot read: nothing to reconnect
  document.querySelectorAll(".ghint").forEach((n) => { n.hidden = true; });
  state.names = new Names(g.loc, g.goods);
  state.gameFolder = g.hasNames ? name : null; // the live box claims names only when localisation loaded
  setBusy("");
  if (g.map) drawMap(g.map);
  else { mapLoads.next(); state.ui.map = { status: "missing", missing: g.mapMissing }; }
  renderAll(); // no re-parse
  if (state.model) go(state.view);
  const what = `${g.locFiles} localisation files, ${g.goods.length} goods`;
  if (g.missing.includes("localization/english")) {
    showError(`Read goods from "${name}" (${what}), but game/localization/english was not found, so names are not from the game files.`, { kind: "game" });
  } else if (g.missing.includes("common/goods")) {
    showError(`Names loaded from "${name}" (${what}), but game/common/goods was not found, so goods show as Good #N.`, { kind: "game" });
  } else if (!state.model) {
    setBusy(`Names loaded from ${name} (${what}).`);
  }
  return true;
}

async function onFollowClick() {
  const { dir } = await pick("v3saves", "documents");
  if (!dir) return;
  await idbPut("saves", dir);
  showBtns("reconnect", false);
  startFollowing(dir);
}

const abortPolicy = createAbortPolicy();

async function onGameClick() {
  abortPolicy.start();
  const { dir, aborted } = await pick("v3game");
  if (aborted) showGameHint(abortPolicy.aborted()); // a cancel looks the same as Chrome refusing Program Files
  if (!dir) return;
  abortPolicy.succeeded();
  if (await useGameFolder(dir)) await idbPut("game", dir);
}

async function granted(h, ask) {
  try {
    const opt = { mode: "read" };
    if ((await h.queryPermission?.(opt)) === "granted") return true;
    return ask ? (await h.requestPermission(opt)) === "granted" : false;
  } catch {
    return false;
  }
}

/**
 * Reconnect stored folders from one click: the save folder first, then the game folder, one prompt
 * after the other. If Chrome refuses the second (no user activation left), its button stays for a
 * second click.
 */
async function onReconnectClick() {
  const [s, g] = await askInSequence(
    [handles.saves, handles.game && !state.gameFolder ? handles.game : null], (h) => granted(h, true));
  if (g) await useGameFolder(handles.game);
  if (s) {
    $("#err").hidden = true; // drop the "Lost access" notice
    startFollowing(handles.saves);
  }
  const left = (handles.saves && !s && !state.following) || (handles.game && !g && !state.gameFolder);
  showBtns("reconnect", !!left);
}

/** On a new visit: resume what is still granted, otherwise offer "Reconnect folders". */
async function restore() {
  const [s, g] = await Promise.all([idbGet("saves"), idbGet("game")]);
  handles.saves = s ?? null;
  handles.game = g ?? null;
  let need = false;
  if (handles.game) {
    if (await granted(handles.game, false)) await useGameFolder(handles.game);
    else need = true;
  }
  if (handles.saves) {
    if (await granted(handles.saves, false)) startFollowing(handles.saves);
    else need = true;
  }
  showBtns("reconnect", need);
}

// ---------- input ----------
export async function loadFile(file) {
  if (!file) return;
  return loadBytes(await file.arrayBuffer(), file.name);
}

/** <input webkitdirectory>: read the chosen folder's files locally (nothing is uploaded). */
async function onGameInput(e) {
  const files = [...(e.target.files ?? [])];
  e.target.value = "";
  if (!files.length) return;
  const list = files.map((f) => ({ path: f.webkitRelativePath || f.name, file: f }));
  await useGameFolder(list, list[0].path.split(/[\\/]/)[0] || "game folder");
}

let pageUrl = null;
// Inside a Claude artifact, plain <a download> is refused; the platform's
// `downloads` capability saves the file instead (null elsewhere).
let platformDownloads;
try {
  platformDownloads = window.claude?.use?.("downloads")?.catch?.(() => null) ?? null;
} catch {
  platformDownloads = null;
}

async function onDownloadClick(e) {
  e.preventDefault?.();
  const dl = await Promise.resolve(platformDownloads).catch(() => null);
  if (dl) {
    try {
      await dl.save({ filename: DOWNLOAD_NAME, data: PAGE_HTML });
    } catch {
      showError("The download was declined or blocked. Use the copy of victoria3-overseer.html you were given.");
    }
    return;
  }
  pageUrl ??= URL.createObjectURL(new Blob([PAGE_HTML], { type: "text/html" }));
  const tmp = document.createElement("a");
  tmp.href = pageUrl;
  tmp.download = DOWNLOAD_NAME;
  document.body.append(tmp);
  tmp.click();
  tmp.remove();
}

function init() {
  $("#nav").innerHTML = VIEWS.map(([v], i) => `<a data-i="${i + 1}"><span class="k">${i + 1}</span>${v}</a>`).join("");
  $("#nav").addEventListener("click", (e) => {
    const a = e.target.closest("a[data-i]");
    if (a) go(Number(a.dataset.i));
  });
  addEventListener("hashchange", () => {
    const i = viewFromHash(location.hash);
    if (state.model && i && i !== state.view) go(i);
  });
  initGameHelp();
  showBtns("gamehelp", true);
  $("#tobrief").addEventListener("click", () => go(6));
  $("#v" + MAP_VIEW).addEventListener("pickstate", (e) => pickState(e.detail.id));
  $("#v1").addEventListener("openview", (e) => openFromAlert(e.detail));
  addEventListener("keydown", (e) => {
    if (helpOpen()) { // the card is modal: Escape closes it, and no other key reaches the page behind
      if (e.key === "Escape") { e.preventDefault(); closeGameHelp(); }
      return;
    }
    if (!state.model || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (/^(TEXTAREA|SELECT)$/.test(t.tagName) || (t.tagName === "INPUT" && !/^(checkbox|radio|file|button)$/.test(t.type))) return;
    const n = Number(e.key);
    if (n >= 1 && n <= VIEWS.length) go(n);
  });
  const fs = folderSupport(window);
  setFolderMode(fs);
  showBtns("reconnect", false);
  btns("follow").forEach((b) => b.addEventListener("click", onFollowClick));
  btns("game").forEach((b) => b.addEventListener("click", onGameClick));
  btns("reconnect").forEach((b) => b.addEventListener("click", onReconnectClick));
  btns("download").forEach((b) => b.addEventListener("click", onDownloadClick));
  btns("gamehelp").forEach((b) => b.addEventListener("click", openGameHelp));
  $("#gamedir").addEventListener("change", onGameInput);
  $("#country").addEventListener("change", (e) => selectCountry(Number(e.target.value)));
  if (TABLE_VERSION !== null) {
    $("#savehint").textContent = `Normal, Ironman and debug saves all work (code table for game version ${TABLE_VERSION || "unknown"}).`;
  }
  if (fs.picker) restore();
  $("#file").addEventListener("change", (e) => {
    loadFile(e.target.files[0]);
    e.target.value = "";
  });
  const drop = $("#drop");
  addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  addEventListener("dragleave", (e) => { if (!e.relatedTarget) drop.classList.remove("over"); });
  addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("over");
    loadFile(e.dataTransfer?.files?.[0]);
  });
}

init();
