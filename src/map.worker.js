// Web Worker: message {png: Blob, regions: [{path, text}], scale=1} → posts
// {ok:true, ids, w, h, names, boxes, anchors, ms: {decode, raster, total}} (ids transferred).
// At scale 1 the raster is full resolution (8192×3616 Int16, ~60 MB); label anchors are
// found on a ×4 copy and scaled back.
// | {ok:false, message}. provinces.png is decoded here (createImageBitmap +
// OffscreenCanvas), read back in strips to bound memory, and never leaves the worker.
import { regionTable } from "./map/regions.js";
import { buildRegionRaster, regionBoxes, downsample, labelAnchors } from "./map/raster.js";

const STRIP_PX = 256; // source rows per getImageData call (8 MB at 8192 px wide)

self.onmessage = async (e) => {
  try {
    const t0 = performance.now();
    const { png, regions, scale = 1 } = e.data;
    const { names, lut } = regionTable(regions);
    if (names.length < 2) throw new Error("no regions in map_data/state_regions");
    // Province colours are ids: no colour-space conversion or premultiplication.
    const bmp = await createImageBitmap(png, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const W = bmp.width, H = bmp.height;
    const canvas = new OffscreenCanvas(W, H);
    const g = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
    g.drawImage(bmp, 0, 0);
    bmp.close();
    const t1 = performance.now();
    const w = Math.ceil(W / scale), h = Math.ceil(H / scale);
    const ids = new Int16Array(w * h);
    const strip = Math.max(1, Math.floor(STRIP_PX / scale));
    for (let oy = 0; oy < h; oy += strip) {
      const y0 = oy * scale, rows = Math.min(strip * scale, H - y0);
      const px = g.getImageData(0, y0, W, rows).data;
      const part = buildRegionRaster(px, W, rows, scale, lut);
      ids.set(part.ids, oy * w);
    }
    canvas.width = canvas.height = 1; // free the decoded image now
    const raster = { ids, w, h };
    const boxes = regionBoxes(raster, names.length - 1);
    const A = 4, small = downsample(raster, A);
    const anchors = labelAnchors(small, names.length - 1).map((a) => a && { x: a.x * A, y: a.y * A, r: a.r * A });
    const t2 = performance.now();
    self.postMessage({ ok: true, ids, w, h, names, boxes, anchors, ms: { decode: t1 - t0, raster: t2 - t1, total: t2 - t0 } }, [ids.buffer]);
  } catch (err) {
    self.postMessage({ ok: false, message: String(err?.message ?? err) });
  }
};
