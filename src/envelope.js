import { unzipSync } from "fflate";

const decoder = new TextDecoder("latin1");

/**
 * Read the save envelope.
 * @param {Uint8Array} bytes
 * @param {{binary?: boolean}} [opts] binary: also unpack a binary gamestate
 *   (01 plain, 03 zipped); otherwise binary saves come back with gamestate null.
 * @returns {{kind: "text"|"binary", gamestate: Uint8Array|null, saveType: string}}
 *   For binary saves gamestate is the binary gamestate, or null when not requested or not found.
 */
export function readEnvelope(bytes, opts = {}) {
  const nl = bytes.indexOf(10);
  const header = decoder.decode(bytes.subarray(0, nl < 0 ? Math.min(bytes.length, 256) : nl));
  const m = /^SAV01([0-9a-fA-F]{2})/.exec(header);
  if (!m) throw new Error("Not a Victoria 3 save (missing SAV01 header)");
  const saveType = m[1].toLowerCase();
  const body = nl < 0 ? new Uint8Array(0) : bytes.subarray(nl + 1);

  if (saveType === "00") return { kind: "text", gamestate: body, saveType };
  if (saveType === "02") {
    const pk = findZipStart(body);
    if (pk < 0) throw new Error("Zipped save has no zip data (PK header not found)");
    const files = unzipSync(body.subarray(pk), { filter: (f) => f.name === "gamestate" });
    if (!files.gamestate) throw new Error("Zipped save has no gamestate entry");
    return { kind: "text", gamestate: files.gamestate, saveType };
  }
  let gamestate = null;
  if (opts.binary && saveType === "01") gamestate = body;
  if (opts.binary && saveType === "03") {
    const pk = findZipStart(body);
    if (pk < 0) throw new Error("Zipped save has no zip data (PK header not found)");
    let files;
    try {
      files = unzipSync(body.subarray(pk), { filter: (f) => f.name === "gamestate" });
    } catch (e) {
      // A cut zip is what an autosave still being written looks like.
      throw new Error(`Incomplete save (still being written?): the zip could not be read (${e?.message ?? e})`);
    }
    if (!files.gamestate) throw new Error("Zipped save has no gamestate entry");
    gamestate = files.gamestate;
  }
  return { kind: "binary", gamestate, saveType };
}

function findZipStart(b) {
  for (let i = 0; i + 3 < b.length; i++) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 3 && b[i + 3] === 4) return i;
  }
  return -1;
}
