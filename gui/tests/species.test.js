// The species analysis (lib/species.js) against the reference: the rules as first written and discussed
// (a Python script, not in git, like the catalogs: they are the ROMs' data). LIVELEVELS_ATLAS = the
// folder with catalog-<game>.json and atteso-<game>.json (its results); default ../.misc/analisi, skipped if missing.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { speciesIndex, rarityGrade, machineName } from "../resources/js/lib/species.js";

const DIR = process.env.LIVELEVELS_ATLAS ?? new URL("../../.misc/analisi", import.meta.url).pathname;
const read = (f) => JSON.parse(readFileSync(`${DIR}/${f}`, "utf8"));
const GAMES = [["frlgplus", 3, "by-type"], ["emerald", 3, "by-type"], ["white", 5, "by-move"]];
for (const [name, generation, physicalSpecial] of GAMES) {
  const there = existsSync(`${DIR}/catalog-${name}.json`) && existsSync(`${DIR}/atteso-${name}.json`);
  test(`every species of ${name} as in the reference`, { skip: !there && "no reference data" }, () => {
    const catalog = read(`catalog-${name}.json`), want = read(`atteso-${name}.json`);
    const x = speciesIndex(catalog, { generation, rules: { physicalSpecial } }), near = (a, b, what, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);
    assert.deepEqual([...x.finals].sort((a, b) => a - b), Object.keys(want).map(Number).sort((a, b) => a - b));
    for (const f of x.finals) {
      const w = want[f], who = catalog.species[f].name;
      for (const [ability, hit, resist, first, second, weights] of w.profiles) {
        const p = x.profile(f, ability);
        near(p.hit, hit, `${who} hits`); near(p.resist, resist, `${who} resists`);
        assert.deepEqual([[...p.first].sort(), p.second ?? second], [[...first].sort(), second], who);
        assert.deepEqual(Object.keys(p.weights).sort(), Object.keys(weights).sort(), who);
        for (const k of Object.keys(weights)) near(p.weights[k], weights[k], `${who} ${k}`);
      }
      const list = x.moves(f);
      assert.deepEqual(list.map((m) => m.id).sort((a, b) => a - b), Object.keys(w.moves).map(Number).sort((a, b) => a - b), who);
      for (const m of list) near(m.force, w.moves[m.id], `${who} ${catalog.moves[m.id].name}`, 1e-3);
      // (the reference draws 20,000 specimens at random)
      if (w.natures) x.natures(f).forEach((v, n) => near(v, w.natures[n], `${who} nature ${n}`, 0.02));
    }
  });
}

test("letters: each step twice as rare, mirrored under the half", () => {
  assert.deepEqual([0.5, 0.74, 0.75, 0.875, 0.94, 0.97, 0.985, 0.993, 0.997, 1].map(rarityGrade), ["C+", "C+", "B-", "B", "B+", "A-", "A", "A+", "S", "S"]);
  assert.deepEqual([0.49, 0.26, 0.24, 0.12, 0.06, 0.003, 0].map(rarityGrade), ["C", "C", "C-", "D+", "D", "E-", "E-"]);
});

// A small made-up game: enough for each rule to show
const base = (hp, atk, def, spe, spa, spd) => ({ hp, atk, def, spe, spa, spd });
const move = (name, type, power, accuracy = 100, category = "physical") => ({ name, type, power, accuracy, pp: 10, category });
const one = (name, baseStats, types, learnset, more = {}) => ({ name, baseStats, types, abilities: [1, 0], evolutions: [], learnset, machines: [], tutors: [], ...more });
function madeUp() {
  const species = {
    1: one("Young", base(40, 50, 40, 40, 40, 40), [10], [[5, 90]], { evolutions: [{ method: 4, param: 20, target: 2 }] }),
    2: one("Grown", base(80, 110, 70, 90, 60, 70), [10], [[1, 33]], { machines: [0], tutors: [0] }),
    3: one("Wall", base(150, 40, 130, 20, 40, 120), [5], [[1, 33]]),
    4: one("Shell", base(1, 90, 45, 40, 30, 30), [6], [[1, 33]], { abilities: [25, 0] }),
    5: one("Mage", base(60, 40, 40, 80, 130, 60), [14], [[1, 94]]),
    6: one("Copy", base(60, 48, 48, 48, 48, 48), [0], [[1, 144]]),
    7: one("Form", base(80, 200, 70, 90, 60, 70), [10], [[1, 33]], { baseSpecies: 2 }),
  };
  for (const id of Object.keys(species)) species[id].nationalDex = Number(id);
  return { species, machines: [38, ...Array(100).fill(0)], tutors: [89], types: [],
    moves: { 33: move("Tackle", 0, 50), 38: move("Double-Edge", 0, 120), 89: move("Earthquake", 4, 100), 90: move("Ember", 10, 40, 100, "special"),
      94: move("Psychic", 14, 90, 100, "special"), 144: move("Transform", 0, 0, 0, "status") } };
}
const GAME = { generation: 5, rules: { physicalSpecial: "by-move" } };

test("a species is judged as its final form, against the final forms; a form with data of its own is not one more species", () => {
  const x = speciesIndex(madeUp(), GAME);
  assert.deepEqual(x.finals, [2, 3, 4, 5, 6]);
  assert.deepEqual([x.finalForms(1), x.parent(2), x.has(7)], [[2], 1, false]);
  assert.equal(x.statPct(5, "spa"), 90, "above four of five (itself: half)");
});

test("moves: recoil taken off, tutors and earlier stages counted, status last", () => {
  const list = speciesIndex(madeUp(), GAME).moves(2);
  assert.deepEqual(list.map((m) => m.id), [89, 38, 33, 90], "Earthquake 100 before Double-Edge 120, that counts 80");
  assert.deepEqual([list[0].tutor, list[1].machine, list[1].recoil, list[3].levels], [true, 0, 1 / 3, [[1, 5]]]);
  assert.equal(Math.round(list[1].force), 80 * (2 * 110 + 36));
});

test("the two stats to train: attack, defense, and a stat that does nothing left out", () => {
  const x = speciesIndex(madeUp(), GAME), of = (id) => { const p = x.profile(id); return [...p.first, p.second]; };
  assert.deepEqual(of(2), ["atk", "spe"]);
  assert.deepEqual(of(5), ["spa", "spe"]);
  assert.ok(!["atk", "spa"].includes(of(3)[0]), "the wall resists");
  assert.deepEqual([of(4), Object.keys(x.profile(4).weights), x.profile(4).oddity, x.profile(4).warnings], [["atk", "spe"], ["atk", "spe"], "oneHp", [25]]);
  assert.deepEqual([of(6), Object.keys(x.profile(6).weights)], [["hp", "spe"], ["hp", "spe"]]);
});

test("natures: the best one raises the first stat and lowers the attack not used; a neutral one is about the middle", () => {
  const n = speciesIndex(madeUp(), GAME).natures(2); // Atk + Spe
  assert.equal(n.indexOf(Math.max(...n)), 3, "Adamant");
  assert.ok(Math.abs(n[0] - 0.5) < 0.05, String(n[0]));
  assert.ok(n[15] < 0.2, "Modest");
});

test("machines by name: the HMs after the TMs", () => {
  const c = { machines: Array(58).fill(1) };
  assert.deepEqual([machineName(0, c, 3), machineName(49, c, 3), machineName(50, c, 3)], ["TM01", "TM50", "HM01"]);
  assert.deepEqual([machineName(94, madeUp(), 5), machineName(95, madeUp(), 5)], ["TM95", "HM01"]);
});
