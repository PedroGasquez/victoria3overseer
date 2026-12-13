// Web Worker: message {bytes: ArrayBuffer} → posts the parseSave result
// ({ok:true, model} | {ok:false, reason, message}). Requests are handled in
// order, one at a time, so replies match the order of the messages.
import { Jomini } from "jomini";
import { parseSave } from "./parse.js";

let parser = null;
let chain = Promise.resolve();

self.onmessage = (e) => {
  chain = chain.then(async () => {
    try {
      parser ??= await Jomini.initialize();
      self.postMessage(parseSave(new Uint8Array(e.data.bytes), parser));
    } catch (err) {
      self.postMessage({ ok: false, reason: "error", message: String(err?.message ?? err) });
    }
  });
};
