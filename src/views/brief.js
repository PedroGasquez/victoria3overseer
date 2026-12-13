import { brief } from "../brief.js";
import { esc } from "./common.js";

export const SECTIONS = { overview: "Overview & alerts", economy: "Economy", states: "States", politics: "Politics", diplomacy: "Diplomacy" };
const ALL = Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, true]));

/** Choices kept in ui.brief (app state) so a re-render keeps them; defaults: all sections, Markdown. */
const choices = (ui) => ({ sections: { ...ALL, ...(ui?.brief?.sections ?? {}) }, fmt: ui?.brief?.fmt === "json" ? "json" : "md" });
const on = (b) => (b ? " checked" : "");

export function render(model, names, ui = {}) {
  const { sections, fmt } = choices(ui);
  const text = brief(model, names, sections, fmt);
  return `<div class="grid g12"><div class="card checks"><h3>Sections</h3>${Object.entries(SECTIONS).map(([k, v]) => `<label><input type="checkbox" data-s="${k}"${on(sections[k])}> ${esc(v)}</label>`).join("")}
<div class="fmt" style="margin-top:12px"><label><input type="radio" name="bfmt" value="md"${on(fmt === "md")}> Markdown</label><label><input type="radio" name="bfmt" value="json"${on(fmt === "json")}> JSON</label></div>
<div style="margin-top:16px;display:flex;gap:8px"><button class="btn" data-copy>Copy brief</button></div><div class="note">Paste into any AI chat and ask for advice.</div></div>
<div class="card"><h3>Status brief<span data-len>${text.length.toLocaleString("en")} chars</span></h3><textarea data-brief readonly>${esc(text)}</textarea></div></div>`;
}

/** Checkboxes / format radios regenerate the text and are remembered in ui.brief; the button copies it. */
export function bind(root, model, names, ui = {}) {
  const ta = root.querySelector("[data-brief]");
  const len = root.querySelector("[data-len]");
  const update = () => {
    const sel = {};
    root.querySelectorAll("[data-s]").forEach((c) => (sel[c.dataset.s] = c.checked));
    const fmt = root.querySelector('input[name="bfmt"]:checked')?.value ?? "md";
    ui.brief = { sections: sel, fmt };
    const t = brief(model, names, sel, fmt);
    ta.value = t;
    len.textContent = t.length.toLocaleString("en") + " chars";
  };
  root.querySelectorAll("[data-s], input[name=bfmt]").forEach((c) => c.addEventListener("change", update));
  root.querySelector("[data-copy]")?.addEventListener("click", async () => {
    const toast = root.ownerDocument.getElementById("toast");
    try {
      await navigator.clipboard.writeText(ta.value);
      if (toast) toast.textContent = "Copied to clipboard";
    } catch {
      ta.select();
      if (toast) toast.textContent = "Select-all done: press Ctrl+C";
    }
    if (toast) { toast.style.display = "block"; setTimeout(() => (toast.style.display = "none"), 1500); }
  });
}
