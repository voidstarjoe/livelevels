// Smoke test of the DOM rendering (view.js) with a tiny fake DOM: the cards
// must contain the facts and the analysis computed by the lib modules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createI18n } from "../resources/js/lib/i18n.js";

import { installFakeDom } from "./fakedom.js";

installFakeDom();

const { monCard, boxTable } = await import("../resources/js/view.js");
const snap = JSON.parse(readFileSync(new URL("../../docs/examples/snapshot-v1.json", import.meta.url)));
const en = JSON.parse(readFileSync(new URL("../resources/i18n/en.json", import.meta.url)));
const { t } = createI18n({ en }, "en");

test("party card: stats rows, EXP bar, facts, analysis", () => {
  const card = monCard(snap.party[0], "#1", { snap, t, own: true, battle: null, pokerusNote: false });
  const text = card.textContent;
  for (const want of ["PIDGEY", "Lv.13", "Docile", "Next", "Lv.14", "EXP", "220/351 to Lv.14", "62%", "Hidden Power",
    "KEEN EYE", "Analysis (as PIDGEOT, physical attacker):", "Verdict"]) {
    assert.ok(text.includes(want), `missing "${want}" in: ${text.slice(0, 300)}`);
  }
  assert.ok(!text.includes("EV yield on KO"), "own Pokemon: no EV yield line");
  assert.ok(!text.includes("[object"), "no unrendered objects");
  // the IV tier cells carry their color class
  assert.ok(card.findAll((e) => (e.className ?? "").includes("tier-A")).length > 0, "tier classes");
});

test("opponent card in battle: stage and battle rows, EV yield", () => {
  const mon = snap.party[1];
  const battle = { side: "opponent", slot: mon.slot, hp: { current: 9, max: 22 },
    stats: { atk: 12, def: 10, spe: 15, spa: 8, spd: 9 }, stages: { atk: 0, def: -2, spe: 0, spa: 0, spd: 0, acc: 0, eva: 1 } };
  const text = monCard(mon, "Foe #2", { snap, t, own: false, battle, pokerusNote: true }).textContent;
  for (const want of ["Stage", "-2", "Battle", "HP = current", "Eva +1", "EV yield on KO", "+1 Spe",
    "x2 if your Pokemon has Pokerus"]) {
    assert.ok(text.includes(want), `missing "${want}"`);
  }
  assert.ok(!text.includes("Next"), "opponent: no projections");
});

test("box table", () => {
  const text = boxTable(snap, snap.party, t).textContent;
  assert.ok(text.includes("PIDGEY") && text.includes("RATTATA"));
});
