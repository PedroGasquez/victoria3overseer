import { escNames, pct, has, ratio, bar, igsByClout, NOT_IN_SAVE } from "./common.js";

const LAW_GROUPS = [
  ["Power", /monarchy|oligarchy|autocracy|republic|suffrage|census|elected_bureaucrats|appointed|hereditary|technocracy/],
  ["Economy", /laissez|interventionism|command|cooperative|free_trade|protectionism|mercantilism|isolationism|taxation|land_tax|consumption|latifund|tenant|homestead|serfdom|collectiv/],
  ["Rights & society", /liberties|outlawed|censorship|assembly|right_of|workers|child|women|social_security|poor_laws|police|schools|health|slavery|migration|national_supremacy|racial|cultural|multicultural|religion|secular|freedom_of/],
  ["Military & colonial", /army|navy|colonial|conscription|militia|mercen/],
];

const approval = (a) => (has(a) ? (a > 0 ? "+" : "") + a : NOT_IN_SAVE);

export function render(model, names) {
  const N = escNames(names);
  const laws = (model.laws ?? []).filter((l) => typeof l === "string");
  const grouped = {};
  for (const l of laws) {
    const g = (LAW_GROUPS.find((x) => x[1].test(l)) ?? ["Other"])[0];
    (grouped[g] ??= []).push(l);
  }
  const igs = igsByClout(model);
  const top = igs[0]?.clout ?? null;
  const movements = [...(model.movements ?? [])].sort((a, b) => (b.radicalism ?? 0) - (a.radicalism ?? 0));

  return `<div class="grid g12">
 <div class="card"><h3>Laws in force<span>${laws.length}</span></h3>${Object.entries(grouped).map(([g, ls]) => `<div class="lawgrp"><b>${g.replace("&", "&amp;")}</b>${ls.map((l) => `<span class="pill">${N.key(l)}</span>`).join("")}</div>`).join("") || `<div class="note" style="margin:0">None in force.</div>`}</div>
 <div class="card"><h3>Interest groups<span>by clout</span></h3>
 <table><tr><th>Group</th><th></th><th>Clout</th><th class="n"></th><th class="n">Approval</th><th>Traits enabled</th></tr>
 ${igs.map((i) => `<tr><td><b>${N.key(i.definition)}</b></td><td>${i.inGovernment ? '<span class="pill gov">gov</span>' : ""}</td><td style="width:20%">${bar(ratio(i.clout, top), i.inGovernment ? "" : "y")}</td><td class="n">${pct(i.clout)}</td><td class="n ${has(i.approval) ? (i.approval < 0 ? "dn" : i.approval >= 5 ? "up" : "") : ""}">${approval(i.approval)}</td><td style="font-size:12px">${(i.enabledTraits ?? []).map((t) => N.key(t)).join(", ") || "–"}</td></tr>`).join("")}</table>
 <h3 style="margin:18px -16px 10px">Political movements<span>${movements.length}</span></h3>
 <table><tr><th>Movement</th><th>Radicalism</th><th class="n"></th></tr>${movements.map((m) => `<tr><td>${N.key(m.ideology)}</td><td style="width:45%">${bar(m.radicalism, "r")}</td><td class="n">${pct(m.radicalism)}</td></tr>`).join("")}</table></div>
</div>`;
}
