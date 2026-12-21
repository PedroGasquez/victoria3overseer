// Number/date formatting shared by alerts, brief and views.
// A missing value (null/undefined/NaN) is never turned into a number.
import { gameDate } from "./extract.js";
import { t, msg, onLang, locale, getLang } from "./i18n.js";

// Both follow the language (live bindings).
export let NOT_IN_SAVE, WEEKLY_NOTE;
export { gameDate };

const isNum = (x) => typeof x === "number" && !Number.isNaN(x);
export const has = isNum;

const SUFFIX = { en: ["B", "M", "k"], pt: [" bi", " mi", " mil"] };
/** Fixed decimals with the language's decimal mark, no thousands separator. */
export const fixed = (x, d) => (getLang() === "en" ? x.toFixed(d) : x.toFixed(d).replace(".", ","));

export function fmt(x, d = 0) {
  if (!isNum(x)) return NOT_IN_SAVE;
  const a = Math.abs(x), [B, M, K] = SUFFIX[getLang()];
  if (a >= 1e9) return fixed(x / 1e9, 2) + B;
  if (a >= 1e6) return fixed(x / 1e6, a >= 1e8 ? 0 : 2) + M;
  if (a >= 1e4) return fixed(x / 1e3, 1) + K;
  return x.toLocaleString(locale(), { maximumFractionDigits: d });
}

export const pct = (x) => (isNum(x) ? fixed(x * 100, 1) + "%" : NOT_IN_SAVE);
/** Amount with its sign: "+1.2k", "-3", "0". */
export const signed = (x, d = 0) => (isNum(x) ? (x > 0 ? "+" : "") + fmt(x, d) : NOT_IN_SAVE);

/** Sum of numeric entries; null when the list has none (so a gap is not 0). */
export function sumOrNull(a) {
  const v = (a ?? []).filter(isNum);
  return v.length ? v.reduce((s, x) => s + x, 0) : null;
}

export const MONTHS = [msg("Jan"), msg("Feb"), msg("Mar"), msg("Apr"), msg("May"), msg("Jun"), msg("Jul"), msg("Aug"), msg("Sep"), msg("Oct"), msg("Nov"), msg("Dec")];

/** "Y.M.D" → "27 Dec 1857"; null stays null. */
export function dateLabel(d) {
  const m = /^(-?\d+)\.(\d+)\.(\d+)$/.exec(d ?? "");
  if (!m || +m[2] < 1 || +m[2] > 12) return null;
  return `${+m[3]} ${t(MONTHS[+m[2] - 1])} ${m[1]}`;
}

/**
 * The save's weekly income and expense arrays are unlabelled positional entries
 * (the same value can sit in both, likely a pass-through), so their sums say so.
 */
onLang(() => {
  NOT_IN_SAVE = t("not in save");
  WEEKLY_NOTE = t("sums of the save's weekly income/expense entries; may include pass-through items");
});
