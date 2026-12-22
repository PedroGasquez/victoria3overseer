// App shell: open/drop a save, or follow the newest save in a folder → parse in
// the worker → render the seven views. Optional game folder supplies names and,
// from its map_data, the Map view (decoded once in a second worker).
// Browser glue only; the folder/poll logic lives in follow.js (unit-tested).
import { Names } from "./gamefiles.js";
import { createFollower, readGameFolder, askInSequence } from "./follow.js";
import { folderSupport } from "./env.js";
import { createAbortPolicy } from "./help.js";
import { hashForView, liveFromHash, matchFromHash, pickView, viewFromHash, viewFromKey, VIEW_KEYS } from "./route.js";
import { masthead } from "./views/common.js";
import { createParseClient, latestWins } from "./parseclient.js";
import { readPref, writePref, chooseModel, playerOptions, warningText } from "./players.js";
import { t, msg, setLang, getLang, pickLang, htmlKey, LANGS, LANG_KEY } from "./i18n.js";
import { gunzipSync } from "fflate";
import { takeSnapshot } from "./snapshot.js";
import { compareSnapshots } from "./compare.js";
import { createHistory, withFallback, idbStore, campaignKey, snapshotKey } from "./history.js";
import { COVER, coverData, coverName, drawCover } from "./cover.js";
import * as overview from "./views/overview.js";
import * as economy from "./views/economy.js";
import * as states from "./views/states.js";
import * as politics from "./views/politics.js";
import * as diplomacy from "./views/diplomacy.js";
import * as brief from "./views/brief.js";
import * as mapView from "./views/map.js";
import { newMatch, cleanMatch, isBlank, encodeMatch, decodeMatch } from "./match.js";
import { renderEditor, bindEditor, renderShared, bindShared } from "./views/match.js";
import { inviteText } from "./match.js";
import { createLive, createMemory, newToken, LIVE_ERRORS } from "./live.js";
import { renderLive as liveHtml, bindLive, renderLiveMessage } from "./views/live.js";

/* global __WORKER_SRC__, __MAP_WORKER_SRC__, __TABLE_VERSION__, __DEMO__, __LIVE__ */
// Example campaign built in (gzipped JSON {model, goods}, base64), or null.
const DEMO = typeof __DEMO__ === "string" ? __DEMO__ : null;
// Game version(s) of the binary-save code tables built in (null in a --no-table build).
const TABLE_VERSION = typeof __TABLE_VERSION__ === "string" ? __TABLE_VERSION__ : null;
// The page as loaded, captured before init() changes the DOM; "Download this page" saves it
// (the page is self-contained, so this copy works when opened directly).
const PAGE_HTML = "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
export const DOWNLOAD_NAME = "victoria3-overseer.html";

export const VIEWS = [
  [msg("Overview"), overview], [msg("Economy"), economy], [msg("States"), states],
  [msg("Politics"), politics], [msg("Diplomacy"), diplomacy], [msg("Copy brief"), brief], [msg("Map"), mapView],
];
export const MAP_VIEW = VIEWS.findIndex(([, m]) => m === mapView) + 1;

export const BINARY_MSG = msg("This is a binary save, which the Overseer cannot read. Add -debug_mode to Victoria 3's Steam launch options, then save again: debug saves are written as text.");

export const state = {
  model: null, names: new Names(), label: "", view: 1,
  page: "save", // "save" (start screen or the seven views) | "match" (organizing) | "shared" (a match from a link) | "live" (a live match)
  result: null, // last good parse result: {model, models: {id: Model}, defaultId}
  countryTag: null, // country chosen in the "Country:" select this session
  source: "file", // "file" (opened/dropped) | "folder" (followed)
  following: null, // name of the followed save folder, or null
  gameFolder: null, // name of the game folder the names came from, or null
  // UI choices that survive re-renders (each followed save re-renders everything):
  // map: the Map view's data, kept across re-renders so the raster is decoded once per game folder:
  //   {status: "none"|"missing"|"loading"|"error"|"ready", missing?, message?, raster?, names?, boxes?, anchors?, ms?}
  // mapMetric / mapView: the chosen metric and the map's position.
  ui: { stateId: null, brief: null, map: { status: "none" }, mapMetric: null, mapView: null, compare: null, goods: undefined, demo: false }, // brief: {sections, fmt, question, own} once the user changes it;
  // compare: what changed since an earlier save (see prepareCompare); goods: the market table's choices; demo: the example is on screen
};

export const FOLLOW_MS = 5000;
export const NO_FS_NOTE = msg("Firefox/Safari: drag a save in instead.");
export const GAME_INPUT = msg("Choose folder (upload-free)");
export const GAME_HINT = msg("If Chrome said it can't open this folder (Steam in Program Files), use '{button}' instead.");
const gameHint = () => t(GAME_HINT, { button: t(GAME_INPUT) });
const REPO = "https://github.com/PedroGasquez/victoria3overseer";
export const STEAM_PATH = "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Victoria 3\\game";
const VIEW_PREF = "vic3-overseer.view";
const MATCH_PREF = "vic3-overseer.match";
const SITE = "https://pedrogasquez.github.io/victoria3overseer/"; // for links made from a downloaded or framed copy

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
  setBusy(t("Reading {file}…", { file: label }));
  const r = await parseInWorker(buf);
  if (!loads.isLatest(token)) return r;
  if (r.ok) {
    const model = chooseModel(r, preferredTag());
    const compare = await prepareCompare(model, r.models);
    if (!loads.isLatest(token)) return r;
    setBusy("");
    leaveDemo();
    state.ui.compare = compare;
    state.label = label;
    state.source = source;
    state.result = r;
    showModel(model);
    return r;
  }
  setBusy("");
  if (r.reason === "binary") {
    showError(t(BINARY_MSG), { lastGood: true });
  } else {
    showError(t("Could not read {file}: {why}", { file: label, why: r.message ?? t("unknown error") }), { lastGood: true });
  }
  return r;
}

// ---------- comparison with earlier saves ----------
const browserDb = (() => {
  try { return window.indexedDB ? idbStore(window.indexedDB) : null; } catch { return null; } // sandboxed frames throw
})();
const historyStore = withFallback(browserDb);
const saves = createHistory(historyStore);
const lastShown = {}; // campaign and country → key of the snapshot on screen last, this visit

/**
 * Record the snapshots of a save (models: all its player countries) and compare the shown one with
 * `base` (a key), else with the save shown before it, else with the newest earlier one.
 * → {diff|null, options: keys, base, persistent}, or null (no date, or the storage takes too long).
 */
async function prepareCompare(model, models = null, base = null) {
  const work = async () => {
    const now = takeSnapshot(model);
    if (!now) return null;
    for (const m of Object.values(models ?? {})) {
      const s = takeSnapshot(m);
      if (s) await saves.record(s);
    }
    const options = await saves.before(now), camp = campaignKey(now);
    const key = [base, lastShown[camp]].find((k) => options.includes(k)) ?? options.at(-1) ?? null;
    if (base === null) lastShown[camp] = snapshotKey(now);
    return { diff: key ? compareSnapshots(await saves.get(key), now) : null, options, base: key, persistent: historyStore.persistent() };
  };
  const late = new Promise((r) => setTimeout(() => r(null), 1500));
  return Promise.race([work().catch(() => null), late]);
}

/** Redraw what shows the comparison: the Overview and the brief. */
function showCompare(model, compare) {
  if (state.model !== model) return; // another save or country meanwhile
  state.ui.compare = compare;
  renderView(1);
  renderView(6);
}

// ---------- example campaign ----------
/** Show the built-in example. It is never recorded or compared. */
export function openDemo() {
  if (!DEMO) return;
  loads.next(); // a save still being read must not replace the example
  setBusy("");
  const bytes = Uint8Array.from(atob(DEMO), (c) => c.charCodeAt(0));
  const { model, goods } = JSON.parse(new TextDecoder().decode(gunzipSync(bytes)));
  if (!state.gameFolder) state.names = new Names({}, goods ?? []);
  Object.assign(state.ui, { demo: true, compare: null, stateId: null });
  state.result = null;
  state.source = "demo";
  state.label = model.meta?.name ?? "";
  $("#demobar").hidden = false;
  showModel(model);
}
function leaveDemo() {
  if (!state.ui.demo) return;
  Object.assign(state.ui, { demo: false, stateId: null });
  if (!state.gameFolder) state.names = new Names();
  $("#demobar").hidden = true;
}

// ---------- front page image ----------
async function saveCover() {
  const d = coverData(state.model, state.names, state.ui.compare?.diff ?? null);
  try { // wait for the page's fonts; without them the system's are used
    await Promise.race([
      Promise.all(['900 60px "Playfair Display"', '400 22px "IBM Plex Mono"', 'italic 400 30px "Libre Caslon Text"'].map((f) => document.fonts.load(f))),
      new Promise((r) => setTimeout(r, 2000)),
    ]);
  } catch { /* system fonts */ }
  const c = document.createElement("canvas");
  c.width = COVER.w;
  c.height = COVER.h;
  drawCover(c.getContext("2d"), d);
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  if (blob) await saveFile(coverName(d), blob);
  else showError(t("The image could not be made in this browser."));
}

// ---------- language ----------
const staticText = new Map(); // element → its English innerHTML, from index.html

/** Translate the static page: [data-i18n] elements (their HTML) and [data-i18n-title] (their title). */
function translatePage() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    if (!staticText.has(el)) staticText.set(el, htmlKey(el.innerHTML));
    el.innerHTML = t(staticText.get(el));
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    el.dataset.i18nTitle ||= el.title;
    el.title = t(el.dataset.i18nTitle);
  });
  $("#nav").innerHTML = VIEWS.map(([v], i) => `<a href="${hashForView(i + 1)}" data-i="${i + 1}"><span class="k">${i + 1}</span>${t(v)}</a>`).join("");
  if (TABLE_VERSION !== null) {
    $("#savehint").textContent = t("Normal, Ironman and debug saves all work (code table for game version {v}).", { v: TABLE_VERSION || t("unknown") });
  }
  document.querySelectorAll(".nofs").forEach((n) => { n.textContent = t(NO_FS_NOTE); });
  document.querySelectorAll(".ghint").forEach((n) => { if (n.textContent) n.textContent = gameHint(); });
  document.querySelectorAll("select[data-lang]").forEach((s) => { s.value = getLang(); });
  document.documentElement.lang = LANGS[getLang()].html;
}

/** Chosen in a language list: translate everything, and re-read the game folder's names in that language. */
async function changeLang(l) {
  setLang(l);
  try { store?.setItem(LANG_KEY, getLang()); } catch { /* ignore */ }
  translatePage();
  if (state.model) { renderAll(); go(state.view); }
  if (state.page === "live") drawLive();
  else if (state.page !== "save") renderMatch();
  if (gameSource) await useGameFolder(gameSource.dir, gameSource.name, { keepMap: true });
}

// ---------- rendering ----------
export function showModel(model) {
  if (!state.model) state.view = pickView({ hash: location.hash, remembered: readView() }); // first save of this visit
  state.model = model;
  renderAll();
  $("#err").hidden = true;
  showPage(state.page); // a followed save that reloads leaves the match page alone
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
  setTitle();
  renderCountryPick();
  const warn = warningText(model);
  $("#hwarn").textContent = warn;
  if (warn && model.tableMismatch) {
    const a = document.createElement("a");
    a.href = `${REPO}#contributing-a-table-for-a-new-game-version`;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = t("How to help, or use a debug save instead");
    $("#hwarn").append(" ", a);
  }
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
  state.ui.compare = null;
  renderAll();
  go(state.view);
  prepareCompare(model).then((c) => showCompare(model, c));
}

export function renderLive() {
  const live = $("#live");
  live.textContent = "";
  const dot = document.createElement("span");
  dot.className = "dot";
  const following = state.following && state.source === "folder";
  live.append(dot, state.ui.demo ? t("EXAMPLE CAMPAIGN") : following ? t("FOLLOWING THE NEWEST SAVE") : t("LOADED SAVE"), document.createElement("br"),
    state.label + (state.gameFolder ? " · " + t("names from game files") : ""));
}

/**
 * Show a problem: in the banner when a save is on screen, else on the start screen.
 * lastGood: a save failed to parse → say the previous save stays.
 */
export function showError(msg, { lastGood = false, kind = lastGood ? "save" : "other" } = {}) {
  $("#err").dataset.kind = kind; // "game" notices are cleared by the next game-folder load
  if (state.model) {
    $("#err").textContent = msg + (lastGood ? " " + t("The last good save stays on screen.") : "");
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

// ---------- pages: the save's views, or a multiplayer match ----------
let match = newMatch(); // the one being organized; kept in localStorage
let shared = null; // the match in the address, or null when that link is damaged

function setTitle() {
  const own = state.page === "save" ? (state.model ? masthead(state.model, state.names).title : "")
    : state.page === "match" ? t("Organize a match") : (state.page === "live" ? live.m : shared)?.name || t("Victoria 3 match");
  document.title = (own ? own + " · " : "") + "Victoria 3 Overseer";
}

function showPage(page) {
  state.page = page;
  const save = page === "save";
  $("#match").hidden = save;
  $("#start").hidden = !save || !!state.model;
  $("#app").hidden = !save || !state.model;
  if (page !== "live") stopLive();
  document.body.classList.toggle("guest", page === "shared" || (page === "live" && !live.m?.owner));
  openMenu(false);
  markNav();
  setTitle();
}

/** Highlight the page on screen in the side bar. */
function markNav() {
  const mark = (a, on) => {
    a.classList.toggle("on", on);
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  };
  document.querySelectorAll("#nav a").forEach((a) => mark(a, state.page === "save" && !!state.model && Number(a.dataset.i) === state.view));
  mark($("#tomatch"), state.page === "match" || state.page === "live");
}

function setHash(h) {
  try {
    if (location.hash !== h) history.replaceState(history.state, "", h || location.pathname + location.search);
  } catch { /* sandboxed frames may refuse */ }
}

/** Back to the save's pages; without a save, to the start screen. */
function showSave(i = null) {
  if (state.page !== "save") showPage("save");
  if (state.model) return go(i ?? state.view);
  setHash(i ? hashForView(i) : ""); // the page to open once a save is read
  if (i) setBusy(t("Open a save to see this page."));
}

/** An empty #match without the old listeners. */
function freshMatch() {
  const old = $("#match"), el = old.cloneNode(false);
  old.replaceWith(el);
  return el;
}

/** Draw the match page again (another match, or another language). */
function renderMatch() {
  const el = freshMatch();
  if (state.page === "shared") {
    el.innerHTML = renderShared(shared);
    bindShared(el, {
      mustAsk: !isBlank(match),
      home: () => { setHash(""); showSave(); },
      edit: () => { match = shared; saveMatch(); openMatch(); },
    });
    return;
  }
  el.innerHTML = renderEditor(match, db && memory.list());
  bindEditor(el, match, {
    changed: saveMatch,
    blank: () => isBlank(match),
    reset: () => { match = newMatch(); saveMatch(); renderMatch(); $("#match [data-f=name]").focus(); },
    link: (m) => pageUrl() + "#match=" + encodeMatch(m),
    copy: copyText,
    golive: async () => {
      try {
        const { id, key } = await db.create(match);
        const kept = memory.set(id, { key, name: match.name.trim() });
        match = newMatch();
        saveMatch();
        await openLive(id);
        if (!kept) $("#match [data-note]").textContent = t("This browser will not remember the match: copy the secret link now.");
      } catch (e) { return liveMessage(e); }
    },
  });
}

/** This page's address without the part after "#"; the published one for a downloaded or framed copy. */
const pageUrl = () => (/^https?:$/.test(location.protocol) && window.top === window ? location.origin + location.pathname : SITE);
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch { return copyByHand(s); }
}

// ---------- live matches ----------
const LIVE = __LIVE__; // {url, key} of the database, or null: no live matches in this build
const db = LIVE && createLive(LIVE);
const memory = createMemory(store);
const LIVE_MS = 5000, LIVE_SLOW_MS = 10000; // between checks; slower while the database does not answer
const live = { id: null, m: null, ui: null, timer: null, turn: 0 };
const liveMessage = (e) => t(LIVE_ERRORS[e?.code] ?? LIVE_ERRORS.offline);
const liveAuth = () => { const x = memory.get(live.id); return { key: x.key ?? null, token: x.token ?? null }; };

function stopLive() {
  clearTimeout(live.timer);
  Object.assign(live, { id: null, m: null, ui: null, timer: null, turn: live.turn + 1 });
}

function showLiveMessage(title, detail, again = null) {
  const el = freshMatch();
  document.body.classList.add("guest");
  el.innerHTML = renderLiveMessage(title, detail, !!again);
  el.querySelectorAll("[data-home]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); setHash(""); showSave(); }));
  el.querySelector("[data-again]")?.addEventListener("click", again);
}

/** Show a live match and keep it up to date. key: from the secret link; it is remembered and taken out of the address. */
async function openLive(id, key = null) {
  stopLive();
  live.id = id;
  const turn = live.turn;
  showPage("live");
  scrollTo(0, 0);
  if (!db || !/^[0-9a-f]{12}$/.test(id)) return showLiveMessage(t("Match not found"), t(LIVE_ERRORS.not_found));
  const kept = !key || memory.set(id, { key });
  if (kept) setHash("#live=" + id); // else the address is the only place that has the key
  showLiveMessage(t("Opening the match…"), "");
  try {
    const m = await db.get(id, liveAuth());
    if (turn !== live.turn) return;
    live.m = m;
    if (m.owner) memory.set(id, { name: m.name });
    else if (memory.get(id).key) memory.set(id, { key: undefined }); // a wrong key
    drawLive();
    if (key && !m.owner) $("#match [data-note]").textContent = t(LIVE_ERRORS.bad_key);
    live.timer = setTimeout(pollLive, LIVE_MS);
  } catch (e) {
    if (turn !== live.turn) return;
    if (e.code === "not_found") { memory.forget(id); showLiveMessage(t("Match not found"), liveMessage(e)); }
    else showLiveMessage(t("The match did not open"), t("The live matches are not answering. Your connection may be down, or the service may be paused."), () => openLive(id, key));
  }
}

function drawLive() {
  const { id, m } = live;
  if (!m) return;
  const el = freshMatch();
  showLivePage();
  el.innerHTML = liveHtml(m, { nick: memory.get(id).nick ?? "" });
  live.ui = bindLive(el, m, {
    home: () => { setHash(""); showSave(); },
    copy: async (what, now) => {
      const url = `${pageUrl()}#live=${id}`;
      const s = what === "invite" ? inviteText(now, { link: url }) : what === "secret" ? `${url}.${liveAuth().key}` : url;
      if (!await copyText(s)) return t("The browser did not allow copying.");
      return what === "invite" ? t("Invitation copied. Paste it in Discord.") : what === "secret" ? t("Secret link copied. Send it to nobody.") : t("Link copied.");
    },
    act: async (op, a) => {
      let { key, token } = liveAuth();
      const turn = live.turn;
      try {
        if (op === "take") {
          if (!a.nick) throw { code: "no_name" };
          token ??= newToken();
          memory.set(id, { token, nick: a.nick, name: live.m.name }); // before the call: without the token the seat could not be left
        }
        const calls = {
          take: () => db.take(id, token, a.seat, a.nick), sure: () => db.mine(id, token, a.sure), leave: () => db.mine(id, token, null),
          free: () => db.seat(id, key, "free", a.seat), remove: () => db.seat(id, key, "remove", a.seat),
          add: () => db.seat(id, key, "add", null, a.country), assign: () => db.seat(id, key, "assign", a.seat, a.player),
          details: () => db.update(id, key, a), erase: () => db.erase(id, key),
        };
        const next = await calls[op]();
        if (op === "erase") { memory.forget(id); if (turn === live.turn) openMatch(); return null; }
        memory.set(id, { name: next.name, joined: next.rows.some((r) => r.mine) });
        if (turn === live.turn) { live.m = next; setTitle(); }
        return next;
      } catch (e) {
        if (turn === live.turn) { clearTimeout(live.timer); live.timer = setTimeout(pollLive, 300); } // show what changed meanwhile
        throw new Error(liveMessage(e));
      }
    },
  });
}

/** The organizer keeps the side bar; a player sees only the invitation. */
function showLivePage() {
  document.body.classList.toggle("guest", !live.m.owner);
  setTitle();
}

async function pollLive() {
  clearTimeout(live.timer);
  const { turn, id } = live;
  if (!live.ui || document.hidden) return; // visibilitychange starts it again
  let wait = LIVE_MS;
  try {
    const m = await db.get(id, { ...liveAuth(), rev: live.m.rev });
    if (turn !== live.turn) return;
    live.ui.offline(null);
    if (m && m.rev >= live.m.rev && !live.ui.busy()) { live.m = m; live.ui.update(m); setTitle(); }
  } catch (e) {
    if (turn !== live.turn) return;
    if (e.code === "not_found") { stopLive(); memory.forget(id); return showLiveMessage(t("Match not found"), liveMessage(e)); }
    live.ui.offline(liveMessage(e));
    wait = LIVE_SLOW_MS;
  }
  clearTimeout(live.timer);
  live.timer = setTimeout(pollLive, wait);
}

/** Copy without the clipboard API (a page opened from a file, older browsers). */
function copyByHand(s) {
  const ta = document.createElement("textarea");
  ta.value = s;
  ta.style.cssText = "position:fixed;opacity:0";
  const back = document.activeElement;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* not allowed */ }
  ta.remove();
  back?.focus?.();
  return ok;
}

function saveMatch() {
  try { store?.setItem(MATCH_PREF, JSON.stringify(match)); } catch { /* kept for this visit only */ }
}
function readMatch() {
  try {
    const s = store?.getItem(MATCH_PREF);
    if (s) match = cleanMatch(JSON.parse(s));
  } catch { /* start with a new one */ }
}

/** Show the organizer's page, or with `code` the match a link carries. */
function openMatch(code = null) {
  shared = code === null ? null : decodeMatch(code);
  showPage(code === null ? "match" : "shared");
  if (code === null) setHash("#match");
  renderMatch();
  scrollTo(0, 0);
}

// ---------- side bar on small screens ----------
const menuOpen = () => document.body.classList.contains("menu");
function openMenu(on, { focus = false } = {}) {
  document.body.classList.toggle("menu", on);
  $("#menu").setAttribute("aria-expanded", String(on));
  if (HAS_INERT) $("#content").inert = on;
  if (focus) (on ? $("#home") : $("#menu")).focus();
}

/** Mirror the shown view into the address (no scroll jump, no history entry) and remember it. */
function publishView(i) {
  try { store?.setItem(VIEW_PREF, VIEW_KEYS[i - 1]); } catch { /* ignore */ }
  if (hashForView(i)) setHash(hashForView(i));
}

export function go(i) {
  state.view = i;
  if (state.model && state.page === "save") publishView(i);
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("on", v.id === "v" + i));
  markNav();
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
  document.querySelectorAll(".nofs").forEach((n) => { n.hidden = picker || framed; n.textContent = t(NO_FS_NOTE); });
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
    showError(t("Could not open that folder: {why}", { why: e?.message ?? e }));
    return {};
  }
}

/** After the game-folder picker gave up: offer the input fallback and its hint; the card only when asked. */
function showGameHint(openCard) {
  showBtns("gameinput", true);
  document.querySelectorAll(".gnote").forEach((n) => { n.hidden = false; });
  document.querySelectorAll(".ghint").forEach((n) => { n.textContent = gameHint(); n.hidden = false; });
  if (openCard) openGameHelp();
}

// ---------- game-folder help card ----------
let helpOpener = null;
const helpOpen = () => !$("#gamehelp").hidden;

const HAS_INERT = typeof HTMLElement !== "undefined" && "inert" in HTMLElement.prototype;
/** While the card is open the page behind it cannot take focus (inert; the Tab trap covers old browsers). */
function setBackgroundInert(on) {
  if (!HAS_INERT) return;
  for (const id of ["#app", "#start", "#shell"]) $(id).inert = on;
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
    out.textContent = t("Copied");
  } catch {
    out.textContent = t("Could not copy: select the path above");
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
  if (!state.model) setBusy(t("Following {folder}…", { folder: dir.name }));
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
    showError(t("Lost access to the save folder. Click Reconnect folders to keep following it."));
    return;
  }
  if (r.status === "empty" && !state.model) setBusy(t("No .v3 saves in {folder} yet; waiting for the game to save…", { folder: state.following }));
  followTimer = setTimeout(() => tick(f), FOLLOW_MS);
}

let gameSource = null; // {dir, name} read last, for reading its names again in another language

/** Read names from a directory handle or an <input webkitdirectory> list [{path, file}]. keepMap: leave the map as it is. */
export async function useGameFolder(dir, name = dir.name, { keepMap = false } = {}) {
  if ($("#err").dataset.kind === "game") $("#err").hidden = true;
  setBusy(t("Reading game files…"));
  let shown = 0;
  const onProgress = (done, total) => {
    if (done === total || done - shown >= 20) { shown = done; setBusy(`${t("Reading game files…")} ${done}/${total}`); }
  };
  let g;
  try {
    g = await readGameFolder(dir, { onProgress, lang: getLang() });
  } catch (e) {
    setBusy("");
    showError(t("Could not read game files: {why}", { why: t(e?.message ?? String(e)) }), { kind: "game" });
    return false;
  }
  gameSource = { dir, name };
  if (!Array.isArray(dir)) handles.game = dir; // a file list is a one-shot read: nothing to reconnect
  document.querySelectorAll(".ghint").forEach((n) => { n.hidden = true; });
  state.names = new Names(g.loc, g.goods);
  state.gameFolder = g.hasNames ? name : null; // the live box claims names only when localisation loaded
  setBusy("");
  if (keepMap) { /* only the names change */ }
  else if (g.map) drawMap(g.map);
  else { mapLoads.next(); state.ui.map = { status: "missing", missing: g.mapMissing }; }
  renderAll(); // no re-parse
  if (state.model) go(state.view);
  const what = t("{files} localisation files, {goods} goods", { files: g.locFiles, goods: g.goods.length });
  if (g.missing.includes("localization/english")) {
    showError(t("Read goods from \"{folder}\" ({what}), but game/localization/english was not found, so names are not from the game files.", { folder: name, what }), { kind: "game" });
  } else if (g.missing.includes("common/goods")) {
    showError(t("Names loaded from \"{folder}\" ({what}), but game/common/goods was not found, so goods show by number.", { folder: name, what }), { kind: "game" });
  } else if (!state.model) {
    setBusy(t("Names loaded from {folder} ({what}).", { folder: name, what }));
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
  if (state.page !== "save") showSave();
  return loadBytes(await file.arrayBuffer(), file.name);
}

/** <input webkitdirectory>: read the chosen folder's files locally (nothing is uploaded). */
async function onGameInput(e) {
  const files = [...(e.target.files ?? [])];
  e.target.value = "";
  if (!files.length) return;
  const list = files.map((f) => ({ path: f.webkitRelativePath || f.name, file: f }));
  await useGameFolder(list, list[0].path.split(/[\\/]/)[0] || t("game folder"));
}

// Inside a Claude artifact, plain <a download> is refused; the platform's
// `downloads` capability saves the file instead (null elsewhere).
let platformDownloads;
try {
  platformDownloads = window.claude?.use?.("downloads")?.catch?.(() => null) ?? null;
} catch {
  platformDownloads = null;
}

/** Offer `data` (text or Blob) as a download named `name`. */
async function saveFile(name, data) {
  const dl = await Promise.resolve(platformDownloads).catch(() => null);
  if (dl) {
    try {
      await dl.save({ filename: name, data });
    } catch {
      showError(t("The download was declined or blocked."));
    }
    return;
  }
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: "text/html" }));
  const tmp = document.createElement("a");
  tmp.href = url;
  tmp.download = name;
  document.body.append(tmp);
  tmp.click();
  tmp.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function onDownloadClick(e) {
  e.preventDefault?.();
  return saveFile(DOWNLOAD_NAME, PAGE_HTML);
}

function init() {
  let remembered = null;
  try { remembered = store?.getItem(LANG_KEY) ?? null; } catch { /* ignore */ }
  setLang(pickLang(remembered, navigator.languages ?? [navigator.language]));
  document.querySelectorAll("select[data-lang]").forEach((s) => {
    for (const [k, l] of Object.entries(LANGS)) s.append(new Option(l.label, k));
    s.addEventListener("change", () => changeLang(s.value));
  });
  translatePage();
  $("#nav").addEventListener("click", (e) => {
    const a = e.target.closest("a[data-i]");
    if (!a || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    showSave(Number(a.dataset.i));
    openMenu(false);
  });
  $("#tomatch").addEventListener("click", (e) => {
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openMatch();
  });
  $("#home").addEventListener("click", (e) => { e.preventDefault(); showSave(state.model ? 1 : null); openMenu(false); });
  $("#menu").addEventListener("click", () => openMenu(!menuOpen(), { focus: true }));
  $("#shade").addEventListener("click", () => openMenu(false, { focus: true }));
  matchMedia("(max-width:900px)").addEventListener("change", () => openMenu(false));
  readMatch();
  const fromHash = () => {
    const m = matchFromHash(location.hash), i = viewFromHash(location.hash), l = liveFromHash(location.hash);
    if (l) { if (l.id !== live.id || l.key) openLive(l.id, l.key); }
    else if (m) openMatch(m.shared);
    else if (state.page !== "save") showSave(i);
    else if (state.model && i && i !== state.view) go(i);
  };
  addEventListener("hashchange", fromHash);
  if (matchFromHash(location.hash) || liveFromHash(location.hash)) fromHash();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollLive(); });
  initGameHelp();
  showBtns("gamehelp", true);
  $("#tobrief").addEventListener("click", () => go(6));
  $("#v" + MAP_VIEW).addEventListener("pickstate", (e) => pickState(e.detail.id));
  $("#v1").addEventListener("openview", (e) => openFromAlert(e.detail));
  $("#v1").addEventListener("comparewith", async (e) => {
    const model = state.model;
    showCompare(model, await prepareCompare(model, null, e.detail.key));
    $("#v1 [data-compare]")?.focus();
  });
  $("#v1").addEventListener("clearhistory", async () => {
    const model = state.model, now = takeSnapshot(model);
    try { await saves.clear(now); } catch { /* nothing kept */ }
    showCompare(model, await prepareCompare(model));
  });
  $("#v1").addEventListener("cover", saveCover);
  showBtns("demo", DEMO !== null);
  btns("demo").forEach((b) => b.addEventListener("click", openDemo));
  addEventListener("keydown", (e) => {
    if (helpOpen()) { // the card is modal: Escape closes it, and no other key reaches the page behind
      if (e.key === "Escape") { e.preventDefault(); closeGameHelp(); }
      return;
    }
    if (e.key === "Escape" && menuOpen()) { openMenu(false, { focus: true }); return; }
    if (!state.model || document.body.classList.contains("guest") || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (/^(TEXTAREA|SELECT)$/.test(t.tagName) || (t.tagName === "INPUT" && !/^(checkbox|radio|file|button)$/.test(t.type))) return;
    const n = Number(e.key);
    if (n >= 1 && n <= VIEWS.length) showSave(n);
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
