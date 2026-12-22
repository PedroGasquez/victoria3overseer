// The map of a live match: each country in the colour of the player who picked it.
import { t, esc } from "./common.js";
import { statusText } from "../match.js";
import { mapSeats } from "../worldmap.js";
import MAP from "../map/world1836.json" with { type: "json" };

const NS = "http://www.w3.org/2000/svg";
const BLANK = "#fffdf4";
const BOXES = { world: [0, 60, 2000, 870], europe: [815, 205, 560, 245], americas: [225, 240, 530, 590], asia: [1160, 260, 560, 380] };
const el = (name, attrs, text) => {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text) e.textContent = text;
  return e;
};
const stripes = (c) => `repeating-linear-gradient(45deg,${c} 0 4px,${BLANK} 4px 8px)`;

/** The small square with the player's colour that goes in the list; "" when the country is not on the map. */
export function swatch(seats, row) {
  const s = Object.values(seats).find((x) => x.row === row);
  return s ? `<i class="sw" style="background:${!row.player ? BLANK : row.sure ? s.color : stripes(s.color)}"></i>` : "";
}

export function renderWorldMap() {
  const zone = (k, name) => `<button class="chip" type="button" data-zone="${k}">${name}</button>`;
  return `<section class="card wmap" data-wmap><h3>${t("Map")}</h3>
    <div class="zones">${zone("world", t("World"))}${zone("europe", t("Europe"))}${zone("americas", t("Americas"))}${zone("asia", t("Asia"))}</div>
    <svg role="img" aria-label="${esc(t("Map of the match's countries. The list has the same information."))}"></svg>
    <div class="wact" data-wact></div>
    <p class="wkey"><span><i class="sw" style="background:#c43c2f"></i>${t("player's colour")}</span><span><i class="sw" style="background:${stripes("#c43c2f")}"></i>${t("maybe")}</span><span><i class="sw" style="background:${BLANK}"></i>${t("free")}</span><span><i class="sw" style="background:#c9bfa8"></i>${t("not in the match")}</span></p>
    <p class="note" data-wmissing hidden></p>
    <p class="note">${t("Approximate borders of 1836, main territories only: colonies and subjects are grey. Shapes made with Natural Earth.")}</p></section>`;
}

/** root: the live page. → {update(m)}. The buttons it draws use the page's own data-op handlers. */
export function bindWorldMap(root) {
  const box = root.querySelector("[data-wmap]"), svg = box.querySelector("svg"), act = box.querySelector("[data-wact]");
  let m = null, seats = {}, selected = null, zone = innerWidth < 700 ? "europe" : "world", drawn = "";
  const defs = el("defs", {}), shapes = el("g", {}), labels = el("g", {}), path = {};
  svg.append(defs, el("path", { class: "land", d: MAP.rest }), shapes, labels);
  for (const k in MAP.c) {
    path[k] = el("path", { d: MAP.c[k].d, "data-country": k });
    shapes.append(path[k]);
  }

  /** Fit the zone in the drawing, then put the names that have room. */
  function frame() {
    const w = svg.clientWidth, h = svg.clientHeight;
    if (!w || !h || !m) return;
    let [x, y, a, b] = BOXES[zone];
    if (a / b < w / h) { x -= (b * w / h - a) / 2; a = b * w / h; } else { y -= (a * h / w - b) / 2; b = a * h / w; }
    svg.setAttribute("viewBox", [x, y, a, b].map((n) => n.toFixed(1)).join(" "));
    const s = a / w, used = [];
    for (const p of defs.children) p.setAttribute("patternTransform", `rotate(45) scale(${s.toFixed(3)})`);
    labels.replaceChildren();
    const order = Object.keys(seats).sort((p, q) => !!seats[q].row.player - !!seats[p].row.player || MAP.c[q].r - MAP.c[p].r);
    for (const k of order) {
      const c = MAP.c[k], who = seats[k].row.player, size = (who ? 14 : 12) * s, text = who.length > 14 ? who.slice(0, 13) + "…" : who || t(k);
      const tw = text.length * size * 0.56;
      if (tw > c.r * (who ? 5.5 : 3.6) || size > c.r * (who ? 3 : 2)) continue;
      const r = [c.x - tw / 2, c.y - size / 2, c.x + tw / 2, c.y + size / 2];
      if (used.some((u) => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) continue;
      used.push(r);
      labels.append(el("text", { x: c.x, y: c.y, style: `font-size:${size.toFixed(2)}px`, "stroke-width": 3.5 * s, class: who ? "who" : "" }, text));
    }
  }

  function paint() {
    defs.replaceChildren();
    for (const k in path) {
      const s = seats[k], on = s || m.owner;
      path[k].setAttribute("class", `ct${on ? " on" : ""}${!s ? "" : s.row.player ? " got" : " free"}${s?.row.mine ? " mine" : ""}${k === selected ? " sel" : ""}`);
      let fill = "";
      if (s?.row.player) {
        fill = s.color;
        if (!s.row.sure) {
          const id = "wm-" + k.replace(/\W/g, ""), p = el("pattern", { id, patternUnits: "userSpaceOnUse", width: 8, height: 8 });
          p.append(el("rect", { width: 8, height: 8, fill: BLANK }), el("rect", { width: 4.5, height: 8, fill: s.color }));
          defs.append(p);
          fill = `url(#${id})`;
        }
      }
      path[k].style.fill = fill;
    }
    if (selected) shapes.append(path[selected]); // its outline over the neighbours'
    for (const b of box.querySelectorAll("[data-zone]")) b.setAttribute("aria-pressed", b.dataset.zone === zone);
    frame();
  }

  function talk() {
    const mine = m.rows.find((r) => r.mine), row = selected && seats[selected]?.row, name = selected && t(selected);
    const say = (text, button = "") => `<p>${esc(text)}</p>${button}`;
    const op = (what, label, main) => `<button class="btn${main ? "" : " alt"}" type="button" data-op="${what}"${row ? ` data-seat="${row.seat}"` : ` data-country="${esc(selected)}"`}>${esc(label)}</button>`;
    let html;
    if (selected && !row && m.owner) html = say(t("{country} is not in the match.", { country: name }), op("addfrommap", t("Add country")));
    else if (!row) html = say(m.owner ? t("Click a country to add it or to change it.") : mine ? t("You already have a country in this match.") : t("Click a light country to pick it."));
    else if (row.mine) html = say(t("{name}, you play {country}.", { name: row.player, country: name }));
    else if (row.player) html = say(`${name}: ${row.player} (${statusText(row)})`, m.owner ? op("free", t("Take out")) : "");
    else if (m.owner) html = say(`${name}: ${statusText(row)}`, op("remove", t("Remove country")));
    else if (mine) html = say(t("{country} is free. Leave {mine} first to pick it.", { country: name, mine: mine.country }));
    else html = say(t("{country} is free.", { country: name }), op("take", t("Pick {country}", { country: name }), true));
    if (html !== drawn) {
      const focus = act.contains(document.activeElement);
      act.innerHTML = drawn = html;
      if (focus) act.querySelector("button")?.focus();
    }
  }

  function update(next) {
    m = next;
    const r = mapSeats(m.rows);
    seats = r.seats;
    if (selected && !seats[selected] && !m.owner) selected = null;
    const miss = box.querySelector("[data-wmissing]");
    miss.hidden = !r.missing.length;
    miss.textContent = r.missing.length ? t("Not on the map, only in the list: {list}.", { list: r.missing.join(", ") }) : "";
    drawn = ""; // a button asking "Click again" goes back to its first text
    paint();
    talk();
    return seats;
  }
  svg.addEventListener("click", (e) => {
    const k = e.target.dataset?.country;
    selected = k && (seats[k] || m.owner) ? k : null;
    paint();
    drawn = "";
    talk();
  });
  box.querySelector(".zones").addEventListener("click", (e) => {
    const b = e.target.closest("[data-zone]");
    if (b) { zone = b.dataset.zone; paint(); }
  });
  new ResizeObserver(frame).observe(svg);
  return { update };
}
