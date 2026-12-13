import { readEnvelope } from "./envelope.js";
import * as X from "./extract.js";

/**
 * Parse a Victoria 3 save into the compact Model. Never throws.
 * @param {Uint8Array} bytes  whole .v3 file
 * @param {object} jomini     initialized parser (`await Jomini.initialize()`)
 * @returns {{ok:true, model:object} | {ok:false, reason:"binary"|"error", message?:string}}
 */
export function parseSave(bytes, jomini) {
  try {
    const env = readEnvelope(bytes);
    if (env.kind === "binary") return { ok: false, reason: "binary" };
    const model = jomini.parseText(env.gamestate, { encoding: "utf8" }, (q) => buildModel(q));
    return { ok: true, model };
  } catch (e) {
    return { ok: false, reason: "error", message: String(e?.message ?? e) };
  }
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

function buildModel(q) {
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

  const playerId = X.extractPlayerId(raw.player_manager);
  const c = playerId === null ? undefined : at(`/country_manager/database/${playerId}`);

  // states: read only the player's states; a found state proves the section
  // exists. With none found, probe the whole database (tiny/observer players only).
  const states = [];
  for (const sid of X.asArray(c?.states)) {
    const s = at(`/states/database/${sid}`);
    if (s && typeof s === "object" && !Array.isArray(s)) states.push(X.extractState(sid, s));
  }
  if (!states.length && at("/states/database") === undefined) missing.push("states");

  if (missing.length) {
    throw new Error(`Incomplete save (still being written?): missing section(s) ${missing.join(", ")}`);
  }
  if (playerId === null) throw new Error("No player country in save (player_manager is empty)");
  if (!c || typeof c !== "object") throw new Error(`Player country ${playerId} not found in country_manager`);

  const stateIds = new Set(states.map((s) => s.id));
  const wars = X.playerWars(raw.war_manager, playerId);
  const plays = {};
  for (const [, w] of wars) {
    for (const p of [w.diplomatic_play, ...X.asArray(w.war_participants).map((x) => x?.diplomatic_play)]) {
      if (typeof p === "number" && !(p in plays)) plays[p] = raw.diplomatic_plays?.[p];
    }
  }

  return {
    meta: X.extractMeta(raw.meta_data),
    playerId,
    tags: X.extractTags(raw.country_manager),
    country: X.extractCountry(c),
    states,
    buildings: X.extractBuildings(raw.building_manager, stateIds),
    igs: X.extractIgs(raw.interest_groups, playerId),
    laws: X.extractLaws(raw.laws, playerId),
    movements: X.extractMovements(raw.political_movement_manager, playerId),
    relations: X.extractRelations(raw.relations, playerId),
    pacts: X.extractPacts(raw.pacts, playerId),
    greatPowers: X.extractGreatPowers(raw.country_rankings),
    wars: X.extractWars(wars, plays),
  };
}
