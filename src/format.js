// Number/date formatting shared by alerts, brief and views.
// A missing value (null/undefined/NaN) is never turned into a number.
import { gameDate } from "./extract.js";

export const NOT_IN_SAVE = "not in save";
export { gameDate };

const isNum = (x) => typeof x === "number" && !Number.isNaN(x);
export const has = isNum;

export function fmt(x, d = 0) {
  if (!isNum(x)) return NOT_IN_SAVE;
  const a = Math.abs(x);
  if (a >= 1e9) return (x / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return (x / 1e6).toFixed(a >= 1e8 ? 0 : 2) + "M";
  if (a >= 1e4) return (x / 1e3).toFixed(1) + "k";
  return x.toLocaleString("en", { maximumFractionDigits: d });
}

export const pct = (x) => (isNum(x) ? (x * 100).toFixed(1) + "%" : NOT_IN_SAVE);

/** Sum of numeric entries; null when the list has none (so a gap is not 0). */
export function sumOrNull(a) {
  const v = (a ?? []).filter(isNum);
  return v.length ? v.reduce((s, x) => s + x, 0) : null;
}

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Y.M.D" → "27 Dec 1857"; null stays null. */
export function dateLabel(d) {
  const m = /^(-?\d+)\.(\d+)\.(\d+)$/.exec(d ?? "");
  if (!m || +m[2] < 1 || +m[2] > 12) return null;
  return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
}

/**
 * The save's weekly income and expense arrays are unlabelled positional entries
 * (the same value can sit in both, likely a pass-through), so their sums say so.
 */
export const WEEKLY_NOTE = "sums of the save's weekly income/expense entries; may include pass-through items";
