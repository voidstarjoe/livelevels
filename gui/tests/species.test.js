// The species analysis (lib/species.js) against the reference: the rules as first written and discussed
// (a Python script, not in git, like the catalogs: they are the ROMs' data). LIVELEVELS_ATLAS = the
// folder with catalog-<game>.json and atteso-<game>.json (its results); default ../.misc/analisi, skipped if missing.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { NATURES } from "../resources/js/lib/mechanics.js";
import { speciesIndex, rarityGrade, machineName } from "../resources/js/lib/species.js";
import { judge } from "../resources/js/lib/judge.js";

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
      for (const [ability, hit, resist, first, second, weights, nature] of w.profiles) {
        const p = x.profile(f, ability);
        near(p.hit, hit, `${who} hits`); near(p.resist, resist, `${who} resists`);
        assert.deepEqual([[...p.first].sort(), p.second ?? second], [[...first].sort(), second], who);
        assert.equal(p.nature, nature, `${who} nature`);
        assert.deepEqual(Object.keys(p.weights).sort(), Object.keys(weights).sort(), who);
        for (const k of Object.keys(weights)) near(p.weights[k], weights[k], `${who} ${k}`);
      }
      const list = x.moves(f);
      assert.deepEqual(list.map((m) => m.id).sort((a, b) => a - b), Object.keys(w.moves).map(Number).sort((a, b) => a - b), who);
      for (const m of list) near(m.force, w.moves[m.id], `${who} ${catalog.moves[m.id].name}`, 1e-3);
      if (w.specimen) {
        const [ivs, nature, side, hit, resist, , beats] = w.specimen, s = x.specimen(f, { ivs, nature });
        assert.equal(s.trained.attack, side, who);
        near(s.trained.hit, hit, `${who}, one of them, hits`); near(s.trained.resist, resist, `${who}, one of them, resists`);
        if (beats != null) near(s.grade.beats, beats, `${who}, one of them, grade`, 0.02);
      }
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
  assert.equal(Math.round(list[1].force), 80 * Math.floor((2 * 110 + 36 + 63) * 1.1), "at its best: IV 31, 252 EVs, Adamant");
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

test("who trains to resist: HP, Def and SpD count by how much a point helps, and the EVs go to the two stats", () => {
  const x = speciesIndex(madeUp(), GAME), p = x.profile(3); // HP 150, Def 130, SpD 120: a point helps most in HP, least in Def
  assert.deepEqual([p.first, p.weights.hp, p.weights.def], [["hp"], 4, 1]);
  assert.ok(p.weights.spd > 1 && p.weights.spd < 2, String(p.weights.spd));
  assert.deepEqual([p.evs.hp, p.evs[p.second], Object.values(p.evs).reduce((a, b) => a + b)], [252, 252, 504]);
  const q = x.profile(2); // (who attacks: by the base stats)
  assert.deepEqual([q.weights.atk, q.weights.def, q.evs.atk, q.evs.spe], [4, 1, 252, 252]);
});

test("Hits and Resists: every final form at its best, the nature raising a stat to train and not lowering its attack", () => {
  const x = speciesIndex(madeUp(), GAME), of = (id) => { const p = x.profile(id); return [NATURES[p.nature], p.stats.hp, p.attack && p.stats[p.attack]]; };
  assert.deepEqual(of(5), ["Modest", 2 * 60 + 141, Math.floor((2 * 130 + 36 + 63) * 1.1)]);
  assert.deepEqual(of(3), ["Careful", 2 * 150 + 141 + 63, 2 * 40 + 36], "a wall has no EVs in its attack");
  assert.deepEqual([x.profile(5).hit, x.profile(3).resist], [90, 90], "the first of five (itself: half)");
});

test("one Pokemon: trained and as it is now, its grade and what changes it", () => {
  const x = speciesIndex(madeUp(), GAME), all = (n) => ({ hp: n, atk: n, def: n, spe: n, spa: n, spd: n });
  const best = x.specimen(5, { ivs: all(31), nature: 15, evs: all(0) }), top = x.profile(5); // the Mage, Modest
  assert.deepEqual([best.first, best.second, best.move.id, best.trained.hit, best.trained.resist], [["spa"], "spe", 94, top.hit, top.resist], "perfect: its species at its best");
  assert.deepEqual([best.grade.letter, best.grade.bestNature, best.grade.with31], ["S", 15, {}]);
  assert.deepEqual([best.now.stats.spa, best.trained.stats.spa], [Math.floor(296 * 1.1), Math.floor(359 * 1.1)]);
  const poor = x.specimen(5, { ivs: { ...all(31), spa: 0, def: 0 }, nature: 3 }); // Adamant
  assert.equal(poor.now, null, "EVs not known");
  assert.ok(poor.grade.beats < poor.grade.neutral && poor.grade.neutral < poor.grade.withBest, "the nature costs it");
  assert.deepEqual(Object.keys(poor.grade.with31).sort(), ["def", "spa"]);
  assert.ok(poor.grade.with31.spa > poor.grade.with31.def, "SpA is what it misses most");
});

test("one Pokemon: a better IV never makes the grade worse, and its best nature is never worse than its own", () => {
  const c = madeUp(); // the Grown hits as hard from both sides: Earthquake 100 with Atk 110, Beam 155 with SpA 60
  c.moves[95] = move("Beam", 0, 155, 100, "special"); c.species[2].learnset = [[1, 95]];
  const games = [[c, GAME, 400]];
  for (const [name, generation, physicalSpecial] of GAMES) if (existsSync(`${DIR}/catalog-${name}.json`)) games.push([read(`catalog-${name}.json`), { generation, rules: { physicalSpecial } }, 12]);
  let seed = 5;
  const random = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(((seed >>> 8) / 16777216) * n); };
  for (const [catalog, game, times] of games) {
    const x = speciesIndex(catalog, game), sides = new Set();
    for (const f of x.finals) for (let i = 0; i < times; i++) {
      const ivs = Object.fromEntries(["hp", "atk", "def", "spe", "spa", "spd"].map((k) => [k, random(32)])), nature = random(25), k = Object.keys(ivs)[random(6)];
      const a = x.specimen(f, { ivs, nature }), b = x.specimen(f, { ivs: { ...ivs, [k]: Math.min(31, ivs[k] + 1 + random(8)) }, nature });
      if (f === 2 && game === GAME) sides.add(a.trained.attack);
      if (!a.grade) continue;
      const who = `${catalog.species[f].name} ${NATURES[nature]} ${JSON.stringify(ivs)} ${k}`;
      assert.ok(b.grade.beats >= a.grade.beats - 1e-9, `${who}: ${a.grade.beats} -> ${b.grade.beats}`);
      assert.ok(a.grade.withBest >= a.grade.beats - 1e-9, `${who}: best ${NATURES[a.grade.bestNature]} ${a.grade.withBest} < ${a.grade.beats}`);
    }
    if (game === GAME) assert.equal(sides.size, 2, "both sides were tried");
  }
});

test("one Pokemon: from either side, what counts is how hard it hits", () => {
  const c = madeUp();
  c.species[2].baseStats.spa = 110; c.moves[95] = move("Beam", 0, 100, 100, "special"); c.species[2].learnset = [[1, 95]]; // (the two sides alike)
  const x = speciesIndex(c, GAME), ivs = (atk, spa) => ({ hp: 15, atk, def: 15, spe: 15, spa, spd: 15 });
  const a = x.specimen(2, { ivs: ivs(30, 3), nature: 0 }), b = x.specimen(2, { ivs: ivs(3, 30), nature: 0 });
  assert.deepEqual([a.trained.attack, b.trained.attack, a.first, b.first], ["atk", "spa", ["atk"], ["spa"]]);
  assert.equal(a.grade.beats, b.grade.beats);
  assert.deepEqual([NATURES[a.grade.bestNature], NATURES[b.grade.bestNature]], ["Adamant", "Modest"], "each its own best nature");
});

test("one Pokemon: Hidden Power is its own, and who has nothing else gets no grade", () => {
  const c = madeUp(), ivs = { hp: 31, atk: 31, def: 31, spe: 31, spa: 31, spd: 31 }; // Dark 70
  c.moves[237] = move("Hidden Power", 0, 1, 100, "special");
  c.species[6] = one("Letter", base(48, 72, 48, 48, 72, 48), [17], [[1, 237]]); c.species[6].nationalDex = 6;
  const s = speciesIndex(c, GAME).specimen(6, { ivs, nature: 0 });
  assert.deepEqual([s.grade, s.trained.attack, s.hiddenPower.type, s.hiddenPower.power], [null, "spa", 17, 70]);
  assert.equal(s.hiddenPower.force, 70 * 1.5 * s.trained.stats.spa);
  assert.ok(s.trained.hit > 0);
});

test("a species that hits much less, or much more, than its best attacking stat promises", () => {
  const c = madeUp();
  assert.equal(speciesIndex(c, GAME).profile(5).promise, null, "the highest SpA, the strongest hit");
  const poor = madeUp();
  poor.moves[94].power = 20;
  assert.deepEqual(speciesIndex(poor, GAME).profile(5).promise, { stat: "spa", pct: 90, below: true });
  const lucky = madeUp();
  lucky.moves[7] = move("Fire Punch", 10, 250);
  lucky.species[3].learnset = [[1, 7]];
  assert.deepEqual(speciesIndex(lucky, GAME).profile(3).promise, { stat: "atk", pct: 10, below: false });
});

test("the other attacking side: open by the IVs, only by a nature, or closed", () => {
  const open = (power) => { const c = madeUp(); c.moves[95] = move("Beam", 0, power, 100, "special"); c.species[2].learnset = [[1, 95]]; return speciesIndex(c, GAME).profile(2).open; };
  // Atk 110, Earthquake 100 against SpA 60: with 252 EVs 28,800 (IV 0) against 219 × power (IV 31)
  assert.deepEqual([open(135), open(115), open(90)], ["ivs", "nature", null]);
});

test("machines by name: the HMs after the TMs", () => {
  const c = { machines: Array(58).fill(1) };
  assert.deepEqual([machineName(0, c, 3), machineName(49, c, 3), machineName(50, c, 3)], ["TM01", "TM50", "HM01"]);
  assert.deepEqual([machineName(94, madeUp(), 5), machineName(95, madeUp(), 5)], ["TM95", "HM01"]);
});

test("one Pokemon: judged only as the forms it can still become (Wurmple's personality; Gen 5: the gender)", () => {
  const ivs = { hp: 15, atk: 15, def: 15, spe: 15, spa: 15, spd: 15 };
  const forms = (evolutions, pid, generation, genderRatio = 127) => {
    const c = madeUp(); Object.assign(c.species[1], { evolutions, genderRatio });
    const j = judge({ speciesId: 1, pid, natureId: 0, ivs }, c, { ...GAME, generation });
    return [j, ...j.others].map((x) => x.final).sort();
  };
  const worm = (a) => [{ method: a, param: 7, target: 3 }, { method: a + 1, param: 7, target: 5 }], high = (n) => n * 0x10000 + 0xffff;
  for (const [generation, a] of [[3, 11], [5, 12]]) {
    assert.deepEqual([0, 4, 5, 9, 10].map((n) => forms(worm(a), high(n), generation)[0]), [3, 3, 5, 5, 3], "the high half, modulo 10: 0-4 the first");
    assert.deepEqual(forms(worm(a), undefined, generation), [3, 5], "personality not known: both");
  }
  assert.deepEqual(forms(worm(11), 0xffffffff, 3), [5], "65535: unsigned");
  // item for a male only; the others by level
  const ralts = [{ method: 4, param: 30, target: 5 }, { method: 17, param: 109, target: 3 }];
  assert.deepEqual([forms(ralts, 0xff, 5), forms(ralts, 0, 5)], [[3, 5], [5]]);
  assert.deepEqual(forms([{ method: 24, param: 21, target: 3 }], 0xff, 5), [1], "a male that never evolves: itself");
});
