// game/map_data/state_regions/*.txt → which province colours make up each region.
// Pure (no DOM): `STATE_X = { id = N … provinces = { "x3F1E38" "x4713EE" … } … }`.

/** Tokens of a Clausewitz text: words, quoted strings (quotes dropped), "=", "{", "}". Comments skipped. */
function* tokens(text) {
  const s = String(text).replace(/^﻿/, "");
  const n = s.length;
  let i = 0;
  while (i < n) {
    const c = s[i];
    if (c === "#") { while (i < n && s[i] !== "\n") i++; continue; }
    if (c === " " || c === "\t" || c === "\r" || c === "\n") { i++; continue; }
    if (c === "{" || c === "}" || c === "=") { yield c; i++; continue; }
    if (c === '"') {
      let j = i + 1;
      while (j < n && s[j] !== '"' && s[j] !== "\n") j++;
      yield s.slice(i + 1, j);
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < n && !/[\s{}=#"]/.test(s[j])) j++;
    yield s.slice(i, j);
    i = j;
  }
}

const COLOUR = /^x([0-9A-Fa-f]{6})$/;

/**
 * One state_regions file → {STATE_X: [0xRRGGBB, …]} in file order. Only the
 * `provinces = { … }` list directly inside each top-level block counts (not
 * city/port/… or nested blocks).
 */
export function parseStateRegions(text) {
  const out = {};
  let depth = 0, prev = "", prev2 = "", region = null, inProv = false;
  for (const t of tokens(text)) {
    if (t === "{") {
      if (depth === 0 && prev === "=" && prev2) { region = prev2; out[region] ??= []; }
      if (depth === 1 && region && prev === "=" && prev2 === "provinces") inProv = true;
      depth++;
    } else if (t === "}") {
      depth = Math.max(0, depth - 1);
      if (depth <= 1) inProv = false;
      if (depth === 0) region = null;
    } else if (inProv && depth === 2) {
      const m = COLOUR.exec(t);
      if (m) out[region].push(parseInt(m[1], 16));
    }
    prev2 = prev;
    prev = t;
  }
  return out;
}

/** Every province colour of a seas file (99_seas.txt). */
export const seaColours = (text) => Object.values(parseStateRegions(text)).flat();

const isSeaFile = (path) => /seas\.txt$/i.test(String(path));

/**
 * All state_regions files → the colour lookup for the raster.
 * Land regions are numbered 1..n in sorted-path, then file, order; sea provinces → -1.
 * @param files [{path, text}]
 * @returns {{names: (string|null)[], lut: Map<number, number>, seas: number}}
 *   names[k] is region k's key (names[0] = null: unknown land); seas: sea files read.
 */
export function regionTable(files) {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const names = [null];
  const lut = new Map();
  let seas = 0;
  for (const f of sorted) {
    if (isSeaFile(f.path)) {
      seas++;
      for (const c of seaColours(f.text)) lut.set(c, -1);
      continue;
    }
    for (const [region, cols] of Object.entries(parseStateRegions(f.text))) {
      const k = names.length;
      names.push(region);
      for (const c of cols) if (!lut.has(c)) lut.set(c, k);
    }
  }
  return { names, lut, seas };
}
