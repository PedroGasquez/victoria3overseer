// Live matches: the calls to the database (live/schema.sql) and what this browser remembers of
// them. Pure apart from the `fetch` and `storage` passed in, so it is unit-tested.
import { cleanMatch, startFields, startMinutes, usedRows } from "./match.js";
import { msg } from "./i18n.js";

/** Failures the database names, and "offline" (no answer, a paused project, an unknown error). */
export const LIVE_ERRORS = {
  offline: msg("The live matches are not answering. Trying again…"),
  not_found: msg("This match does not exist or was erased."),
  bad_key: msg("This link cannot edit the match."),
  taken: msg("Someone was faster: that country is taken."),
  one_seat: msg("You already have a country in this match. Leave it first."),
  not_yours: msg("The organizer freed your country."),
  no_name: msg("Write your nickname before picking a country."),
  full: msg("A match takes up to 60 countries."),
  busy: msg("Too many new matches right now. Try again in an hour."),
  bad_data: msg("The match could not be saved."),
};
export class LiveError extends Error {
  constructor(code) { super(code); this.code = code; }
}

/** {url, key}: the project's address and its public key. */
export function createLive({ url, key }, { fetch: go = (...a) => fetch(...a), timeoutMs = 10000 } = {}) {
  const call = async (fn, args) => {
    let r, body;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), timeoutMs);
    try {
      r = await go(`${url}/rest/v1/rpc/${fn}`, {
        method: "POST", headers: { apikey: key, "content-type": "application/json" }, body: JSON.stringify(args), signal: stop.signal,
        referrerPolicy: "no-referrer", credentials: "omit",
      });
      const text = await r.text();
      body = text ? JSON.parse(text) : null;
    } catch {
      throw new LiveError("offline");
    } finally {
      clearTimeout(timer);
    }
    if (r.ok) return body;
    throw new LiveError(r.status < 500 && Object.hasOwn(LIVE_ERRORS, body?.message ?? "") ? body.message : "offline");
  };
  const show = async (p) => fromServer(await p);
  return {
    create: (m) => call("match_create", { p_data: { ...details(m), seats: usedRows(m).map((r) => ({ country: r.country.trim(), player: r.player.trim(), sure: r.sure })) } }),
    /** → the match, or null when version `rev` is still the current one. */
    get: async (id, { key: k = null, token = null, rev = null } = {}) => {
      const r = await call("match_get", { p_id: id, p_key: k, p_token: token, p_rev: rev });
      return r?.same ? null : fromServer(r);
    },
    update: (id, k, m) => show(call("match_update", { p_id: id, p_key: k, p_data: details(m) })),
    seat: (id, k, op, seat = null, text = null) => show(call("match_seat", { p_id: id, p_key: k, p_op: op, p_seat: seat, p_text: text })),
    take: (id, token, seat, player) => show(call("match_take", { p_id: id, p_token: token, p_seat: seat, p_player: player })),
    mine: (id, token, sure) => show(call("match_mine", { p_id: id, p_token: token, p_sure: sure })),
    erase: (id, k) => call("match_delete", { p_id: id, p_key: k }),
  };
}

const details = (m) => ({ name: m.name.trim(), start: startMinutes(m), version: m.version.trim(), mods: m.mods.trim(), rules: m.rules.trim() });
const num = (x) => (Number.isFinite(x) ? x : null);

/** The database's answer as a match (see match.js) plus {id, rev, owner, expires}; its rows also have {seat, joined, mine}. */
export function fromServer(x) {
  if (!x || typeof x !== "object" || !Array.isArray(x.seats)) throw new LiveError("offline");
  const m = cleanMatch({ ...x, ...startFields(x.start ?? NaN), rows: x.seats });
  m.rows.forEach((r, i) => Object.assign(r, { seat: Number(x.seats[i].id), joined: num(x.seats[i].joined), mine: x.seats[i].mine === true }));
  return Object.assign(m, { id: String(x.id), rev: num(x.rev), owner: x.owner === true, expires: num(x.expires) });
}

export const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

const PREF = "vic3-overseer.live", KEEP = 40;
/** Matches this browser organizes or plays in: {id: {name, key?, token?, nick?, at}}. Kept in memory when storage refuses. */
export function createMemory(storage) {
  let all = {};
  try {
    const x = JSON.parse(storage?.getItem(PREF) ?? "{}");
    if (x && typeof x === "object" && !Array.isArray(x)) all = x;
  } catch { /* start empty */ }
  const save = () => {
    const ids = Object.keys(all).sort((a, b) => (all[b].at ?? 0) - (all[a].at ?? 0));
    for (const id of ids.slice(KEEP)) if (!all[id].key) delete all[id]; // a key is the only way to edit: never dropped
    try { storage?.setItem(PREF, JSON.stringify(all)); return !!storage; } catch { return false; }
  };
  return {
    get: (id) => (Object.hasOwn(all, id) ? all[id] : {}),
    /** → false when it will be forgotten with this visit. */
    set: (id, patch) => { all[id] = { ...(Object.hasOwn(all, id) ? all[id] : {}), ...patch, at: Date.now() }; return save(); },
    forget: (id) => { delete all[id]; save(); },
    /** Newest first: matches organized or joined here. */
    list: () => Object.entries(all).filter(([, x]) => x.key || x.joined).sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0)).map(([id, x]) => ({ id, name: x.name ?? "", owner: !!x.key })),
  };
}
