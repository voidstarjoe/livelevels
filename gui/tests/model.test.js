import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isCompatible, monSummary, battleSummary, speciesName, fieldOrder, activeOnField, monOf, opponentNames, opponentTeams } from "../resources/js/lib/model.js";

// the contract example (real data from a save)
import { snap } from "./example.js";

test("contract version check", () => {
  assert.ok(isCompatible(snap));
  assert.ok(!isCompatible({ ...snap, v: 1 }), "v1: the catalog was in the snapshot");
  assert.ok(!isCompatible({ ...snap, v: 3 }));
  assert.ok(!isCompatible({ type: "other", v: 2 }));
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

test("HP bar like the game: 48 pixels, colors at 1/2 and 1/5", async () => {
  const { hpBar, stageMultiplier } = await import("../resources/js/lib/mechanics.js");
  assert.deepEqual(hpBar(35, 35), { pixels: 48, level: "green" });
  assert.deepEqual(hpBar(18, 35), { pixels: 24, level: "yellow" }, "24 pixels is not above half");
  assert.deepEqual(hpBar(19, 35), { pixels: 26, level: "green" });
  assert.deepEqual(hpBar(7, 35), { pixels: 9, level: "red" });
  assert.deepEqual(hpBar(8, 35), { pixels: 10, level: "yellow" });
  assert.deepEqual(hpBar(1, 300), { pixels: 1, level: "red" }, "at least one pixel while alive");
  assert.deepEqual(hpBar(0, 35), { pixels: 0, level: "empty" });
  assert.equal(stageMultiplier(-6), 0.25);
  assert.equal(stageMultiplier(6), 4);
  assert.equal(stageMultiplier(-1, "acc"), 0.75);
  assert.equal(stageMultiplier(6, "acc"), 3);
});

test("hit chance: attacker accuracy stage minus target evasion stage", async () => {
  const { hitChance } = await import("../resources/js/lib/mechanics.js");
  assert.equal(hitChance(0, 0), 100);
  assert.equal(hitChance(-1, 0), 75);
  assert.equal(hitChance(0, 1), 75);
  assert.equal(hitChance(1, 1), 100);
  assert.equal(hitChance(-6, 6), 33, "clamped to -6");
  assert.equal(hitChance(1, 0), 100, "never above 100");
  assert.equal(hitChance(1, 0, 60), 79, "Hypnosis 60% with Acc +1");
  assert.equal(hitChance(-1, 0, 90), 67, "Rock Slide 90% with Acc -1");
});

test("isShiny: Gen 3 formula", async () => {
  const { isShiny } = await import("../resources/js/lib/mechanics.js");
  assert.equal(isShiny(0x00010001, 0), true, "1 ^ 1 = 0");
  assert.equal(isShiny(0x00010008, 0), false, "1 ^ 8 = 9");
  assert.equal(isShiny(0xFFFF0007, 0), false, "0xFFFF ^ 7");
  assert.equal(isShiny(0xFFFFFFF8, 0x00000000), true, "0xFFFF ^ 0xFFF8 = 7 (high bit set, unsigned)");
  assert.equal(isShiny(1, undefined), false, "unknown otId");
});

test("inNeutralino: neutralino.js alone (normal browser) is not the app", async () => {
  const { inNeutralino } = await import("../resources/js/lib/settings.js");
  assert.equal(inNeutralino(), false);
  globalThis.Neutralino = { init() {} };
  assert.equal(inNeutralino(), false, "script loaded, no NL_* globals: browser");
  globalThis.NL_PORT = 1234;
  assert.equal(inNeutralino(), true, "the app injects NL_PORT");
  delete globalThis.Neutralino; delete globalThis.NL_PORT;
});

test("genderOf: Gen 3 ratio rules", async () => {
  const { genderOf } = await import("../resources/js/lib/mechanics.js");
  assert.equal(genderOf(0x00, 0), "male", "always male");
  assert.equal(genderOf(0xff, 254), "female", "always female");
  assert.equal(genderOf(0x10, 255), null, "genderless");
  assert.equal(genderOf(0x1e, 31), "female", "7:1 species: 30 < 31");
  assert.equal(genderOf(0x1f, 31), "male", "31 is not < 31");
  assert.equal(genderOf(0xffffff7e, 127), "female", "only the low byte counts (126)");
  assert.equal(genderOf(1, undefined), null, "unknown ratio");
});

test("field order as seen in the game: yours left to right, the opponent's mirrored", () => {
  const active = [0, 1, 2, 3].map((position) => ({ side: position % 2 ? "opponent" : "player", position }));
  assert.deepEqual(fieldOrder(active, "player").map((a) => a.position), [0, 2]);
  assert.deepEqual(fieldOrder(active, "opponent").map((a) => a.position), [3, 1]);
});

test("games where each move has its own category (Gen 4+), and abilities told by the backend", async () => {
  const { isSpecialMove, isHiddenPowerSpecial } = await import("../resources/js/lib/mechanics.js");
  const { abilityOf } = await import("../resources/js/lib/model.js");
  const byMove = { physicalSpecial: "by-move" }, byType = { physicalSpecial: "by-type" };
  assert.equal(isSpecialMove({ type: 10, category: "physical" }, byMove), false); // Fire Punch
  assert.equal(isSpecialMove({ type: 0, category: "special" }, byMove), true);
  assert.equal(isSpecialMove({ type: 10, category: "status" }, byMove), null);
  assert.equal(isSpecialMove({ type: 10 }, byType), true);
  assert.equal(isSpecialMove({ type: 0 }, byType), false);
  assert.equal(isSpecialMove(undefined, byMove), null);
  assert.equal(isHiddenPowerSpecial(1, byMove), true);
  assert.equal(isHiddenPowerSpecial(1, byType), false);
  assert.equal(isHiddenPowerSpecial(10, byType), true);
  const catalog = { species: { 1: { abilities: [5, 6, 7] } }, abilities: { 5: { name: "A" }, 6: { name: "B" }, 7: { name: "C" } } };
  assert.equal(abilityOf(catalog, { speciesId: 1, abilitySlot: 2, abilityId: 7 }).name, "C");
  assert.equal(abilityOf(catalog, { speciesId: 1, abilitySlot: 1 }).name, "B");
  assert.equal(abilityOf(catalog, { speciesId: 1, abilitySlot: 2, abilityId: 7 }).hidden, true, "slot 2: the Hidden Ability");
  assert.equal(abilityOf(catalog, { speciesId: 1, abilitySlot: 1 }).hidden, false);
});

test("forms: the name shown and the icon", async () => {
  const { formName, iconName } = await import("../resources/js/lib/model.js");
  const catalog = { species: { 585: { forms: ["Spring Form", "Summer Form"] }, 657: { form: "Heat Rotom" }, 201: { forms: ["", ""] }, 1: {} } };
  assert.equal(formName(catalog, { speciesId: 585, form: 1 }), "Summer Form");
  assert.equal(formName(catalog, { speciesId: 585, form: 0 }), "Spring Form");
  assert.equal(formName(catalog, { speciesId: 657, form: 1 }), "Heat Rotom", "a form with its own entry");
  for (const m of [{ speciesId: 201, form: 1 }, { speciesId: 1, form: 0 }, { speciesId: 1 }, { speciesId: 99 }]) assert.equal(formName(catalog, m), null);
  assert.equal(iconName({ speciesId: 585, icon: "585-1" }), "585-1");
  assert.equal(iconName({ speciesId: 16 }), 16, "a backend without forms");
  assert.equal(iconName({ speciesId: 585, icon: "585-1", isEgg: true }), "egg");
});

test("beside an ally: their Pokemon on your side of the field, from their own party", () => {
  const e = (side, slot, position) => ({ side, slot, position });
  const s = { party: [{ slot: 1, pid: 1 }], opponent: { party: [{ slot: 1, pid: 2 }, { slot: 2, pid: 3 }] },
    battle: { active: [e("player", 1, 0), e("opponent", 1, 1), e("opponent", 2, 3)], ally: { party: [{ slot: 1, pid: 4 }], active: [e("player", 1, 2)] } } };
  const active = activeOnField(s.battle), pids = (side) => fieldOrder(active, side).map((a) => monOf(s, a).pid);
  assert.deepEqual([pids("player"), pids("opponent")], [[1, 4], [3, 2]]);
  assert.deepEqual(activeOnField({ active: [e("player", 1, 0)] }).length, 1, "a backend without allies");
});

test("the opposing trainers' names", () => {
  const grunt = { className: "Team Plasma", name: "Grunt" }, ann = { className: "Lass", name: "Ann" };
  assert.equal(opponentNames({ trainer: ann }), "Lass Ann");
  assert.equal(opponentNames({ trainer: grunt, second: { trainer: grunt } }), "Team Plasma Grunts");
  assert.equal(opponentNames({ trainer: grunt, second: { trainer: ann } }), "Team Plasma Grunt & Lass Ann");
  assert.equal(opponentNames({ trainer: null }), "");
});

test("the opponent's Pokemon by trainer", () => {
  const party = [1, 2, 3].map((slot) => ({ slot })), a = { name: "A" }, b = { name: "B" };
  const teams = (battle) => opponentTeams({ opponent: { party }, battle }).map((x) => [x.trainer?.name ?? null, x.mons.map((m) => m.slot)]);
  assert.deepEqual(teams({ trainer: a, second: { trainer: b, firstSlot: 3 } }), [["A", [1, 2]], ["B", [3]]]);
  assert.deepEqual(teams({ trainer: a }), [["A", [1, 2, 3]]], "one trainer (or a backend that tells only one)");
  assert.deepEqual(teams({ trainer: null, second: null }), [[null, [1, 2, 3]]], "wild");
});
