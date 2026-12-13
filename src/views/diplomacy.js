import { escNames, esc, fmt, has, last, bar, countryName, playerTag, NOT_IN_SAVE } from "./common.js";

const PACT = {
  puppet: "Puppet", colony: "Colony", rivalry: "Rivalry", embargo: "Embargo",
  increase_relations: "Improving relations", damage_relations: "Damaging relations",
  da_overlord_grant_investment_rights: "Investment rights",
};
const SIDE = { initiator: "Initiator", target: "Target" };

export function render(model, names) {
  const N = escNames(names);
  const me = model.playerId;
  const tag = (id) => countryName(model, names, id);
  const meName = esc(playerTag(model) ? names.country(playerTag(model)) : model.meta?.name ?? `#${me}`);
  const pacts = model.pacts ?? [];
  const subj = pacts.filter((p) => p.first === me && /puppet|colony/.test(p.action ?? ""));
  const rel = [...(model.relations ?? [])].sort((a, b) => b.relations - a.relations);
  const relShown = rel.length > 12 ? [...rel.slice(0, 6), null, ...rel.slice(-6)] : rel;
  const gp = [...(model.greatPowers ?? [])].sort((a, b) => (a.score ?? 0) - (b.score ?? 0));
  const prestigeNow = last(model.country?.series?.prestige);
  const wars = model.wars ?? [];

  const warHtml = wars.length
    ? wars.map((w) => `<table style="margin-bottom:12px"><tr><th>Country</th><th>Side</th><th class="n">War support</th></tr>${(w.sides ?? []).map((s) => `<tr ${s.country === me ? 'style="background:rgba(217,165,32,.25)"' : ""}><td>${s.country === me ? `<b>${meName} (you)</b>` : tag(s.country)}</td><td>${SIDE[s.side] ?? NOT_IN_SAVE}</td><td class="n">${fmt(s.warSupport)}</td></tr>`).join("")}</table>`).join("")
    : `<div class="note" style="margin:0">${meName} is not at war in this save.</div>`;

  return `<div class="grid g3">
 <div class="card"><h3>Great powers<span>${gp.length}</span></h3><table><tr><th>#</th><th>Country</th><th class="n">Prestige</th></tr>${gp.map((r) => `<tr ${r.country === me ? 'style="background:rgba(217,165,32,.25)"' : ""}><td>${fmt(r.score)}</td><td>${r.country === me ? `<b>${meName} (you)</b>` : tag(r.country)}</td><td class="n">${fmt(r.country === me && has(prestigeNow) ? prestigeNow : r.prestige)}</td></tr>`).join("")}</table></div>
 <div class="card"><h3>Pacts &amp; actions<span>${pacts.length}</span></h3><table>${pacts.map((p) => {
    const mine = p.first === me;
    return `<tr><td>${PACT[p.action] ?? N.key(p.action)}</td><td>${mine ? "→" : "←"} ${tag(mine ? p.second : p.first)}</td><td class="n" style="font-size:11px">${esc(p.start ?? NOT_IN_SAVE)}</td></tr>`;
  }).join("")}</table>
 <div class="note">${subj.length} subjects${subj.length ? ` (${subj.map((p) => tag(p.second)).join(", ")})` : ""}. ← means they act on you.</div></div>
 <div class="card"><h3>Relations<span>best &amp; worst</span></h3><table>${relShown.map((r) => r
    ? `<tr><td>${tag(r.other)}</td><td style="width:50%">${bar(Math.abs(r.relations) / 100, r.relations < 0 ? "r" : "")}</td><td class="n ${r.relations < 0 ? "dn" : "up"}">${r.relations > 0 ? "+" : ""}${r.relations.toFixed(0)}</td></tr>`
    : `<tr><td colspan=3 style="text-align:center;color:var(--muted)">⋯</td></tr>`).join("")}</table></div>
</div>
<div class="card" style="margin-top:22px"><h3>Wars<span>${wars.length} involving you</span></h3>${warHtml}</div>`;
}
