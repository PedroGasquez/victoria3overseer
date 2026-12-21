import { brief, QUESTIONS, questionText } from "../brief.js";
import { esc, t, msg } from "./common.js";
import { locale } from "../i18n.js";

export const SECTIONS = { overview: msg("Overview, alerts & changes"), economy: msg("Economy"), states: msg("States"), politics: msg("Politics"), diplomacy: msg("Diplomacy") };
const ALL = Object.fromEntries(Object.keys(SECTIONS).map((k) => [k, true]));

/** Choices kept in ui.brief (app state) so a re-render keeps them; defaults: all sections, Markdown, general advice. */
const choices = (ui) => ({
  sections: { ...ALL, ...(ui?.brief?.sections ?? {}) }, fmt: ui?.brief?.fmt === "json" ? "json" : "md",
  question: Object.hasOwn(QUESTIONS, ui?.brief?.question ?? "") ? ui.brief.question : "advice", own: ui?.brief?.own ?? "",
});
const on = (b) => (b ? " checked" : "");
const text = (model, names, ui) => {
  const c = choices(ui);
  return brief(model, names, c.sections, c.fmt, { question: questionText(c.question, c.own), diff: ui?.compare?.diff ?? null });
};
const chars = (s) => t("{n} chars", { n: s.length.toLocaleString(locale()) });

export function render(model, names, ui = {}) {
  const { sections, fmt, question, own } = choices(ui);
  const out = text(model, names, ui);
  return `<div class="grid g12"><div class="card checks"><h3>${esc(t("Question"))}</h3>
<select data-question aria-label="${esc(t("Question"))}">${Object.entries(QUESTIONS).map(([k, q]) => `<option value="${k}"${k === question ? " selected" : ""}>${esc(t(q.label))}</option>`).join("")}</select>
<textarea data-own class="own" maxlength="1000" aria-label="${esc(t("Your own question"))}" placeholder="${esc(t("Type your question"))}"${question === "own" ? "" : " hidden"}>${esc(own)}</textarea>
<h3 style="margin-top:16px">${esc(t("Sections"))}</h3>${Object.entries(SECTIONS).map(([k, v]) => `<label><input type="checkbox" data-s="${k}"${on(sections[k])}> ${esc(t(v))}</label>`).join("")}
<div class="fmt" style="margin-top:12px"><label><input type="radio" name="bfmt" value="md"${on(fmt === "md")}> Markdown</label><label><input type="radio" name="bfmt" value="json"${on(fmt === "json")}> JSON</label></div>
<div style="margin-top:16px;display:flex;gap:8px"><button class="btn" data-copy>${esc(t("Copy brief"))}</button></div><div class="note">${esc(t("Paste into any AI chat. Nothing is sent from this page."))}</div></div>
<div class="card"><h3>${esc(t("Status brief"))}<span data-len>${esc(chars(out))}</span></h3><textarea data-brief readonly aria-label="${esc(t("Status brief"))}">${esc(out)}</textarea></div></div>`;
}

/** Every choice regenerates the text and is remembered in ui.brief; the button copies it. */
export function bind(root, model, names, ui = {}) {
  const ta = root.querySelector("[data-brief]");
  const len = root.querySelector("[data-len]");
  const q = root.querySelector("[data-question]"), own = root.querySelector("[data-own]");
  const update = () => {
    const sections = {};
    root.querySelectorAll("[data-s]").forEach((c) => (sections[c.dataset.s] = c.checked));
    ui.brief = { sections, fmt: root.querySelector('input[name="bfmt"]:checked')?.value ?? "md", question: q?.value, own: own?.value ?? "" };
    const s = text(model, names, ui);
    ta.value = s;
    len.textContent = chars(s);
  };
  root.querySelectorAll("[data-s], input[name=bfmt]").forEach((c) => c.addEventListener("change", update));
  q?.addEventListener("change", () => {
    own.hidden = q.value !== "own";
    if (!own.hidden) own.focus();
    update();
  });
  own?.addEventListener("input", update);
  root.querySelector("[data-copy]")?.addEventListener("click", async () => {
    const toast = root.ownerDocument.getElementById("toast");
    try {
      await navigator.clipboard.writeText(ta.value);
      if (toast) toast.textContent = t("Copied to clipboard");
    } catch {
      ta.select();
      if (toast) toast.textContent = t("Text selected: press Ctrl+C");
    }
    if (toast) { toast.style.display = "block"; setTimeout(() => (toast.style.display = "none"), 1500); }
  });
}
