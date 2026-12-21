// Web Worker: message {bytes: ArrayBuffer, preferTag?: string} → posts the parseSave
// result ({ok:true, model, models, defaultId} | {ok:false, reason, message}).
// Requests are handled in order, one at a time, so replies match the order of the messages.
// build.mjs injects the binary-save code tables (an array) here (none in a --no-table build).
import { Jomini } from "jomini";
import { parseSave } from "./parse.js";

/* global __TOKENS_JSON__ */
const TOKENS = typeof __TOKENS_JSON__ === "string" ? JSON.parse(__TOKENS_JSON__) : null;

let parser = null;
let chain = Promise.resolve();

self.onmessage = (e) => {
  chain = chain.then(async () => {
    try {
      parser ??= await Jomini.initialize();
      const opts = { tokens: TOKENS, preferTag: e.data.preferTag ?? undefined };
      self.postMessage(parseSave(new Uint8Array(e.data.bytes), parser, opts));
    } catch (err) {
      self.postMessage({ ok: false, reason: "error", message: String(err?.message ?? err) });
    }
  });
};
