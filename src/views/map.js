// Map view: the shown country's states coloured by a metric, drawn from the
// player's own game files (map_data). The region raster comes from app state
// (ui.map, decoded once in a worker); this view only paints and handles input.
import { esc, fmt, fixed, t, tn, msg, NOT_IN_SAVE } from "./common.js";
import { METRICS, metric, regionFills, css, LAND, SEA } from "../map/metrics.js";
import { fitCluster, renderScreen, labelFits, rgba32, outlineMask } from "../map/raster.js";

export const STYLE = {
  sea: SEA, land: LAND,
  coast: [118, 134, 138], // land | sea: a little stronger than borders between foreign regions
  mineLine: [52, 40, 30], // around the shown country's states
  foreignLine: [204, 192, 166], // faint, between other regions
  hover: [20, 15, 10], hatch: [33, 26, 18], dot: [96, 84, 66],
  halo: "rgba(246,239,222,0.92)", ink: "#211a12",
};
const PACKED = Object.fromEntries(Object.entries(STYLE).filter(([, c]) => Array.isArray(c)).map(([k, c]) => [k, rgba32(c)]));
const LABEL_FONT = '"Libre Caslon Text", Georgia, serif';
const addFolder = () => t("Add your game folder (…\\Victoria 3\\game) to draw the map — the map is drawn from your own game files; nothing is uploaded.");
const buttons = () => `<div class="tools">
  <button class="btn alt" data-act="game" hidden>${esc(t("Add game folder"))}</button>
  <label class="btn alt" for="gamedir" data-act="gameinput" hidden title="${esc(t("Reads the Victoria 3 game folder in this browser. Nothing is uploaded, even if the browser's prompt says \"upload\"."))}">${esc(t("Choose folder (upload-free)"))}</label>
  <button class="btn" data-act="reconnect" hidden>${esc(t("Reconnect folders"))}</button>
  <button class="lnk" data-act="gamehelp" type="button">${esc(t("Where is my game folder?"))}</button>
</div>`;

const card = (title, sub, body) => `<div class="card"><h3>${title}<span>${sub}</span></h3>${body}</div>`;

/** Value with its unit: "10.0% of population", "1.23M pops", "5 levels". */
export function valueText(m, v, basis) {
  if (v === null || v === undefined) return NOT_IN_SAVE;
  if (m.key === "pop") return `${fmt(v)} ${t("pops")}`;
  if (m.key === "levels") return `${fmt(v)} ${t("levels")}`;
  const of = basis ?? (m.key === "infra" ? msg("infrastructure") : msg("population"));
  return t("{x}% of {of}", { x: fixed(v, 1), of: t(of) });
}

const countries = (ids, model, names) => {
  const list = ids.map((c) => (model.tags?.[c] ? names.country(model.tags[c]) : `#${c}`));
  return list.length > 3 ? `${list.slice(0, 3).join(", ")} ${t("+{n} more", { n: list.length - 3 })}` : list.join(", ");
};

/** Plain tooltip text (set with textContent) for a region under the pointer. */
export function tipText(f, region, names, model) {
  const name = names.state(region);
  const it = f.info.get(region);
  if (!it) return name;
  const m = f.legend.metric;
  const parts = [name];
  if (m.key === "owner") {
    parts.push(countries(it.owners, model, names));
    if (it.split) parts.push(t("shared by {n} countries; whole region shaded", { n: it.owners.length }));
    return parts.join(" · ");
  }
  if (it.stateId === undefined) {
    if (it.owners?.length) parts.push(countries(it.owners, model, names));
    return parts.join(" · ");
  }
  parts.push(`${t(m.label)} ${valueText(m, it.value, it.basis)}`);
  if (it.split) parts.push(tn("shared with {n} other country; whole region shaded", "shared with {n} other countries; whole region shaded", it.split));
  return parts.join(" · ");
}

/** Legend HTML: colour ramp with min/max in the metric's unit, or owner swatches; pattern keys. */
export function legendHtml(f, names, model) {
  const m = f.legend.metric;
  const sw = (c, label, cls = "") => `<span class="lk"><i class="sw ${cls}" style="background:${c}"></i>${esc(label)}</span>`;
  let main;
  if (m.ramp === "owner") {
    const own = f.legend.owners ?? [];
    main = own.slice(0, 8).map((o) => sw(css(o.colour), model.tags?.[o.id] ? names.country(model.tags[o.id]) : `#${o.id}`)).join("")
      + (own.length > 8 ? `<span class="lk">${esc(t("+{n} more players", { n: own.length - 8 }))}</span>` : "")
      + sw(css(STYLE.land), t("others"));
  } else if (f.legend.min === null) {
    main = `<span class="lk">${esc(t(m.label))}: ${NOT_IN_SAVE}</span>`;
  } else {
    const unit = m.key === "unemployed" ? t("% of {of}", { of: t(unitBasis(f)) }) : t(m.unit);
    main = `<span class="lk lunit">${esc(unit)}</span>` + f.legend.classes.filter((c) => c.n)
      .map((c) => sw(css(c.colour), rangeText(m, c.lo, c.hi))).join("");
  }
  return `${main}<span class="lk"><i class="sw hatch"></i>${esc(t("shared region"))}</span>${m.ramp === "owner" ? "" : `<span class="lk"><i class="sw dots"></i>${NOT_IN_SAVE}</span>`}`;
}
/** A class's value range, short: "0.4–2.1%", "0.00–0.04%", "1.2M–3.1M", "120". */
export function rangeText(m, lo, hi) {
  const count = m.key === "pop" || m.key === "levels";
  const d = !count && hi < 1 ? 2 : 1;
  const one = (v) => (count ? fmt(v) : fixed(v, d));
  const [a, b] = [one(lo), one(hi)];
  return (a === b ? a : `${a}–${b}`) + (count ? "" : "%");
}
// Legend unit for unemployment: the basis when all states share one, else plain "%".
function unitBasis(f) {
  if (f.legend.metric.key !== "unemployed") return undefined;
  const b = new Set([...f.info.values()].map((x) => x.basis).filter(Boolean));
  return b.size === 1 ? [...b][0] : msg("workforce or population");
}

export function render(model, names, ui = {}) {
  if (ui?.demo) return card(esc(t("Map")), esc(t("not in the example")), `<p style="margin:0">${esc(t("The map is drawn from your own game files, so the example campaign has none. Open one of your saves and add your game folder to see it."))}</p>`);
  const map = ui?.map ?? { status: "none" };
  if (map.status === "none") return card(esc(t("Map")), esc(t("needs your game files")), `<p class="big" style="margin:0">${esc(addFolder())}</p>${buttons()}`);
  if (map.status === "missing") {
    return card(esc(t("Map")), esc(t("map files not found")), `<p style="margin:0">${t("Your game folder was read for names, but these were not found, so the map cannot be drawn:")} ${map.missing.map((x) => `<code>game/${esc(x)}</code>`).join(", ")}. ${esc(addFolder())}</p>${buttons()}`);
  }
  if (map.status === "loading") return card(esc(t("Map")), esc(t("drawing")), `<p class="busy" style="margin:0">${esc(t("Drawing the map from your game files (provinces.png)…"))}</p>`);
  if (map.status === "error") return card(esc(t("Map")), esc(t("could not draw")), `<p style="margin:0">${esc(t("Could not draw the map: {why}", { why: map.message }))}</p>${buttons()}`);
  const key = metric(ui.mapMetric).key;
  const opts = METRICS.map((m) => `<option value="${m.key}"${m.key === key ? " selected" : ""}>${esc(t(m.label))}</option>`).join("");
  const n = (model.states ?? []).length;
  return `<div class="card mapcard"><h3>${esc(t("Map"))}<span>${esc(t("{n} states · drawn from your game files", { n }))}</span></h3>
<div class="mbar"><label class="msel">${esc(t("Show"))} <select id="mmetric">${opts}</select></label>
<div class="legend" id="mlegend"></div>
<div class="mtools"><button class="btn alt" data-fit="mine">${esc(t("Fit my states"))}</button><button class="btn alt" data-fit="world">${esc(t("World"))}</button><button class="btn alt" data-z="in" title="${esc(t("Zoom in"))}">+</button><button class="btn alt" data-z="out" title="${esc(t("Zoom out"))}">−</button></div></div>
<div class="mwrap" id="mwrap"><canvas id="mcanvas"></canvas><canvas id="mover" aria-hidden="true"></canvas><div class="mtip" id="mtip" hidden></div></div>
<div class="note" id="mnote"></div></div>`;
}

// After this long without panning or zooming, the frame is rendered again at full resolution.
export const SETTLE_MS = 120;

/**
 * Canvas, input and redraws. The full-resolution raster (ui.map.raster) is never
 * re-decoded here. A full frame samples it at device resolution for the current view
 * (crisp 1-device-pixel borders), reusing its buffers and ImageData while the size stays
 * the same. While panning or zooming the last full frame is redrawn with a transform
 * (cheap); the full frame follows SETTLE_MS after motion stops. Hover draws only an
 * outline on an overlay canvas. View in ui.mapView = {x, y, z} (raster point at the
 * centre, CSS px per raster px). A click on one of the shown country's states
 * dispatches "pickstate" {detail: {id}}.
 * @returns {() => void} dispose: stops animations, timers and the ResizeObserver
 */
export function bind(root, model, names, ui = {}) {
  const map = ui?.map;
  if (ui?.demo || map?.status !== "ready" || typeof document === "undefined") return () => {};
  const { raster, boxes, anchors } = map;
  const regionNames = map.names;
  const n = regionNames.length;
  const regionIdx = new Map(regionNames.map((r, k) => [r, k]));
  const canvas = root.querySelector("#mcanvas"), over = root.querySelector("#mover"), wrap = root.querySelector("#mwrap");
  const tip = root.querySelector("#mtip"), note = root.querySelector("#mnote"), legend = root.querySelector("#mlegend");
  const g = canvas.getContext("2d"), og = over.getContext("2d");
  const frame = document.createElement("canvas"), fg = frame.getContext("2d"); // last full frame (with labels)
  const mine = new Uint8Array(n);
  const myRegions = [];
  for (const s of model.states ?? []) {
    const k = regionIdx.get(s.region);
    if (k !== undefined) { mine[k] = 1; myRegions.push([k, s.region]); }
  }
  let f, colours, hatched, hover = 0, fitNote = ui.mapFitNote ?? "", disposed = false;
  const sc = {}; // renderScreen scratch buffers
  let img = null; // ImageData sharing sc.out's memory, one per (W, H)
  let fv = null; // view of the last full frame: {x0, y0, step, W, H, dpr}

  const setNote = () => { note.textContent = [f?.legend.note, fitNote].filter(Boolean).join(" "); };
  const setFitNote = (t) => { fitNote = ui.mapFitNote = t; };
  const paint = () => {
    f = regionFills(regionNames, model, ui.mapMetric);
    const fill = new Uint32Array(n);
    f.fills.forEach((c, k) => { if (c) fill[k] = rgba32(c); });
    colours = { ...PACKED, fill };
    hatched = new Map(); // hatched colours depend on the fills: rebuilt per metric only
    legend.innerHTML = legendHtml(f, names, model);
    tip.hidden = true; // its text was for the previous metric
    setNote();
  };

  // ---- view ----
  let v = ui.mapView ?? null;
  const size = () => [wrap.clientWidth, wrap.clientHeight];
  const minZ = () => { const [cw, ch] = size(); return Math.min(cw / raster.w, ch / raster.h) * 0.8; };
  const clampZ = (z) => Math.max(minZ(), Math.min(8, z));
  const fitBox = (b, pad = 0.06) => {
    const [cw, ch] = size();
    if (!cw || !ch) return;
    const bw = Math.max(1, b.x1 - b.x0 + 1), bh = Math.max(1, b.y1 - b.y0 + 1);
    const z = Math.min(cw / (bw * (1 + 2 * pad)), ch / (bh * (1 + 2 * pad)));
    v = ui.mapView = { x: b.x0 + bw / 2, y: b.y0 + bh / 2, z: clampZ(z) };
  };
  const world = () => fitBox({ x0: 0, y0: 0, x1: raster.w - 1, y1: raster.h - 1 }, 0);
  const mineFit = () => {
    const list = (model.states ?? []).map((s) => {
      const b = boxes[regionIdx.get(s.region)];
      return b && { ...b, weight: (s.lower ?? 0) + (s.middle ?? 0) + (s.upper ?? 0) };
    }).filter(Boolean);
    const c = fitCluster(list, Math.round(raster.w * 0.03));
    if (!c) { setFitNote(""); return world(); }
    setFitNote(c.n < c.of ? t("Fit my states: the main group ({n} of {of} states); World shows the rest.", { n: c.n, of: c.of }) : "");
    fitBox(c);
  };

  // ---- drawing ----
  const live = () => {
    if (disposed) return false;
    if (!wrap.isConnected) { dispose(); return false; }
    return true;
  };
  let queued = false, settleTimer = null;
  const schedule = () => { // a full frame on the next animation frame
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (live()) full(); });
  };
  const full = () => {
    const [cw, ch] = size();
    if (!cw || !ch) return; // hidden view: drawn when shown (ResizeObserver)
    if (!v) { mineFit(); setNote(); }
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(cw * dpr), H = Math.round(ch * dpr);
    for (const c of [canvas, over, frame]) if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const step = 1 / (v.z * dpr);
    const x0 = v.x - (W / 2) * step, y0 = v.y - (H / 2) * step;
    const t0 = performance.now();
    const px = renderScreen(raster, { x0, y0, step, cw: W, ch: H, colours, mine, marks: f.marks, hatched }, sc);
    if (!img || img.width !== W || img.height !== H) img = new ImageData(new Uint8ClampedArray(px.buffer), W, H);
    fg.putImageData(img, 0, 0);
    labels(x0, y0, step, dpr, W, H);
    g.drawImage(frame, 0, 0);
    fv = { x0, y0, step, W, H, dpr };
    wrap.dataset.paintMs = String(Math.round(performance.now() - t0));
    drawHover();
  };
  // During motion: the last full frame, scaled and moved to the current view.
  const quick = () => {
    if (!fv) return full();
    const t0 = performance.now();
    const step = 1 / (v.z * fv.dpr);
    const x0 = v.x - (fv.W / 2) * step, y0 = v.y - (fv.H / 2) * step;
    const k = fv.step / step;
    g.fillStyle = css(STYLE.sea);
    g.fillRect(0, 0, fv.W, fv.H);
    g.imageSmoothingEnabled = true;
    g.drawImage(frame, (fv.x0 - x0) / step, (fv.y0 - y0) / step, fv.W * k, fv.H * k);
    og.clearRect(0, 0, over.width, over.height);
    wrap.dataset.motionMs = String(Math.round((performance.now() - t0) * 10) / 10);
  };
  const motion = () => {
    if (!live()) return;
    quick();
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { if (live()) { full(); refreshTip(); } }, SETTLE_MS);
  };
  const labels = (x0, y0, step, dpr, W, H) => {
    if (!anchors) return;
    const size = Math.round(12 * dpr);
    fg.textAlign = "center";
    fg.textBaseline = "middle";
    fg.lineJoin = "round";
    fg.lineWidth = 3 * dpr;
    fg.strokeStyle = STYLE.halo;
    fg.fillStyle = STYLE.ink;
    let shown = 0;
    for (const [k, region] of myRegions) {
      const a = anchors[k];
      if (!a) continue;
      const sx = (a.x - x0) / step, sy = (a.y - y0) / step;
      if (sx < 0 || sy < 0 || sx > W || sy > H) continue;
      const text = names.state(region);
      // 12 px, else 10 px, only when the whole label fits inside the region
      const fit = [size, Math.round(10 * dpr)].find((px) => {
        fg.font = `${px}px ${LABEL_FONT}`;
        return labelFits(raster, k, a.x, a.y, (fg.measureText(text).width + 6 * dpr) * step, px * 1.3 * step);
      });
      if (!fit) continue;
      fg.strokeText(text, sx, sy);
      fg.fillText(text, sx, sy);
      shown++;
    }
    wrap.dataset.labels = String(shown);
  };
  // Hover: only the overlay changes (outline of the hovered region from the last frame's ids).
  const drawHover = () => {
    og.clearRect(0, 0, over.width, over.height);
    const b = hover > 0 && fv && boxes[hover];
    if (!b) return;
    const t0 = performance.now();
    const m = outlineMask(sc.sid, fv.W, fv.H, hover, (b.x0 - fv.x0) / fv.step - 2, (b.y0 - fv.y0) / fv.step - 2,
      (b.x1 + 1 - fv.x0) / fv.step + 2, (b.y1 + 1 - fv.y0) / fv.step + 2, PACKED.hover);
    if (m.w && m.h) og.putImageData(new ImageData(new Uint8ClampedArray(m.px.buffer), m.w, m.h), m.x, m.y);
    wrap.dataset.hoverMs = String(Math.round((performance.now() - t0) * 10) / 10);
  };
  const setHover = (k) => { if (k !== hover) { hover = k; drawHover(); } };

  // ---- smooth zoom anchored at a screen point ----
  let anim = null;
  const zoomBy = (factor, cx, cy) => {
    const [cw, ch] = size();
    const target = clampZ((anim?.z ?? v.z) * factor);
    // the raster point under (cx, cy) stays under it
    const running = anim?.running;
    anim = { z: target, cx, cy, px: v.x + (cx - cw / 2) / v.z, py: v.y + (cy - ch / 2) / v.z, running: true };
    if (!running) requestAnimationFrame(tick);
  };
  const tick = () => {
    if (!anim || !live()) { anim = null; return; }
    const [cw, ch] = size();
    const r = anim.z / v.z;
    const done = Math.abs(Math.log(r)) < 0.004;
    const z = done ? anim.z : v.z * Math.pow(r, 0.3);
    v = ui.mapView = { x: anim.px - (anim.cx - cw / 2) / z, y: anim.py - (anim.cy - ch / 2) / z, z };
    motion();
    if (done) anim = null;
    else requestAnimationFrame(tick);
  };

  // ---- pointer ----
  let lastPointer = null; // last pointer position over the canvas, for refreshing the tooltip
  const toRaster = (cx, cy) => {
    const r = canvas.getBoundingClientRect();
    const [cw, ch] = size();
    return [v.x + (cx - r.left - cw / 2) / v.z, v.y + (cy - r.top - ch / 2) / v.z];
  };
  const idAt = (cx, cy) => {
    const [x, y] = toRaster(cx, cy).map(Math.floor);
    if (x < 0 || y < 0 || x >= raster.w || y >= raster.h) return 0;
    return Math.max(0, raster.ids[y * raster.w + x]);
  };
  const hideTip = () => { tip.hidden = true; setHover(0); };
  const showTip = (cx, cy) => {
    const k = idAt(cx, cy);
    const region = k > 0 ? regionNames[k] : null;
    setHover(region && f.info.has(region) ? k : 0);
    if (!region) { tip.hidden = true; canvas.style.cursor = "grab"; return; }
    tip.textContent = tipText(f, region, names, model);
    tip.hidden = false;
    const r = wrap.getBoundingClientRect();
    const x = cx - r.left, y = cy - r.top;
    tip.style.left = Math.max(4, Math.min(x + 14, r.width - tip.offsetWidth - 4)) + "px";
    tip.style.top = (y + 18 + tip.offsetHeight > r.height ? y - tip.offsetHeight - 10 : y + 18) + "px";
    canvas.style.cursor = f.info.get(region)?.stateId !== undefined ? "pointer" : "grab";
  };
  const refreshTip = () => { if (lastPointer && !drag) showTip(lastPointer.x, lastPointer.y); };

  const on = (el, type, fn, opts) => el.addEventListener(type, fn, opts);
  on(root.querySelector("#mmetric"), "change", (e) => {
    ui.mapMetric = e.target.value;
    e.target.blur(); // keys 1–7 switch views again
    paint();
    schedule();
  });
  on(root.querySelector('[data-fit="mine"]'), "click", () => { anim = null; mineFit(); setNote(); schedule(); });
  on(root.querySelector('[data-fit="world"]'), "click", () => { anim = null; world(); schedule(); });
  root.querySelectorAll("[data-z]").forEach((b) => on(b, "click", () => {
    const [cw, ch] = size();
    zoomBy(b.dataset.z === "in" ? 1.6 : 1 / 1.6, cw / 2, ch / 2);
  }));
  on(canvas, "wheel", (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    lastPointer = { x: e.clientX, y: e.clientY };
    tip.hidden = true;
    zoomBy(Math.exp(-dy * 0.0018), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  let drag = null;
  on(canvas, "pointerdown", (e) => {
    if (e.button !== 0 || !e.isPrimary) return; // only the primary button drags or selects
    anim = null;
    drag = { sx: e.clientX, sy: e.clientY, x: v.x, y: v.y, moved: false, id: e.pointerId };
    canvas.setPointerCapture?.(e.pointerId);
  });
  on(canvas, "pointermove", (e) => {
    lastPointer = { x: e.clientX, y: e.clientY };
    if (drag && e.pointerId === drag.id) {
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (drag.moved) {
        v = ui.mapView = { ...v, x: drag.x - dx / v.z, y: drag.y - dy / v.z };
        hideTip();
        canvas.style.cursor = "grabbing";
        motion();
        return;
      }
    }
    if (!anim) showTip(e.clientX, e.clientY);
  });
  on(canvas, "pointerleave", () => { lastPointer = null; hideTip(); });
  on(canvas, "pointercancel", () => { drag = null; lastPointer = null; canvas.style.cursor = "grab"; hideTip(); });
  on(canvas, "pointerup", (e) => {
    const was = drag;
    if (!was || e.pointerId !== was.id) return;
    drag = null;
    canvas.style.cursor = "grab";
    if (e.button !== 0 || was.moved) return;
    const k = idAt(e.clientX, e.clientY);
    const id = k > 0 ? f.info.get(regionNames[k])?.stateId : undefined;
    if (id !== undefined) root.dispatchEvent(new CustomEvent("pickstate", { bubbles: true, detail: { id } }));
  });

  const ro = typeof ResizeObserver === "function" ? new ResizeObserver(() => { if (live()) schedule(); }) : null;
  function dispose() {
    disposed = true;
    anim = null;
    clearTimeout(settleTimer);
    ro?.disconnect();
  }
  paint();
  ro?.observe(wrap);
  full();
  return dispose;
}
