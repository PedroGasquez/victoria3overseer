import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLocalisation, parseGoods, parseGoodsOrder, Names } from "../src/gamefiles.js";
import { tidy } from "../src/names.js";

const YML = `﻿l_english:
 # a comment
 building_university:0 "University"
 STATE_NEW_CASTILE:0 "New Castile"
 SPA:0 "Spain"
 ig_armed_forces: "Armed Forces"
 law_monarchy:0 "Monarchy"
 quoted:0 "He said \\"hi\\""
 ref:0 "The $building_university$ of $MISSING$ town"
 script:0 "[Scope.GetName] of #bold power#! and #R red#!"
`;

test("parseLocalisation basics", () => {
  const l = parseLocalisation(YML);
  assert.equal(l.building_university, "University");
  assert.equal(l.STATE_NEW_CASTILE, "New Castile");
  assert.equal(l.SPA, "Spain");
  assert.equal(l.ig_armed_forces, "Armed Forces");
  assert.equal(l.quoted, 'He said "hi"');
  assert.equal(l.ref, "The University of  town");
  assert.equal(l.script, " of power and red");
  assert.equal(l["l_english"], undefined);
});

const GOODS = `# comment
ammunition = {
\ttexture = "gfx/x.dds"
\tcost = 50
\tcategory = military
}
small_arms = { # trailing
\tcost = 40
\tsub = { a = 1 }
}
grain = {
\ttexture = "gfx/g.dds"
}
`;

test("parseGoods / parseGoodsOrder", () => {
  assert.deepEqual(parseGoods(GOODS), [
    { key: "ammunition", cost: 50 },
    { key: "small_arms", cost: 40 },
    { key: "grain", cost: null },
  ]);
  assert.deepEqual(parseGoodsOrder(GOODS), ["ammunition", "small_arms", "grain"]);
});

test("tidy", () => {
  assert.equal(tidy("building_iron_mine"), "Iron Mine");
  assert.equal(tidy("STATE_NEW_CASTILE"), "New Castile");
  assert.equal(tidy("ig_trait_foo_bar"), "Foo Bar");
  assert.equal(tidy("PM_x"), "X");
  assert.equal(tidy("law_monarchy"), "Monarchy");
});

test("Names with empty inputs", () => {
  const n = new Names();
  assert.equal(n.key("building_iron_mine"), "Iron Mine");
  assert.equal(n.good(3), "Good #3");
  assert.equal(n.goodBase(3), null);
  assert.equal(n.country("SPA"), "SPA");
  assert.equal(n.state("STATE_NEW_CASTILE"), "New Castile");
});

test("Names with data", () => {
  const n = new Names(parseLocalisation(YML), parseGoods(GOODS));
  assert.equal(n.key("building_university"), "University");
  assert.equal(n.country("SPA"), "Spain");
  assert.equal(n.state("STATE_NEW_CASTILE"), "New Castile");
  assert.equal(n.good(1), "Small Arms");
  assert.equal(n.goodBase(0), 50);
  assert.equal(n.goodBase(2), null);
  assert.equal(n.good(9), "Good #9");
});

test("parseGoods one-line block", () => {
  assert.deepEqual(parseGoods("a = { cost = 7 }\nb = { cost = 2.5}"), [
    { key: "a", cost: 7 }, { key: "b", cost: 2.5 },
  ]);
});

test("mergeLocalisation: later files win, $KEY$ resolves across files", async () => {
  const { mergeLocalisation } = await import("../src/gamefiles.js");
  const a = `﻿l_english:\n ESP:0 "Spain"\n a_ref:0 "Kingdom of $ESP$"\n x:0 "old"\n`;
  const b = `﻿l_english:\n ESP:0 "España"\n x:0 "new"\n b_ref:0 "Ref to $x$"\n`;
  const l = mergeLocalisation([a, b]);
  assert.equal(l.ESP, "España");
  assert.equal(l.a_ref, "Kingdom of España"); // resolved after merging
  assert.equal(l.x, "new");
  assert.equal(l.b_ref, "Ref to new");
  assert.equal(l.l_english, undefined);
  assert.deepEqual(mergeLocalisation([]), {});
});
