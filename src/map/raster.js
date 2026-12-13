// Region raster: provinces.png pixels → region ids, painting it at screen resolution, label anchors.
// Pure (no DOM), so it runs in a worker and in tests.

/**
 * Nearest-neighbour downsample of an RGBA image (top-left pixel of each scale×scale block)
 * to region ids: -1 sea, 0 unknown land (wasteland, lakes, …), k > 0 region index.
 * @param rgba Uint8ClampedArray of width*height*4 (alpha ignored)
 * @param colourToRegionIdx Map<0xRRGGBB, idx> from regionTable()
 * @returns {{ids: Int16Array, w: number, h: number}} w = ceil(width/scale), h = ceil(height/scale)
 */
export function buildRegionRaster(rgba, width, height, scale, colourToRegionIdx) {
  const w = Math.ceil(width / scale), h = Math.ceil(height / scale);
  const ids = new Int16Array(w * h);
  const lut = colourToRegionIdx;
  let lastC = -1, lastId = 0; // neighbouring samples are usually the same province
  for (let y = 0; y < h; y++) {
    const row = y * scale * width;
    for (let x = 0; x < w; x++) {
      const p = (row + x * scale) * 4;
      const c = (rgba[p] << 16) | (rgba[p + 1] << 8) | rgba[p + 2];
      if (c !== lastC) {
        lastC = c;
        lastId = lut.get(c) ?? 0;
      }
      ids[y * w + x] = lastId;
    }
  }
  return { ids, w, h };
}

/**
 * Bounding box and pixel count of each region 0..n in raster pixels.
 * @returns {Array<{x0, y0, x1, y1, px}|null>} index = region idx; null when absent
 */
export function regionBoxes({ ids, w, h }, n) {
  const out = new Array(n + 1).fill(null);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = ids[y * w + x];
      if (k <= 0 || k > n) continue;
      const b = out[k];
      if (!b) out[k] = { x0: x, y0: y, x1: x, y1: y, px: 1 };
      else {
        if (x < b.x0) b.x0 = x;
        if (x > b.x1) b.x1 = x;
        if (y > b.y1) b.y1 = y;
        b.px++;
      }
    }
  }
  return out;
}

/** Nearest downsample of a region raster by an integer factor (top-left of each block). */
export function downsample({ ids, w, h }, s) {
  const W = Math.ceil(w / s), H = Math.ceil(h / s);
  const out = new Int16Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = ids[y * s * w + x * s];
  return { ids: out, w: W, h: H };
}

/** [r,g,b] → one pixel of an ImageData seen as a (little-endian) Uint32Array. */
export const rgba32 = (c) => ((255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;

const blend32 = (a, b, t) => {
  const ch = (x, s) => (x >>> s) & 255;
  const m = (s) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t);
  return ((255 << 24) | (m(16) << 16) | (m(8) << 8) | m(0)) >>> 0;
};

/**
 * Paint the visible part of the raster at screen resolution (one call per frame).
 * Every screen pixel samples the raster at its centre, so borders are found in
 * screen space and are always exactly 1 screen pixel wide, at any zoom.
 * Land outside every state region (id 0: lakes, wasteland) is plain land; only -1
 * (and outside the raster) is sea.
 * @param o {x0, y0: raster point at the screen's top-left corner; step: raster px per screen px;
 *   cw, ch: screen size in device px; colours: {fill: Uint32 per region id (0 → plain land),
 *   sea, land, coast, mineLine, foreignLine, hatch, dot} (rgba32 values);
 *   mine: Uint8Array, 1 for the shown country's regions; marks: Uint8Array per region
 *   (bit 1 hatched: shared region, bit 2 dotted: not in save);
 *   hatched?: Map region → hatched colour, a cache the caller keeps per metric}
 * @param sc scratch kept by the caller between frames: {sid, col, out} are reused while
 *   (cw, ch) stay the same, so a frame allocates nothing. sc.sid holds the screen's region ids.
 * @returns {Uint32Array} sc.out: cw*ch pixels (the same buffer every frame of that size)
 */
export function renderScreen({ ids, w, h }, o, sc = {}) {
  const { x0, y0, step, cw, ch, colours: C, mine, marks } = o;
  const hatched = o.hatched ?? new Map();
  if (sc.cw !== cw || sc.ch !== ch || !sc.out) {
    sc.cw = cw; sc.ch = ch;
    sc.sid = new Int16Array(cw * ch);
    sc.col = new Int32Array(cw);
    sc.out = new Uint32Array(cw * ch);
  }
  const { sid, col, out } = sc;
  for (let sx = 0; sx < cw; sx++) {
    const rx = Math.floor(x0 + (sx + 0.5) * step);
    col[sx] = rx >= 0 && rx < w ? rx : -1;
  }
  for (let sy = 0; sy < ch; sy++) {
    const ry = Math.floor(y0 + (sy + 0.5) * step), o2 = sy * cw;
    if (ry < 0 || ry >= h) { sid.fill(-1, o2, o2 + cw); continue; }
    const base = ry * w;
    for (let sx = 0; sx < cw; sx++) sid[o2 + sx] = col[sx] < 0 ? -1 : ids[base + col[sx]];
  }
  for (let sy = 0; sy < ch; sy++) {
    for (let sx = 0; sx < cw; sx++) {
      const i = sy * cw + sx;
      const a = sid[i];
      const r = sx + 1 < cw ? sid[i + 1] : a, b = sy + 1 < ch ? sid[i + cw] : a;
      let c;
      if (r !== a || b !== a) {
        const nb = r !== a ? r : b;
        const la = a >= 0, lb = nb >= 0;
        if (la !== lb) c = C.coast;
        else if (la) c = mine[a] || mine[nb] ? C.mineLine : C.foreignLine;
        else c = C.sea;
      } else if (a < 0) c = C.sea;
      else if (a === 0) c = C.land;
      else {
        c = C.fill[a] || C.land;
        const m = marks[a];
        if (m & 1 && ((sx + sy) & 7) < 2) {
          let hc = hatched.get(a);
          if (hc === undefined) hatched.set(a, (hc = blend32(c, C.hatch, 0.45)));
          c = hc;
        } else if (m & 2 && sx % 5 === 2 && sy % 5 === 2) c = C.dot;
      }
      out[i] = c;
    }
  }
  return out;
}

/**
 * Hover outline for an overlay canvas: within the screen box [x0, x1) × [y0, y1)
 * (clipped to the screen), the pixels of region `id` on its edge and the pixels
 * just outside it get `colour`; everything else stays transparent (0).
 * @param sid screen region ids from renderScreen (sc.sid), cw × ch
 * @returns {{x, y, w, h, px: Uint32Array}} the clipped box and its pixels
 */
export function outlineMask(sid, cw, ch, id, x0, y0, x1, y1, colour) {
  const bx = Math.max(0, Math.floor(x0)), by = Math.max(0, Math.floor(y0));
  const ex = Math.min(cw, Math.ceil(x1)), ey = Math.min(ch, Math.ceil(y1));
  const bw = Math.max(0, ex - bx), bh = Math.max(0, ey - by);
  const px = new Uint32Array(bw * bh);
  const at = (x, y) => (x < 0 || y < 0 || x >= cw || y >= ch ? -2 : sid[y * cw + x]);
  for (let y = by; y < ey; y++) {
    for (let x = bx; x < ex; x++) {
      const me = at(x, y) === id;
      const l = at(x - 1, y) === id, r = at(x + 1, y) === id, u = at(x, y - 1) === id, d = at(x, y + 1) === id;
      if (me ? !(l && r && u && d) : l || r || u || d) px[(y - by) * bw + (x - bx)] = colour;
    }
  }
  return { x: bx, y: by, w: bw, h: bh, px };
}

/**
 * Label anchor per region: its deepest interior point (pole of inaccessibility,
 * by a 3-4 chamfer distance transform); ties go to the point nearest the box centre.
 * @returns {Array<{x, y, r}|null>} raster coordinates; r = distance to the region's edge
 */
export function labelAnchors(raster, n) {
  const { ids, w, h } = raster;
  const boxes = regionBoxes(raster, n);
  const d = new Float32Array(w * h);
  const INF = 1e9;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, k = ids[i];
      const edge = k <= 0 || x === 0 || y === 0 || x === w - 1 || y === h - 1 ||
        ids[i - 1] !== k || ids[i + 1] !== k || ids[i - w] !== k || ids[i + w] !== k;
      d[i] = edge ? 0 : INF;
    }
  }
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(d[i], d[i - 1] + 3, d[i - w] + 3, d[i - w - 1] + 4, d[i - w + 1] + 4);
    }
  }
  for (let y = h - 2; y > 0; y--) {
    for (let x = w - 2; x > 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(d[i], d[i + 1] + 3, d[i + w] + 3, d[i + w + 1] + 4, d[i + w - 1] + 4);
    }
  }
  const out = new Array(n + 1).fill(null);
  const best = new Float32Array(n + 1).fill(-1), bestC = new Float64Array(n + 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x, k = ids[i];
      if (k <= 0 || k > n) continue;
      const b = boxes[k];
      const cdist = (x - (b.x0 + b.x1) / 2) ** 2 + (y - (b.y0 + b.y1) / 2) ** 2;
      if (d[i] > best[k] || (d[i] === best[k] && cdist < bestC[k])) {
        best[k] = d[i];
        bestC[k] = cdist;
        out[k] = { x: x + 0.5, y: y + 0.5, r: d[i] / 3 };
      }
    }
  }
  return out;
}

/** True when a wR×hR box (raster units) centred on (cx, cy) lies inside region k (sampled on a 7×3 grid). */
export function labelFits({ ids, w, h }, k, cx, cy, wR, hR) {
  for (let j = 0; j <= 2; j++) {
    for (let i = 0; i <= 6; i++) {
      const x = Math.floor(cx - wR / 2 + (wR * i) / 6), y = Math.floor(cy - hR / 2 + (hR * j) / 2);
      if (x < 0 || y < 0 || x >= w || y >= h || ids[y * w + x] !== k) return false;
    }
  }
  return true;
}

/**
 * The box to fit for "Fit my states": states whose boxes lie within `gap` pixels of
 * each other form a group (single linkage); the heaviest group (weight = population)
 * wins, so a worldwide empire fits its home cluster, not the whole globe.
 * @param boxes [{x0, y0, x1, y1, weight}]
 * @returns {{x0, y0, x1, y1, n, of}|null} n: states in the group, of: all states
 */
export function fitCluster(boxes, gap) {
  const n = boxes.length;
  if (!n) return null;
  const parent = boxes.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const near = (a, b) => a.x0 - gap <= b.x1 && b.x0 - gap <= a.x1 && a.y0 - gap <= b.y1 && b.y0 - gap <= a.y1;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (near(boxes[i], boxes[j])) parent[find(i)] = find(j);
  const groups = new Map();
  boxes.forEach((b, i) => {
    const r = find(i);
    const g = groups.get(r) ?? { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, n: 0, weight: 0 };
    g.x0 = Math.min(g.x0, b.x0); g.y0 = Math.min(g.y0, b.y0);
    g.x1 = Math.max(g.x1, b.x1); g.y1 = Math.max(g.y1, b.y1);
    g.n++; g.weight += b.weight ?? 0;
    groups.set(r, g);
  });
  let best = null;
  for (const g of groups.values()) if (!best || g.weight > best.weight || (g.weight === best.weight && g.n > best.n)) best = g;
  return { x0: best.x0, y0: best.y0, x1: best.x1, y1: best.y1, n: best.n, of: n };
}
