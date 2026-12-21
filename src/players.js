import { t } from "./i18n.js";
// Multiplayer saves: which player country to show, and the remembered choice.
// Pure (storage is passed in) so it can be tested without a browser.

export const COUNTRY_KEY = "vic3-overseer.country";

/** Remembered tag, or null (storage missing or refusing, e.g. in a sandboxed frame). */
export function readPref(storage) {
  try {
    return storage?.getItem(COUNTRY_KEY) || null;
  } catch {
    return null;
  }
}

/** Remember a tag; false when the storage refuses. */
export function writePref(storage, tag) {
  try {
    if (!storage) return false;
    storage.setItem(COUNTRY_KEY, tag);
    return true;
  } catch {
    return false;
  }
}

/** The Model to show: the preferred tag's when it is a player country, else the parser's default. */
export function chooseModel(result, tag) {
  const models = result?.models;
  if (tag && models) {
    const p = (result.model?.players ?? []).find((x) => x.tag === tag && models[x.country]);
    if (p) return models[p.country];
  }
  return result.model;
}

/** Options for the "Country:" select; [] when there is only one player country. */
export function playerOptions(model, names) {
  const players = model?.players ?? [];
  if (players.length < 2) return [];
  return players.map((p) => {
    const name = p.tag ? names.country(p.tag) : null;
    const base = p.tag ? (name && name !== p.tag ? `${p.tag} · ${name}` : p.tag) : `#${p.country}`;
    return { id: p.country, label: base + (p.user ? ` (${p.user})` : ""), selected: p.country === model.playerId };
  });
}

/** Header note for the model's warnings ("" when none). */
export const warningText = (model) => {
  const m = model?.tableMismatch;
  if (!m) return (model?.warnings ?? []).join(" ");
  return t("Binary save from game version {save}; the code table is for {table} — some values may be missing.",
    { save: m.save ?? t("unknown"), table: m.table ?? t("an unknown version") });
};

/**
 * meta_data as it applies to the shown country. In multiplayer saves meta
 * (name, flag, rank) describes one country, the save's owner; for the other
 * player countries only date and version apply, and the name comes from the tag.
 */
export function shownMeta(model, names) {
  const meta = model?.meta ?? {};
  const own = model?.metaCountry === undefined || (model.players?.length ?? 0) <= 1 || model.metaCountry === model.playerId;
  if (own) return meta;
  const tag = model.tags?.[model.playerId];
  return { date: meta.date, version: meta.version, name: tag ? names.country(tag) : null };
}
