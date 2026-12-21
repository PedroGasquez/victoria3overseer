// What the map shows: per-state values from the Model only, colours, legend data.
import { msg, t } from "../i18n.js";
// Pure (no DOM). A value missing from the save is null, never a made-up number.

const has = (x) => typeof x === "number" && Number.isFinite(x);
const pctOf = (a, b) => (has(a) && has(b) && b > 0 ? (a / b) * 100 : null);
// Population, or null when the save has no pop counts for the state (never a made-up 0).
const pop = (s) => {
  const v = [s.lower, s.middle, s.upper].filter(has);
  return v.length ? v.reduce((a, b) => a + b, 0) : null;
};

/** ramp: "bad" yellow → deep red; "neutral" light → deep blue; "owner" categorical. */
export const METRICS = [
  { key: "pop", label: msg("Population"), unit: msg("pops"), ramp: "neutral" },
  { key: "radicals", label: msg("Radicals"), unit: msg("% of population"), ramp: "bad" },
  { key: "loyalists", label: msg("Loyalists"), unit: msg("% of population"), ramp: "neutral" },
  { key: "unemployed", label: msg("Unemployed"), unit: "%", ramp: "bad" },
  { key: "infra", label: msg("Infrastructure use"), unit: msg("% of infrastructure"), ramp: "neutral" },
  { key: "levels", label: msg("Building levels"), unit: msg("levels"), ramp: "neutral" },
  { key: "owner", label: msg("Owner (political)"), unit: "", ramp: "owner" },
];
export const metric = (key) => METRICS.find((m) => m.key === key) ?? METRICS[0];

/**
 * One of the shown country's states → {value, basis?} for the metric, or null (not in save).
 * Unemployed is a % of the wage workforce when the save has a salaried workforce for
 * the state — the save counts the unemployed apart from it, so the base is
 * salaried + unemployed (never above 100%) — else of the population; basis says which.
 */
export function stateValue(model, s, key) {
  const p = pop(s);
  switch (key) {
    case "pop": return wrap(p);
    case "radicals": return wrap(pctOf(s.radicals, p));
    case "loyalists": return wrap(pctOf(s.loyalists, p));
    case "unemployed": {
      const v = has(s.salaried) && s.salaried > 0 && has(s.unemployed) ? pctOf(s.unemployed, s.salaried + s.unemployed) : null;
      if (v !== null) return { value: v, basis: msg("salaried workforce") };
      const q = pctOf(s.unemployed, p);
      return q === null ? null : { value: q, basis: msg("population") };
    }
    case "infra": return wrap(pctOf(s.infraUse, s.infra));
    case "levels": {
      // building_manager is required (parseSave fails without it): no buildings is a real 0.
      // Only buildings whose levels are all absent are "not in save".
      if (!Array.isArray(model.buildings)) return null;
      const bl = model.buildings.filter((b) => b.state === s.id);
      if (!bl.length) return { value: 0 };
      const lv = bl.map((b) => b.levels).filter(has);
      return lv.length ? { value: lv.reduce((a, b) => a + b, 0) } : null;
    }
    default: return null;
  }
}
const wrap = (v) => (v === null ? null : { value: v });

/** Countries owning states in each region: Map<region, Set<countryId>>. */
function ownersByRegion(model) {
  const out = new Map();
  for (const { region, country } of model.allStates ?? []) {
    if (!out.has(region)) out.set(region, new Set());
    out.get(region).add(country);
  }
  return out;
}

/** For the shown country's regions: how many OTHER countries hold a state there. */
export function splitCounts(model) {
  const owners = ownersByRegion(model);
  const out = new Map();
  for (const s of model.states ?? []) {
    const o = owners.get(s.region);
    const others = o ? [...o].filter((c) => c !== model.playerId).length : 0;
    if (others) out.set(s.region, others);
  }
  return out;
}

export const PLAYER_COLOUR = [184, 18, 27]; // the page's --c1
// Muted, distinct colours for the other player countries (cycled).
const MUTED = [
  [92, 124, 158], [122, 140, 82], [176, 134, 84], [132, 104, 150], [86, 146, 138], [160, 102, 112],
  [150, 140, 86], [100, 112, 140], [168, 120, 70], [112, 150, 110], [140, 92, 130], [90, 132, 170],
];

/** countryId → [r,g,b]: the shown country strong, other player countries muted; everyone else absent. */
export function ownerColours(model) {
  const out = new Map([[model.playerId, PLAYER_COLOUR]]);
  let i = 0;
  for (const p of model.players ?? []) {
    if (out.has(p.country)) continue;
    out.set(p.country, MUTED[i++ % MUTED.length]);
  }
  return out;
}

export const LAND = [233, 224, 200]; // plain land (other countries)
export const SEA = [190, 207, 210];
export const CLASSES = 6;
/** Sequential 6-class ramps (YlOrRd-like / green → blue): the lowest class stays clear of land and sea. */
export const PALETTES = {
  bad: [[255, 237, 160], [254, 204, 92], [253, 154, 58], [240, 89, 40], [205, 30, 30], [160, 0, 38]],
  neutral: [[190, 230, 170], [130, 205, 175], [80, 175, 195], [45, 135, 190], [25, 95, 170], [8, 48, 128]],
};

/**
 * Quantile classes over values: bounds[j] = the lowest value of class j (at most k
 * classes; equal values never straddle two classes, so ties merge classes).
 * @returns {{bounds: number[], classOf(v): number}}
 */
export function quantileClasses(values, k = CLASSES) {
  const v = [...values].sort((a, b) => a - b);
  // Each class takes an equal share of what is left; equal values stay in one class,
  // so a heavy tie (e.g. many zeros) cannot swallow the larger values after it.
  const bounds = [];
  let i = 0;
  while (i < v.length && bounds.length < k) {
    bounds.push(v[i]);
    let j = Math.min(v.length, i + Math.ceil((v.length - i) / (k - bounds.length + 1)));
    while (j < v.length && v[j] === v[j - 1]) j++;
    i = j;
  }
  const classOf = (x) => {
    let j = 0;
    while (j + 1 < bounds.length && x >= bounds[j + 1]) j++;
    return j;
  };
  return { bounds, classOf };
}
/** Palette colour for class j of m: spread over the whole ramp (lightest and darkest always used). */
const classColour = (ramp, j, m) => PALETTES[ramp][m <= 1 ? 3 : Math.round((j * (CLASSES - 1)) / (m - 1))];
export const css = (c) => `rgb(${c.join(",")})`;

/**
 * Colours per raster region for one metric.
 * @param names raster region index → region key (names[0] = null)
 * @returns {{fills: ([r,g,b]|null)[], marks: Uint8Array, info: Map<region, {stateId, value, basis, split, owners}>,
 *   legend: {metric, min, max, note, classes?: [{colour, lo, hi, n}], owners?: [{id, colour}]}}}
 *   marks: bit 1 hatched (region shared with other countries), bit 2 dotted (value not in save).
 */
export function regionFills(names, model, key) {
  const m = metric(key);
  const n = names.length;
  const fills = new Array(n).fill(null);
  const marks = new Uint8Array(n);
  const owners = ownersByRegion(model);
  const splits = splitCounts(model);
  const info = new Map();
  const index = new Map(names.map((r, k) => [r, k]));
  const legend = { metric: m, min: null, max: null, note: "" };

  if (m.ramp === "owner") {
    const colours = ownerColours(model);
    for (const [region, set] of owners) {
      const k = index.get(region);
      const ids = [...set];
      const pick = ids.includes(model.playerId) ? model.playerId : ids.find((c) => colours.has(c));
      info.set(region, { owners: ids, split: ids.length - 1 });
      if (k === undefined || pick === undefined) continue;
      fills[k] = colours.get(pick);
      if (ids.length > 1) marks[k] |= 1;
    }
    const present = new Set((model.allStates ?? []).map((x) => x.country));
    legend.owners = [...colours].filter(([id]) => present.has(id) || id === model.playerId).map(([id, colour]) => ({ id, colour }));
    legend.note = t("Your country strong, other player countries muted, everyone else plain land.");
    return { fills, marks, info, legend };
  }

  const vals = [];
  const bases = new Set();
  for (const s of model.states ?? []) {
    const v = stateValue(model, s, m.key);
    const split = splits.get(s.region) ?? 0;
    info.set(s.region, { stateId: s.id, value: v?.value ?? null, basis: v?.basis ?? null, split, owners: [...(owners.get(s.region) ?? [])] });
    if (v) { vals.push(v.value); if (v.basis) bases.add(v.basis); }
  }
  for (const [region, set] of owners) if (!info.has(region)) info.set(region, { owners: [...set], split: set.size - 1 });
  if (vals.length) {
    legend.min = Math.min(...vals);
    legend.max = Math.max(...vals);
  }
  const q = quantileClasses(vals);
  const m2 = q.bounds.length;
  legend.classes = q.bounds.map((lo, j) => ({ colour: classColour(m.ramp, j, m2), lo: null, hi: null, n: 0 }));
  for (const s of model.states ?? []) {
    const k = index.get(s.region);
    const it = info.get(s.region);
    if (it.value !== null) {
      const c = legend.classes[q.classOf(it.value)];
      c.lo = c.lo === null ? it.value : Math.min(c.lo, it.value);
      c.hi = c.hi === null ? it.value : Math.max(c.hi, it.value);
      c.n++;
      it.cls = q.classOf(it.value);
    }
    if (k === undefined) continue;
    if (it.value === null) marks[k] |= 2;
    else fills[k] = legend.classes[it.cls].colour;
    if (it.split) marks[k] |= 1;
  }
  if (m.key === "unemployed") {
    legend.note = bases.size > 1
      ? t("Unemployed as % of the salaried workforce plus the unemployed (the save counts them apart); % of population where the save has no salaried workforce for the state.")
      : bases.has("population") ? t("% of population (the save has no salaried workforce for these states).") : t("Unemployed as % of the salaried workforce plus the unemployed (the save counts them apart).");
  }
  return { fills, marks, info, legend };
}
