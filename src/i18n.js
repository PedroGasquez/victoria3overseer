// Interface language. English text is the key: t("Weekly balance") looks it up in
// the chosen language's dictionary and falls back to English. Pure (no DOM).
import { PT } from "./i18n/pt.js";

export const LANGS = { en: { label: "English", html: "en", locale: "en", dict: {} }, pt: { label: "Português", html: "pt-BR", locale: "pt-BR", dict: PT } };
export const LANG_KEY = "vic3-overseer.lang";

let lang = "en";
const listeners = [];
export const getLang = () => lang;
export const locale = () => LANGS[lang].locale;

export function setLang(l) {
  lang = LANGS[l] ? l : "en";
  listeners.forEach((f) => f());
}
/** Run now and after every language change (for texts kept in module variables). */
export function onLang(f) { listeners.push(f); f(); }

/** Remembered language, else the browser's first supported one, else English. */
export function pickLang(remembered, preferred = []) {
  if (Object.hasOwn(LANGS, remembered ?? "")) return remembered;
  for (const p of preferred) {
    const l = String(p).toLowerCase().split("-")[0];
    if (Object.hasOwn(LANGS, l)) return l;
  }
  return "en";
}

/** Translate, then fill {name} placeholders. Values go in as they are: escape them first in HTML. */
export function t(s, vars) {
  const d = LANGS[lang].dict;
  const out = Object.hasOwn(d, s) ? d[s] : s;
  return vars ? out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : out;
}
/** Singular or plural text by n; {n} is filled with `shown` (default n). */
export const tn = (one, many, n, vars = {}) => t(n === 1 ? one : many, { n, ...vars });
/** Marks a text kept in a constant, to be passed to t() later. */
export const msg = (s) => s;

/** innerHTML as a dictionary key: one-line, with plain quotes. */
export const htmlKey = (s) => String(s).replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
