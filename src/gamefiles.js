// Parsers for optional game-folder files, and the Names lookup used by the views.
import { tidy } from "./names.js";
import { t } from "./i18n.js";

const LINE = /^\s*([^\s:#"]+):\d*\s*"(.*)"\s*(?:#.*)?$/;

function clean(s) {
  return s
    .replace(/\[[^\]]*\]/g, "")
    .replace(/#!/g, "")
    .replace(/#[^\s#]+\s/g, "")
    .replace(/\\"/g, '"');
}

/** Paradox yml -> {key: value}. Later definitions override earlier ones. */
export function parseLocalisation(text) {
  const raw = {};
  for (const line of String(text).replace(/^﻿/, "").split(/\r?\n/)) {
    if (/^\s*#/.test(line)) continue;
    const m = LINE.exec(line);
    if (m) raw[m[1]] = m[2];
  }
  const sub = (s, depth) =>
    s.replace(/\$([^$\s]+)\$/g, (_, k) =>
      k in raw && depth < 5 ? sub(raw[k], depth + 1) : "");
  const out = {};
  for (const k of Object.keys(raw)) out[k] = clean(sub(raw[k], 0));
  return out;
}

/**
 * Several yml texts (in sorted path order) -> one {key: value} map. The raw
 * maps are merged first (later files win), then $KEY$ references resolve
 * against the merged map, so a reference may point into another file.
 */
export function mergeLocalisation(texts) {
  return parseLocalisation(texts.map((t) => String(t).replace(/^\uFEFF/, "")).join("\n"));
}

/** Clausewitz goods file -> [{key, cost}] in definition order. */
export function parseGoods(text) {
  const src = String(text).replace(/^﻿/, "");
  const goods = [];
  let depth = 0, i = 0, cur = null, tok = "", prev = "";
  const n = src.length;
  const flush = () => { if (tok) { prev = tok; tok = ""; } };
  // At depth 1 inside a block, track "cost = N".
  let line1 = [];
  while (i < n) {
    const c = src[i];
    if (c === "#") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === '"') {
      flush();
      let j = i + 1;
      while (j < n && src[j] !== '"') j++;
      if (depth === 1) line1.push(src.slice(i, j + 1));
      i = j + 1; continue;
    }
    if (c === "{") {
      flush();
      if (depth === 0) {
        const m = line1.filter((t) => t !== "=");
        const key = m[m.length - 1];
        cur = { key, cost: null };
        goods.push(cur);
      }
      depth++; line1 = []; i++; continue;
    }
    if (c === "}") {
      const had = tok;
      flush();
      if (had) line1.push(had);
      if (depth === 1 && cur && line1[0] === "cost" && line1[1] === "=" && /^-?\d+(?:\.\d+)?$/.test(line1[2] ?? "")) cur.cost = Number(line1[2]);
      depth = Math.max(0, depth - 1);
      if (depth === 0) { cur = null; }
      line1 = []; i++; continue;
    }
    if (/\s/.test(c) || c === "=") {
      const had = tok;
      flush();
      if (had) line1.push(had);
      if (c === "=") line1.push("=");
      if (c === "\n") {
        if (depth === 1 && cur && line1[0] === "cost" && line1[1] === "=" && /^-?\d+(?:\.\d+)?$/.test(line1[2] ?? "")) {
          cur.cost = Number(line1[2]);
        }
        if (depth === 1) line1 = [];
        else if (depth === 0) { /* keep key tokens across newlines before "{" */ }
      }
      i++; continue;
    }
    tok += c; i++;
  }
  const had = tok; flush();
  if (had) line1.push(had);
  if (depth === 1 && cur && line1[0] === "cost" && line1[1] === "=" && /^-?\d+(?:\.\d+)?$/.test(line1[2] ?? "")) cur.cost = Number(line1[2]);
  return goods;
}

export const parseGoodsOrder = (text) => parseGoods(text).map((g) => g.key);

export class Names {
  constructor(loc = {}, goods = []) {
    this.loc = loc;
    this.goods = goods;
  }
  key(k) { return this.loc[k] ?? tidy(k); }
  country(tag) { return this.loc[tag] ?? tag; }
  state(region) { return this.loc[region] ?? tidy(region); }
  good(idx) {
    const g = this.goods[idx];
    return g ? this.key(g.key) : `${t("Good")} #${idx}`;
  }
  goodBase(idx) { return this.goods[idx]?.cost ?? null; }
}
