import { readEnvelope } from "./envelope.js";
import { binaryToText, binaryVersion } from "./binary.js";
import { chooseTable } from "./tables.js";
import * as X from "./extract.js";

/**
 * Parse a Victoria 3 save into the compact Model. Never throws.
 * @param {Uint8Array} bytes  whole .v3 file
 * @param {object} jomini     initialized parser (`await Jomini.initialize()`)
 * @param {object} [opts]
 * @param {object|object[]} [opts.tokens] {version?, tokens, rawKeys?, rawTotalUnder?}
 *   code table for binary saves, or several (the save's version picks one); without it binary saves fail with reason "binary"
 * @param {number} [opts.playerId]  player country to select
 * @param {string} [opts.preferTag] tag to select when it is a player country
 * @returns {{ok:true, model:object, models:Object<number,object>, defaultId:number}
 *   | {ok:false, reason:"binary"|"error", message?:string}}
 *   models holds one Model per player country (multiplayer); model is models[defaultId].
 */
export function parseSave(bytes, jomini, opts = {}) {
  try {
    let table = opts?.tokens ?? null;
    let env = readEnvelope(bytes);
    const warnings = [];
    let text = env.gamestate;
    const binary = env.kind === "binary";
    if (binary) {
      if (!table || (Array.isArray(table) && !table.length)) return { ok: false, reason: "binary" };
      env = readEnvelope(bytes, { binary: true });
      if (!env.gamestate) throw new Error("Binary save has no gamestate");
      if (Array.isArray(table)) table = chooseTable(table, binaryVersion(env.gamestate));
      text = binaryToText(env.gamestate, table);
      env = null; // drop the binary gamestate before jomini allocates
    }
    const r = jomini.parseText(text, { encoding: "utf8" }, (q) => buildModels(q, opts));
    if (binary) {
      const w = versionWarning(r.meta.version, table.version);
      if (w) {
        warnings.push(w);
        for (const m of Object.values(r.models)) m.tableMismatch = { save: r.meta.version ?? null, table: table.version ?? null };
      }
    }
    for (const m of Object.values(r.models)) m.warnings = warnings;
    return { ok: true, model: r.models[r.defaultId], models: r.models, defaultId: r.defaultId };
  } catch (e) {
    return { ok: false, reason: "error", message: String(e?.message ?? e) };
  }
}

/** Warning for a binary save read with a code table of another game version, or null. */
export function versionWarning(saveVersion, tableVersion) {
  if (saveVersion && saveVersion === tableVersion) return null;
  return `Binary save from game version ${saveVersion || "unknown"}; the code table is for ${tableVersion || "an unknown version"} — some values may be missing.`;
}

/**
 * Every subtree the Model is built from must be present. A save still being
 * written can end cleanly between top-level blocks; jomini then parses it
 * without error, so a missing section means "incomplete save", never "empty
 * data". (A cut inside a block already fails in jomini: "unexpected end of
 * file".) Presence is tested on the subtrees we read anyway, so the check
 * costs no extra materialisation.
 */
export const REQUIRED = {
  meta_data: "/meta_data",
  player_manager: "/player_manager",
  country_manager: "/country_manager/database",
  interest_groups: "/interest_groups/database",
  country_rankings: "/country_rankings/country_rankings",
  laws: "/laws/database",
  pacts: "/pacts/database",
  relations: "/relations/database",
  diplomatic_plays: "/diplomatic_plays/database",
  war_manager: "/war_manager/database",
  building_manager: "/building_manager/database",
  political_movement_manager: "/political_movement_manager/database",
};

function buildModels(q, opts) {
  // q.at on a missing path: treat as absent rather than an error.
  const at = (ptr) => {
    try { return q.at(ptr); } catch { return undefined; }
  };

  const raw = {};
  const missing = [];
  for (const [name, ptr] of Object.entries(REQUIRED)) {
    raw[name] = at(ptr);
    if (raw[name] === undefined) missing.push(name);
  }
  if (missing.length) {
    throw new Error(`Incomplete save (still being written?): missing section(s) ${missing.join(", ")}`);
  }

  // Player countries that exist, de-duplicated, in save order.
  const countries = {};
  const players = [];
  for (const p of X.extractPlayers(raw.player_manager)) {
    if (p.country in countries) continue;
    const c = at(`/country_manager/database/${p.country}`);
    if (!c || typeof c !== "object" || Array.isArray(c)) continue;
    countries[p.country] = c;
    players.push({ user: p.user, country: p.country, tag: typeof c.definition === "string" ? c.definition : null });
  }
  if (!players.length) {
    const first = X.extractPlayerId(raw.player_manager);
    if (first === null) throw new Error("No player country in save (player_manager is empty)");
    throw new Error(`Player country ${first} not found in country_manager`);
  }

  // states: read only the players' states; a found state proves the section
  // exists. With none found, probe the whole database (tiny/observer players only).
  const statesOf = {};
  let anyState = false;
  for (const p of players) {
    statesOf[p.country] = [];
    for (const sid of X.asArray(countries[p.country].states)) {
      const s = at(`/states/database/${sid}`);
      if (s && typeof s === "object" && !Array.isArray(s)) statesOf[p.country].push(X.extractState(sid, s));
    }
    anyState ||= statesOf[p.country].length > 0;
  }
  if (!anyState && at("/states/database") === undefined) {
    throw new Error("Incomplete save (still being written?): missing section(s) states");
  }

  const meta = X.extractMeta(raw.meta_data);
  meta.playthrough ??= X.playthroughId({ playthrough_id: at("/playthrough_id") });
  const tags = X.extractTags(raw.country_manager);
  const greatPowers = X.extractGreatPowers(raw.country_rankings);
  const metaId = X.metaCountry(players, countries, raw.meta_data);
  // One shared list (not one per model): structured clone keeps it shared.
  const allStates = X.extractAllStates(raw.country_manager, (sid) => at(`/states/database/${sid}/region`));
  const models = {};
  for (const p of players) {
    const playerId = p.country;
    const states = statesOf[playerId];
    const stateIds = new Set(states.map((s) => s.id));
    const wars = X.playerWars(raw.war_manager, playerId);
    const plays = {};
    for (const [, w] of wars) {
      for (const pl of [w.diplomatic_play, ...X.asArray(w.war_participants).map((x) => x?.diplomatic_play)]) {
        if (typeof pl === "number" && !(pl in plays)) plays[pl] = raw.diplomatic_plays?.[pl];
      }
    }
    models[playerId] = {
      meta,
      playerId,
      metaCountry: metaId, // the country meta (name, flag, rank) describes, or null
      players,
      warnings: [],
      tags,
      country: X.extractCountry(countries[playerId]),
      states,
      allStates, // [{region, country}] for every state in the save (map view)
      buildings: X.extractBuildings(raw.building_manager, stateIds),
      igs: X.extractIgs(raw.interest_groups, playerId),
      laws: X.extractLaws(raw.laws, playerId),
      movements: X.extractMovements(raw.political_movement_manager, playerId),
      relations: X.extractRelations(raw.relations, playerId),
      pacts: X.extractPacts(raw.pacts, playerId),
      greatPowers,
      wars: X.extractWars(wars, plays),
    };
  }
  const defaultId = X.choosePlayer(players, countries, raw.meta_data, opts);
  return { meta, models, defaultId };
}
