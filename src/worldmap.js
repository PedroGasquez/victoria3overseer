// Which shape of the 1836 map each seat of a live match paints, and in which colour. Pure.
import { COUNTRIES } from "./match.js";
import { PT } from "./i18n/pt.js";

/** Player colours, by the seat's place in the list; from the 17th on they repeat. */
export const COLORS = ["#c43c2f", "#2f6fb3", "#e0a526", "#4c8c4a", "#8455a3", "#e07b39", "#2a9d98", "#d06a95", "#7a5a3a", "#93ad3a", "#5a5fb8", "#a8324f", "#5fa8d3", "#b98a5a", "#3f6b57", "#b59ad6"];

const plain = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
const ALIAS = {
  "Great Britain": ["UK", "United Kingdom", "Britain", "England", "Reino Unido", "Inglaterra"], "Great Qing": ["Qing", "China"],
  "United States": ["USA", "US", "United States of America", "America", "EUA", "Estados Unidos da América"], "Ottoman Empire": ["Ottomans", "Ottoman", "Turkey", "Otomanos", "Turquia"],
  Netherlands: ["Holland", "The Netherlands", "Holanda"], "Sardinia-Piedmont": ["Sardinia", "Piedmont", "Sardenha", "Piemonte"], Russia: ["Russian Empire", "Império Russo"],
  Austria: ["Austrian Empire", "Império Austríaco"], Persia: ["Iran", "Irã"], Siam: ["Thailand", "Tailândia"],
};
const KEYS = new Map(COUNTRIES.flatMap((c) => [c, PT[c], ...(ALIAS[c] ?? [])].map((n) => [plain(n), c])));

/** A country as typed, in either language → its name in COUNTRIES, or null when the map does not have it. */
export const mapKey = (name) => KEYS.get(plain(name)) ?? null;

/** rows → {seats: {key: {row, color}}, missing: [names not on the map]}. A repeated country shows the row with a player. */
export function mapSeats(rows) {
  const seats = {}, missing = [];
  rows.forEach((row, i) => {
    const k = mapKey(row.country);
    if (!k) { if (row.country.trim()) missing.push(row.country.trim()); return; }
    if (!seats[k] || (!seats[k].row.player && row.player)) seats[k] = { row, color: COLORS[i % COLORS.length] };
  });
  return { seats, missing };
}
