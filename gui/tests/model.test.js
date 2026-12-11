import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isCompatible, monSummary, battleSummary, speciesName } from "../resources/js/lib/model.js";

// the contract example (real data from a save)
const snap = JSON.parse(readFileSync(new URL("../../docs/examples/snapshot-v1.json", import.meta.url)));

test("contract version check", () => {
  assert.ok(isCompatible(snap));
  assert.ok(!isCompatible({ ...snap, v: 2 }));
  assert.ok(!isCompatible({ type: "other", v: 1 }));
});

test("species names come from the catalog", () => {
  assert.equal(speciesName(snap, snap.party[0].speciesId), "PIDGEY");
  assert.equal(speciesName(snap, 9999), "#9999");
});

test("mon summary", () => {
  const s = monSummary(snap, snap.party[0]);
  assert.equal(s.slot, 1);
  assert.equal(s.species, "PIDGEY");
  assert.equal(s.level, 13);
  assert.equal(s.ivTotal, 16 + 25 + 26 + 19 + 19 + 1);
  assert.deepEqual(monSummary(snap, { slot: 4, invalid: true }), { slot: 4, invalid: true });
});

test("battle summary resolves the Pokemon on the field", () => {
  assert.equal(battleSummary(snap), null); // the example is outside a battle
  const inBattle = {
    ...snap,
    opponent: { lastBattle: false, party: [snap.party[1]] },
    battle: { kind: "wild", double: false, pending: false, active: [
      { side: "player", position: 0, slot: 1, hp: { current: 30, max: 35 }, stats: {}, stages: { atk: 1 } },
      { side: "opponent", position: 1, slot: 2, hp: { current: 5, max: 22 }, stats: {}, stages: { def: -2 } },
    ] },
  };
  const b = battleSummary(inBattle);
  assert.equal(b.active[0].species, "PIDGEY");
  assert.equal(b.active[1].species, "RATTATA");
  assert.equal(b.active[1].stages.def, -2);
});
