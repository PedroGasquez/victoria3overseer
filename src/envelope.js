import { unzipSync } from "fflate";

const decoder = new TextDecoder("latin1");

/**
 * Read the save envelope.
 * @param {Uint8Array} bytes
 * @returns {{kind: "text"|"binary", gamestate: Uint8Array|null, saveType: string}}
 */
export function readEnvelope(bytes) {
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
  return { kind: "binary", gamestate: null, saveType };
}

function findZipStart(b) {
  for (let i = 0; i + 3 < b.length; i++) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 3 && b[i + 3] === 4) return i;
  }
  return -1;
}
