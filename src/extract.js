// Pure functions: jomini query results (plain JS subtrees) → Model parts.
// No I/O, no jomini dependency, so they can be tested on hand-made objects.

/** Clausewitz duplicate keys come back as arrays; single values do not. */
export function asArray(x) {
  if (x === undefined || x === null) return [];
  return Array.isArray(x) ? x : [x];
}

const isObj = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const num = (x) => (typeof x === "number" ? x : null);
const pick = (o, k) => (isObj(o) && k in o ? o[k] : null);

/**
 * Iterate a Clausewitz `database={ id={…} id=none … }` as [id, object] pairs.
 * Skips `none` placeholders; a duplicated id (array) yields each object.
 */
export function* entries(db) {
  if (!isObj(db)) return;
  for (const [id, v] of Object.entries(db)) {
    for (const o of asArray(v)) if (isObj(o)) yield [Number(id), o];
  }
}

/** Game date as "Y.M.D" from a jomini Date / ISO string / raw "Y.M.D(.H)" string. */
export function gameDate(x) {
  if (x instanceof Date) x = isNaN(x) ? null : x.toISOString();
  if (typeof x !== "string") return null;
  let m = /^([+-]?\d+)-(\d{2})-(\d{2})T/.exec(x);
  if (m) return `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}`;
  m = /^(-?\d+)\.(\d+)\.(\d+)/.exec(x);
  if (m) return `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}`;
  return null;
}

/** Trend series: channels["0"].values is a ring buffer; `index` is the oldest slot. */
export function rotateSeries(s) {
  const ch = pick(pick(s, "channels"), "0");
  const v = asArray(pick(ch, "values")).filter((x) => typeof x === "number");
  if (!v.length) return [];
  const i = (Number(pick(ch, "index")) || 0) % v.length;
  return v.slice(i).concat(v.slice(0, i));
}

/** player_manager → first player's country id, or null. */
export function extractPlayerId(pm) {
  for (const [, p] of entries(pick(pm, "database"))) {
    if (typeof p.country === "number") return p.country;
  }
  return null;
}

export function extractMeta(meta) {
  const flag = pick(meta, "flag");
  return {
    name: pick(meta, "name"),
    date: gameDate(pick(meta, "game_date")),
    version: pick(meta, "version"),
    rank: pick(meta, "rank"),
    flagColors: [pick(flag, "color1"), pick(flag, "color2")],
  };
}

/** country_manager.database → {id: tag} */
export function extractTags(db) {
  const tags = {};
  for (const [id, c] of entries(db)) if (typeof c.definition === "string") tags[id] = c.definition;
  return tags;
}

const goodsValues = (report) => {
  const out = {};
  for (const [k, g] of Object.entries(pick(report, "goods") ?? {})) {
    if (isObj(g) && typeof g.value === "number") out[Number(k)] = g.value;
  }
  return out;
};

const flatCategories = (d) => {
  const out = {};
  if (!isObj(d)) return out;
  for (const [cat, v] of Object.entries(d)) out[cat] = isObj(pick(v, "values")) ? { ...v.values } : {};
  return out;
};

/** country_manager.database.<player> → Model.country */
export function extractCountry(c) {
  const b = pick(c, "budget");
  const cbb = pick(b, "country_building_budget");
  const pop = isObj(pick(c, "pop_statistics")) ? { ...c.pop_statistics } : {};
  delete pop.population_by_strata;
  const queue = asArray(pick(pick(c, "private_queue"), "construction_elements"));
  return {
    government: pick(c, "government"),
    budget: {
      weeklyIncome: asArray(pick(b, "weekly_income")),
      weeklyExpenses: asArray(pick(b, "weekly_expenses")),
      credit: num(pick(b, "credit")),
      principal: num(pick(b, "principal")),
      money: num(pick(b, "money")),
      investmentPool: num(pick(b, "investment_pool")),
      baseWage: num(pick(b, "base_wage")),
      avgProductivity: num(pick(b, "average_productivity")),
      bld: {
        income: num(pick(cbb, "income")),
        expense: num(pick(cbb, "expense")),
        incomes: flatCategories(pick(cbb, "incomes")),
        expenses: flatCategories(pick(cbb, "expenses")),
      },
      investment: isObj(pick(b, "investment")) ? { ...b.investment } : {},
    },
    prices: goodsValues(pick(b, "current_price_report")),
    prevPrices: goodsValues(pick(b, "previous_price_report")),
    pop,
    taxedGoods: asArray(pick(c, "taxed_goods")),
    privateQueue: queue.filter(isObj).map((e) => ({
      type: pick(e, "type"),
      state: pick(e, "state"),
      left: num(pick(e, "construction_left")),
    })),
    series: {
      gdp: rotateSeries(pick(c, "gdp")),
      prestige: rotateSeries(pick(c, "prestige")),
      literacy: rotateSeries(pick(c, "literacy")),
      sol: rotateSeries(pick(c, "avgsoltrend")),
    },
  };
}

/**
 * One state block → Model state. Pop counts absent from pop_statistics are 0
 * (the game omits zero values); land/infra fields absent stay null.
 */
export function extractState(id, s) {
  const ps = pick(s, "pop_statistics") ?? {};
  const cnt = (k) => num(ps[k]) ?? 0;
  return {
    id,
    region: pick(s, "region"),
    infra: num(pick(s, "infrastructure")),
    infraUse: num(pick(s, "infrastructure_usage")),
    arable: num(pick(s, "arable_land")),
    incorporation: num(pick(s, "incorporation")),
    lower: cnt("population_lower_strata"),
    middle: cnt("population_middle_strata"),
    upper: cnt("population_upper_strata"),
    radicals: cnt("population_radicals"),
    loyalists: cnt("population_loyalists"),
    unemployed: cnt("population_unemployed_workforce"),
  };
}

/** building_manager.database → buildings located in the given states. */
export function extractBuildings(db, stateIds) {
  const out = [];
  for (const [, b] of entries(db)) {
    if (!stateIds.has(b.state)) continue;
    out.push({ b: pick(b, "building"), state: b.state, levels: num(pick(b, "levels")), profit: num(pick(b, "profit_after_reserves")) });
  }
  return out;
}

export function extractIgs(db, pid) {
  const out = [];
  for (const [, g] of entries(db)) {
    if (g.country !== pid) continue;
    out.push({
      definition: pick(g, "definition") ?? pick(g, "name"),
      clout: num(pick(g, "clout")),
      approval: num(pick(g, "approval")),
      inGovernment: pick(g, "in_government") === true,
      enabledTraits: asArray(pick(g, "enabled_traits")),
    });
  }
  return out;
}

/** laws.database → keys of the player's laws in force (active=yes). */
export function extractLaws(db, pid) {
  const out = [];
  for (const [, l] of entries(db)) if (l.country === pid && l.active === true) out.push(l.law);
  return out;
}

export function extractMovements(db, pid) {
  const out = [];
  for (const [id, m] of entries(db)) {
    if (m.country !== pid) continue;
    out.push({ id, ideology: pick(m, "ideology"), radicalism: num(pick(m, "radicalism")) ?? 0 });
  }
  return out;
}

export function extractRelations(db, pid) {
  const out = [];
  for (const [, r] of entries(db)) {
    const a = pick(pick(r, "first"), "country");
    const c = pick(pick(r, "second"), "country");
    if (a !== pid && c !== pid) continue;
    out.push({ other: a === pid ? c : a, relations: num(pick(r, "relations")) ?? 0 });
  }
  return out;
}

export function extractPacts(db, pid) {
  const out = [];
  for (const [, p] of entries(db)) {
    const t = pick(p, "targets");
    const first = pick(t, "first"), second = pick(t, "second");
    if (first !== pid && second !== pid) continue;
    out.push({ first, second, action: pick(p, "action"), start: gameDate(pick(p, "start_date")) });
  }
  return out;
}

/** country_rankings.country_rankings → great powers. */
export function extractGreatPowers(list) {
  return asArray(list)
    .filter((r) => isObj(r) && r.rank === "great_power")
    .map((r) => ({ country: r.country, score: num(r.score), prestige: num(r.prestige) }));
}

/** war_manager.database ids of live (not dead) wars that the player takes part in. */
export function playerWars(db, pid) {
  const out = [];
  for (const [id, w] of entries(db)) {
    if (w.dead === true) continue;
    if (asArray(w.war_participants).some((p) => isObj(p) && p.country === pid)) out.push([id, w]);
  }
  return out;
}

/** Side of a country in a diplomatic play: "initiator" | "target" | null. */
function sideIn(play, country) {
  for (const r of asArray(pick(play, "country_records"))) {
    if (isObj(r) && r.country === country && typeof r.side === "string") return r.side;
  }
  if (pick(play, "initiator") === country || asArray(pick(play, "initiators")).includes(country)) return "initiator";
  if (pick(play, "target") === country || asArray(pick(play, "targets")).includes(country)) return "target";
  return null;
}

/** wars: [[id, war]] from playerWars; plays: {playId: play} */
export function extractWars(wars, plays) {
  return wars.map(([id, w]) => ({
    id,
    sides: asArray(w.war_participants).filter(isObj).map((p) => ({
      country: p.country,
      side: sideIn(plays[p.diplomatic_play ?? w.diplomatic_play], p.country),
      warSupport: num(p.war_support),
    })),
  }));
}
