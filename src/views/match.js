// "Organize a match": the organiser's form and the read-only page a shared link opens.
import { t, tn, esc } from "./common.js";
import { COUNTRIES, DISCORD_MAX, MAX, newRow, whenText, counts, repeated, isRepeated, statusText, inviteText } from "../match.js";

const DISCORD = "https://discord.gg/ku4tU3R4yk";

const field = (k, label, m, attrs = "") =>
  `<label class="fld">${label}<input data-f="${k}" value="${esc(m[k])}" ${attrs}></label>`;

const rowHtml = (r, i) => `<tr data-row="${i}">
  <td><input data-c="player" maxlength="${MAX.player}" value="${esc(r.player)}" placeholder="${esc(t("Player"))}" aria-label="${esc(t("Player"))}"></td>
  <td><input data-c="country" maxlength="${MAX.country}" value="${esc(r.country)}" list="countries" placeholder="${esc(t("Country"))}" aria-label="${esc(t("Country"))}"></td>
  <td><select data-c="sure" aria-label="${esc(t("Status"))}"></select></td>
  <td><button class="x" type="button" data-remove aria-label="${esc(t("Remove row"))}">✕</button></td></tr>`;

/** The inputs for a match's name, start, version and mods. */
export const detailFields = (m) => `${field("name", t("Name"), m, `maxlength="${MAX.name}"`)}
      <div class="two">${field("date", t("Day"), m, 'type="date"')}${field("time", t("Time"), m, 'type="time"')}</div>
      ${field("version", t("Game version"), m, `maxlength="${MAX.version}"`)}
      ${field("mods", t("DLCs and mods"), m, `maxlength="${MAX.mods}"`)}`;

/** m: the match being organised. live: null when live matches are off, else those this browser knows [{id, name, owner}]. */
export function renderEditor(m, live = null) {
  return `<header class="mhead"><div><h1 data-title></h1><p class="dateline" data-sum></p></div>
    <div class="macts">${live ? `<button class="btn" type="button" data-golive>${t("Create live match")}</button>` : ""}<button class="btn${live ? " alt" : ""}" type="button" data-copy="invite">${t("Copy invitation")}</button>
    <button class="btn alt" type="button" data-copy="link">${t("Copy match link")}</button></div></header>
  <p class="mnote" role="status" data-note></p>
  ${live ? `<p class="note">${t("A live match is stored on the Internet so that players can pick their own country: name, rules, nicknames and countries. Saves never are.")}</p>` : ""}
  ${live?.length ? `<section class="card lives"><h3>${t("Your live matches")}</h3><ul>${live.map((x) => `<li><a href="#live=${esc(x.id)}">${esc(x.name || t("Victoria 3 match"))}</a> <span class="pill">${x.owner ? t("organizing") : t("playing")}</span></li>`).join("")}</ul></section>` : ""}
  <div class="grid g21"><div class="grid">
    <section class="card"><h3>${t("Players and countries")}</h3>
      <p class="mwarn" role="alert" data-warn hidden></p>
      <table class="roster"><thead><tr><th scope="col">${t("Player")}</th><th scope="col">${t("Country")}</th><th scope="col">${t("Status")}</th><th></th></tr></thead>
      <tbody>${m.rows.map(rowHtml).join("")}</tbody></table>
      <datalist id="countries">${COUNTRIES.map((c) => `<option value="${esc(t(c))}"></option>`).join("")}</datalist>
      <button class="btn alt more" type="button" data-add>${t("Add country")}</button></section>
    <section class="card"><h3>${t("Table rules")}</h3>
      <textarea class="rules" data-f="rules" maxlength="${MAX.rules}" aria-label="${esc(t("Table rules"))}" placeholder="${esc(t("Game speed, when war between players is allowed, what happens when someone is missing…"))}">${esc(m.rules)}</textarea></section>
  </div><div class="grid">
    <section class="card"><h3>${t("Match details")}</h3><div class="flds">
      ${detailFields(m)}</div></section>
    <section class="card"><h3>${t("Invitation text")}</h3><pre class="invite" data-preview></pre>
      <p class="note">${t("In Discord, each person sees the time in their own time zone.")}</p>
      <p class="mwarn" data-long hidden></p></section>
    <p class="note">${t("The match is kept only in this browser. The link carries a copy of it: after a change, send a new link.")}
      <button class="lnk" type="button" data-reset>${t("Start over")}</button></p>
  </div></div>`;
}

/**
 * Keep the page and `m` in step without redrawing the fields.
 * changed(): m changed; copy(text, field): → Promise; link(m): its address; reset(): start over;
 * golive() → Promise<message to show, or nothing>.
 */
export function bindEditor(root, m, { changed, copy, link, reset, blank, golive }) {
  const $ = (s) => root.querySelector(s);
  const note = (s) => { $("[data-note]").textContent = s; };
  const refresh = () => {
    const c = counts(m), dup = repeated(m), text = inviteText(m);
    $("[data-title]").textContent = m.name.trim() || t("Organize a match");
    $("[data-sum]").textContent = [whenText(m), m.version.trim() && t("Version {v}", { v: m.version.trim() }),
      c.total ? t("{taken} of {total} countries with a player", c) : ""].filter(Boolean).join(" · ");
    $("[data-preview]").textContent = inviteText(m, { stamp: false }).replace(/\*\*/g, "");
    $("[data-warn]").hidden = !dup.length;
    $("[data-warn]").textContent = dup.length ? t("Repeated country: {list}.", { list: dup.join(", ") }) : "";
    $("[data-long]").hidden = text.length <= DISCORD_MAX;
    $("[data-long]").textContent = t("{n} characters: Discord accepts up to {max} in one message.", { n: text.length, max: DISCORD_MAX });
    root.querySelectorAll("[data-row]").forEach((tr) => {
      const r = m.rows[tr.dataset.row], s = tr.querySelector("select"), has = !!r.player.trim();
      tr.querySelector("[data-c=country]").classList.toggle("bad", isRepeated(m, r));
      s.disabled = !has;
      const options = has ? [["1", t("Confirmed")], ["0", t("Maybe")]] : [["", t("Free")]];
      s.replaceChildren(...options.map(([v, l]) => new Option(l, v)));
      if (has) s.value = r.sure ? "1" : "0";
    });
  };
  const touch = () => { note(""); disarm(); refresh(); changed(); };

  root.addEventListener("input", (e) => {
    const { f, c } = e.target.dataset, tr = e.target.closest("[data-row]");
    if (f) m[f] = e.target.value;
    else if (c && tr) m.rows[tr.dataset.row][c] = c === "sure" ? e.target.value === "1" : e.target.value;
    else return;
    touch();
  });
  const redrawRows = () => { $("tbody").innerHTML = m.rows.map(rowHtml).join(""); $("[data-add]").disabled = m.rows.length >= MAX.rows; touch(); };
  const resetBtn = $("[data-reset]");
  let armed = false;
  function disarm() { armed = false; resetBtn.textContent = t("Start over"); }
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if ("add" in b.dataset) {
      m.rows.push(newRow());
      redrawRows();
      $("tbody tr:last-child input").focus();
    } else if ("remove" in b.dataset) {
      const i = Number(b.closest("tr").dataset.row);
      m.rows.splice(i, 1);
      redrawRows();
      (root.querySelectorAll("[data-remove]")[Math.min(i, m.rows.length - 1)] ?? $("[data-add]")).focus();
    } else if ("golive" in b.dataset) {
      if (!counts(m).total) return note(t("Add at least one country first."));
      b.disabled = true;
      const problem = await golive();
      if (problem) { note(problem); b.disabled = false; }
    } else if ("reset" in b.dataset) {
      if (armed || blank()) return reset();
      armed = true;
      b.textContent = t("Click again to erase this match");
    } else if (b.dataset.copy) {
      const isLink = b.dataset.copy === "link";
      const ok = await copy(isLink ? link(m) : inviteText(m));
      note(!ok ? t("The browser did not allow copying.") : isLink ? t("Link copied. It shows the match as it is now.") : t("Invitation copied. Paste it in Discord."));
    }
  });
  refresh();
}

/** The page a link opens. m: the match, or null when the link is damaged. */
export function renderShared(m) {
  const top = `<p class="kick"><a href="#" data-home>Victoria 3 Overseer</a> · ${t("match invitation")}</p>`;
  if (!m) {
    return `<div class="shared"><header>${top}<h1>${t("This link is damaged")}</h1></header>
      <p>${t("Part of the address is missing or was changed. Ask the organizer for the link again.")}</p>
      <div class="macts"><button class="btn alt" type="button" data-home>${t("Open the Overseer")}</button></div></div>`;
  }
  const c = counts(m), rows = m.rows.filter((r) => r.player.trim() || r.country.trim());
  const facts = [m.version.trim() && t("Version {v}", { v: esc(m.version.trim()) }), esc(m.mods.trim()),
    c.total ? (c.free ? tn("{n} country is free", "{n} countries are free", c.free) : t("No country is free")) : ""].filter(Boolean).join(" · ");
  const cls = (r) => (!r.player.trim() ? "dn" : r.sure ? "up" : "maybe");
  return `<div class="shared"><header>${top}<h1>${esc(m.name.trim() || t("Victoria 3 match"))}</h1>
    <p class="dateline">${esc(whenText(m))}${m.date ? ` (${t("your time")})` : ""}</p></header>
    ${facts ? `<p>${facts}</p>` : ""}
    ${rows.length ? `<section class="card"><h3>${t("Countries")}</h3><table><thead><tr><th scope="col">${t("Country")}</th><th scope="col">${t("Player")}</th><th scope="col">${t("Status")}</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b>${esc(r.country.trim() || t("Country to be decided"))}</b></td><td>${esc(r.player.trim() || t("Nobody yet"))}</td><td class="${cls(r)}">${statusText(r)}</td></tr>`).join("")}</tbody></table></section>` : ""}
    ${m.rules.trim() ? `<section class="card"><h3>${t("Table rules")}</h3><p class="rulestext">${esc(m.rules.trim())}</p></section>` : ""}
    <div class="macts"><a class="btn" href="${DISCORD}" target="_blank" rel="noopener noreferrer">${t("Ask for a country on Discord")}</a>
      <button class="btn alt" type="button" data-edit>${t("Copy to edit")}</button></div>
    <p class="mnote" role="status" data-note></p>
    <p class="note">${t("This page is a copy from when the link was made. If the organizer changes something, they send a new link.")}</p></div>`;
}

/** home(): leave the invitation; edit(): make it this browser's match; mustAsk: that would replace one already there. */
export function bindShared(root, { home, edit, mustAsk }) {
  root.querySelectorAll("[data-home]").forEach((b) => b.addEventListener("click", (e) => { e.preventDefault(); home(); }));
  let armed = !mustAsk;
  root.querySelector("[data-edit]")?.addEventListener("click", (e) => {
    if (armed) return edit();
    armed = true;
    e.target.textContent = t("Replace my match");
    root.querySelector("[data-note]").textContent = t("You are already organizing a match in this browser. Click again to replace it with this one.");
  });
}
