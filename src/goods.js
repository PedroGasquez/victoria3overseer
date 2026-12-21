// Market goods as rows: price, change and distance from the base price. Pure.
import { has } from "./format.js";

/** From this far above / below the base price a good counts as expensive / cheap (our own choice). */
export const PRICE_LIMIT = 0.25;

const share = (a, b) => (has(a) && has(b) && b !== 0 ? a / b - 1 : null);

/** → [{id, name, price, change, base, vsBase}]; change and vsBase are shares, null when unknown. */
export function goodsRows(model, names) {
  const C = model.country ?? {};
  return Object.entries(C.prices ?? {}).filter(([, v]) => has(v)).map(([k, price]) => {
    const id = Number(k), base = names.goodBase(id);
    return { id, name: names.good(id), price, change: share(price, C.prevPrices?.[k]), base, vsBase: share(price, base) };
  });
}

const plain = (s) => String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const SORTS = { name: 1, price: -1, change: -1, vsBase: -1 }; // first direction of each column

/**
 * Filtered and sorted copy. opts: {sort: a SORTS key | "moved" (biggest change either way),
 * dir: 1|-1, filter: "all"|"expensive"|"cheap", q}. Unknown values always go last.
 */
export function pickGoods(rows, { sort = "moved", dir = -1, filter = "all", q = "" } = {}) {
  const want = plain(q.trim());
  const out = rows.filter((g) => (!want || plain(g.name).includes(want))
    && (filter !== "expensive" || (g.vsBase !== null && g.vsBase >= PRICE_LIMIT))
    && (filter !== "cheap" || (g.vsBase !== null && g.vsBase <= -PRICE_LIMIT)));
  const val = (g) => (sort === "moved" ? (g.change === null ? null : Math.abs(g.change)) : g[sort]);
  return out.sort((a, b) => {
    const x = val(a), y = val(b);
    if (x === null || y === null) return (x === null) - (y === null) || a.id - b.id;
    return dir * (sort === "name" ? x.localeCompare(y) : x - y) || a.id - b.id;
  });
}

/** The n goods most out of line: furthest from the base price, else (no base known) most changed. */
export function notableGoods(rows, n = 10) {
  const byBase = rows.some((g) => g.vsBase !== null);
  const key = byBase ? "vsBase" : "change";
  return { byBase, goods: rows.filter((g) => g[key] !== null).sort((a, b) => Math.abs(b[key]) - Math.abs(a[key])).slice(0, n) };
}
