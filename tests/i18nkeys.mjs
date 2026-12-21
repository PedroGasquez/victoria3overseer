// Every translatable text in src/: string literals given to t(), tn() and msg(),
// and the [data-i18n] / [data-i18n-title] elements of index.html.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { htmlKey } from "../src/i18n.js";

const SRC = fileURLToPath(new URL("../src", import.meta.url));

export function translatableTexts() {
  const out = new Set();
  const lit = `"(?:[^"\\\\\\n]|\\\\.)*"`;
  const add = (l) => out.add(JSON.parse(l));
  for (const f of readdirSync(SRC, { recursive: true })) {
    if (!f.endsWith(".js") || f.startsWith("i18n")) continue;
    const s = readFileSync(join(SRC, f), "utf8");
    for (const m of s.matchAll(new RegExp(`(?<![\\w.$])(?:t|msg)\\(\\s*(${lit})`, "g"))) add(m[1]);
    for (const m of s.matchAll(new RegExp(`(?<![\\w.$])tn\\(\\s*(${lit}),\\s*(${lit})`, "g"))) { add(m[1]); add(m[2]); }
  }
  const html = readFileSync(join(SRC, "index.html"), "utf8");
  for (const m of html.matchAll(/<(\w+)[^>]*\sdata-i18n(?=[\s>])[^>]*>([\s\S]*?)<\/\1>/g)) out.add(htmlKey(m[2]));
  for (const m of html.matchAll(/data-i18n-title title="([^"]*)"/g)) out.add(htmlKey(m[1]));
  return out;
}
