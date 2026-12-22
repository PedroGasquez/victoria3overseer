// A live match: the organizer's page and the players' page. The parts that change while others
// use it are redrawn by update(); the fields being typed in are left alone.
import { t, esc } from "./common.js";
import { locale } from "../i18n.js";
import { COUNTRIES, MAX, whenText, counts, repeated, statusText } from "../match.js";
import { detailFields } from "./match.js";
import { renderWorldMap, bindWorldMap, swatch } from "./worldmap.js";

const day = (ms) => new Date(ms).toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" });

/** "2 hours ago", by this computer's clock. */
export function ago(ms, now = Date.now()) {
  const s = Math.max(0, (now - ms) / 1000), f = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  if (s < 60) return f.format(0, "second");
  if (s < 3600) return f.format(-Math.floor(s / 60), "minute");
  if (s < 86400) return f.format(-Math.floor(s / 3600), "hour");
  return f.format(-Math.floor(s / 86400), "day");
}

const cls = (r) => (!r.player ? "dn" : r.sure ? "up" : "maybe");
const country = (r) => `<b>${esc(r.country.trim() || t("Country to be decided"))}</b>`;

function ownerRow(r, sw) {
  const act = r.player
    ? `<button class="chip" type="button" data-op="free" data-seat="${r.seat}">${t("Take out")}</button>`
    : `<button class="chip" type="button" data-op="remove" data-seat="${r.seat}">${t("Remove country")}</button>`;
  const who = r.player ? esc(r.player)
    : `<form class="assign" data-seat="${r.seat}"><input maxlength="${MAX.player}" aria-label="${esc(t("Reserve for"))}" placeholder="${esc(t("Reserve for…"))}"><button class="chip" type="submit">OK</button></form>`;
  return `<li><span class="lc">${sw}${country(r)}</span><span class="lw">${who}${r.player && r.joined ? `<small>${esc(ago(r.joined))}</small>` : ""}</span><span class="ls ${cls(r)}">${statusText(r)}</span><span class="la">${act}</span></li>`;
}

function playerRow(r, free, sw) {
  const who = r.player ? esc(r.player) + (r.mine ? ` (${t("you")})` : "") : t("Nobody yet");
  const end = !r.player && free ? `<button class="btn" type="button" data-op="take" data-seat="${r.seat}">${t("Pick")}</button>` : statusText(r);
  return `<li><span class="lc">${sw}${country(r)}</span><span class="lw">${who}</span><span class="ls ${cls(r)}">${end}</span></li>`;
}

const head = (kick = "") => `<header class="mhead"><div>${kick}<p class="onair" data-state></p><h1 data-title></h1><p class="dateline" data-sum></p></div></header>
  <p class="mnote" role="status" data-note></p>`;
const home = () => `<p class="kick"><a href="#" data-home>Victoria 3 Overseer</a> · ${t("match invitation")}</p>`;

export function renderLive(m, { nick = "" } = {}) {
  const list = `<section class="card"><h3>${t("Players and countries")}</h3><p class="mwarn" data-warn hidden></p><ul class="seats${m.owner ? " own" : ""}" data-seats></ul>
    ${m.owner ? `<form class="addseat" data-addseat><input maxlength="${MAX.country}" list="countries" aria-label="${esc(t("Country"))}" placeholder="${esc(t("Country"))}"><button class="btn alt" type="submit">${t("Add country")}</button></form>
    <datalist id="countries">${COUNTRIES.map((c) => `<option value="${esc(t(c))}"></option>`).join("")}</datalist>` : ""}</section>`;
  const rules = `<section class="card" data-rulescard><h3>${t("Table rules")}</h3><p class="rulestext" data-rules></p></section>`;
  if (!m.owner) {
    return `<div class="shared">${head(home())}
      <section class="card" data-nickcard><label class="fld">${t("Your nickname")}<input data-nick maxlength="${MAX.player}" value="${esc(nick)}" autocomplete="nickname"></label>
        <p class="note">${t("Then press Pick on the country you want. One country per person.")}</p></section>
      <section class="minebox" data-mine hidden><p><b data-minetext></b></p><button class="btn alt" type="button" data-op="sure"></button><button class="btn alt" type="button" data-op="leave">${t("Leave country")}</button></section>
      ${renderWorldMap()}${list}${rules}<p class="note" data-privacy></p></div>`;
  }
  return `${head()}<div class="grid g21"><div class="grid">${renderWorldMap()}${list}
      <section class="card"><h3>${t("Details and rules")}</h3><p class="rulestext" data-rules></p>
        <button class="btn alt more" type="button" data-op="edit">${t("Change details and rules")}</button><form class="flds" data-details hidden></form></section></div>
    <div class="grid"><section class="card"><h3>${t("Match links")}</h3>
        <h4>${t("For the players")}</h4><p>${t("Whoever opens it picks a free country. The link stays the same when you change the match.")}</p>
        <div class="macts"><button class="btn" type="button" data-copy="invite">${t("Copy invitation with link")}</button><button class="btn alt" type="button" data-copy="link">${t("Copy link only")}</button></div>
        <h4>${t("Only for you")}</h4><p class="warntext">${t("Whoever has this link controls the match. Keep it to edit on another device, and send it to nobody. It cannot be recovered.")}</p>
        <div class="macts"><button class="btn alt" type="button" data-copy="secret">${t("Copy secret link")}</button></div></section>
      <section class="card"><h3>${t("Finish")}</h3><p data-privacy></p><button class="btn alt" type="button" data-op="erase">${t("Erase now")}</button></section></div></div>`;
}

/**
 * act(op, args) → Promise (rejects with a message to show); copy(what) → Promise<message>.
 * → {update(m), offline(message|null)}
 */
export function bindLive(root, first, { act, copy, home: goHome }) {
  const $ = (s) => root.querySelector(s);
  const map = bindWorldMap(root);
  let m = first, busy = false, armed = null, seats = {};
  const note = (s, bad = false) => { const n = $("[data-note]"); n.textContent = s; n.classList.toggle("bad", bad); };
  const text = (s, v) => { const el = $(s); if (el && el.textContent !== v) el.textContent = v; };

  function drawSeats() {
    const box = $("[data-seats]"), at = document.activeElement, li = box.contains(at) ? at.closest("[data-seat]") : null;
    const kept = m.owner ? [...box.querySelectorAll(".assign input")].filter((i) => i.value).map((i) => [i.form.dataset.seat, i.value]) : [];
    const free = !m.rows.some((r) => r.mine);
    box.innerHTML = m.rows.map((r) => (m.owner ? ownerRow(r, swatch(seats, r)) : playerRow(r, free, swatch(seats, r)))).join("") || `<li>${t("No countries yet.")}</li>`;
    for (const [seat, v] of kept) { const i = box.querySelector(`.assign[data-seat="${seat}"] input`); if (i) i.value = v; }
    if (li) {
      const again = box.querySelector(`[data-seat="${li.dataset.seat}"]`);
      (at.tagName === "INPUT" ? again?.querySelector("input") : again?.tagName === "FORM" ? again.querySelector("button") : again)?.focus();
    }
    armed = null;
  }
  function draw() {
    const c = counts(m), dup = repeated(m), mine = m.rows.find((r) => r.mine);
    text("[data-title]", m.name.trim() || t("Victoria 3 match"));
    text("[data-sum]", [whenText(m) + (m.date && !m.owner ? ` (${t("your time")})` : ""), m.version && t("Version {v}", { v: m.version }), m.mods].filter(Boolean).join(" · "));
    text("[data-state]", t("Live match") + (c.total ? " · " + t("{taken} of {total} countries with a player", c) : ""));
    text("[data-rules]", m.rules || (m.owner ? t("No rules written.") : ""));
    if ($("[data-rulescard]")) $("[data-rulescard]").hidden = !m.rules;
    $("[data-warn]").hidden = !dup.length || !m.owner;
    text("[data-warn]", t("Repeated country: {list}.", { list: dup.join(", ") }));
    const until = m.expires ? day(m.expires) : "";
    text("[data-privacy]", m.owner ? t("The match erases itself on {date}: 30 days after its start, or after your last change to the details.", { date: until })
      : t("Your nickname and country are stored until the match is erased, on {date}. Anyone with the link can see them. To get out before that, use Leave country.", { date: until }));
    if (!m.owner) {
      $("[data-nickcard]").hidden = !!mine;
      $("[data-mine]").hidden = !mine;
      if (mine) {
        text("[data-minetext]", t("{name}, you play {country}.", { name: mine.player, country: mine.country || t("Country to be decided") }));
        text("[data-op=sure]", mine.sure ? t("Change to Maybe") : t("Confirm"));
      }
    }
    seats = map.update(m);
    drawSeats();
  }

  async function run(op, args, done = "") {
    if (busy) return false;
    busy = true;
    root.setAttribute("aria-busy", "true");
    try {
      const next = await act(op, args);
      if (next) { m = next; draw(); }
      note(done);
      return true;
    } catch (e) {
      note(e.message, true);
      return false;
    } finally {
      busy = false;
      root.removeAttribute("aria-busy");
    }
  }
  /** First click asks, second one does. */
  const twice = (b, ask) => {
    if (armed === b) { armed = null; return true; }
    armed = b;
    b.textContent = ask;
    return false;
  };

  root.addEventListener("click", async (e) => {
    if (e.target.closest("[data-home]")) { e.preventDefault(); return goHome(); }
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.copy) return note(await copy(b.dataset.copy, m));
    const seat = Number(b.dataset.seat);
    switch (b.dataset.op) {
      case "take": {
        const nick = $("[data-nick]").value.trim();
        if (await run("take", { seat, nick }, t("The country is yours."))) $("[data-op=sure]").focus();
        else if (!nick) $("[data-nick]").focus();
        break;
      }
      case "sure": run("sure", { sure: !m.rows.find((r) => r.mine)?.sure }); break;
      case "leave": if (await run("leave", {}, t("You left the country."))) $("[data-nick]").focus(); break;
      case "free": if (twice(b, t("Click again"))) run("free", { seat }); break;
      case "remove": run("remove", { seat }); break;
      case "addfrommap": run("add", { country: t(b.dataset.country) }); break;
      case "erase": if (twice(b, t("Click again to erase for everyone"))) run("erase", {}); break;
      case "edit": {
        const f = $("[data-details]");
        f.innerHTML = detailFields(m) + `<label class="fld">${t("Table rules")}<textarea class="rules" data-f="rules" maxlength="${MAX.rules}">${esc(m.rules)}</textarea></label>
          <div class="macts"><button class="btn" type="submit">${t("Save")}</button><button class="btn alt" type="button" data-op="cancel">${t("Cancel")}</button></div>`;
        f.hidden = false; b.hidden = true;
        f.querySelector("input").focus();
        break;
      }
      case "cancel": $("[data-details]").hidden = true; $("[data-op=edit]").hidden = false; $("[data-op=edit]").focus(); break;
    }
  });
  root.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.matches("[data-details]")) {
      const patch = Object.fromEntries([...f.querySelectorAll("[data-f]")].map((i) => [i.dataset.f, i.value]));
      if (await run("details", { ...m, ...patch }, t("Saved."))) { f.hidden = true; $("[data-op=edit]").hidden = false; $("[data-op=edit]").focus(); }
    } else if (f.matches("[data-addseat]")) {
      const i = f.querySelector("input");
      if (i.value.trim() && await run("add", { country: i.value.trim() })) { i.value = ""; i.focus(); }
    } else if (f.matches(".assign")) {
      const i = f.querySelector("input"), player = i.value.trim();
      if (player) await run("assign", { seat: Number(f.dataset.seat), player });
    }
  });
  draw();
  let down = false;
  return {
    busy: () => busy,
    update(next) {
      if (busy || next.rev < m.rev) return;
      const lost = m.rows.some((r) => r.mine) && !next.rows.some((r) => r.mine);
      m = next;
      draw();
      if (lost) note(t("The organizer freed your country."), true);
    },
    /** Show that the database stopped answering, or that it is back. */
    offline(message) {
      if (message) { down = true; $("[data-state]").classList.add("off"); text("[data-state]", message); }
      else if (down) { down = false; $("[data-state]").classList.remove("off"); draw(); }
    },
  };
}

/** Shown while it loads, or when it cannot be shown. again: offer to retry. */
export const renderLiveMessage = (title, detail = "", again = false) => `<div class="shared"><header>${home()}<h1>${esc(title)}</h1></header>${detail ? `<p>${esc(detail)}</p>` : ""}
  <div class="macts">${again ? `<button class="btn" type="button" data-again>${t("Try again")}</button>` : ""}<button class="btn alt" type="button" data-home>${t("Open the Overseer")}</button></div></div>`;
