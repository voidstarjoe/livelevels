// Eggs (lib/eggs.js): steps to hatch against a step-by-step model of the game's loop
// (FRLG+ src/daycare.c TryProduceOrHatchEgg), the waiting egg's species, moves and the rest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hatchSteps, hatchHalved, hatchProgress, baseForm, eggParents, eggSpecies, eggMoves, waitingEgg }
  from "../resources/js/lib/eggs.js";

// The game, one step at a time: the u8 counter goes up; at 255 every egg in the party loses
// `k` cycles (1 when fewer are left) or, with none left, hatches.
function simulate(cycles, counter, k) {
  for (let steps = 1; steps < 100000; steps++) {
    counter = (counter + 1) & 0xFF;
    if (counter !== 255) continue;
    if (cycles === 0) return steps;
    cycles -= cycles >= k ? k : 1;
  }
  return null;
}

test("steps to hatch = the game's loop, any cycles / counter / halving", () => {
  for (const cycles of [0, 1, 2, 3, 5, 10, 20, 40, 120]) {
    for (const counter of [0, 1, 100, 200, 254, 255]) {
      for (const halved of [false, true]) {
        assert.equal(hatchSteps(cycles, counter, halved), simulate(cycles, counter, halved ? 2 : 1),
          `cycles ${cycles}, counter ${counter}, halved ${halved}`);
      }
    }
  }
});

// A small catalog: the Pichu line, Nidoran, the Marill line, Ditto; moves with PP.
const L = (...pairs) => pairs;
const catalog = {
  species: {
    1: { name: "PICHU", nationalDex: 172, genderRatio: 127, abilities: [9, 0], eggCycles: 10, evolutions: [{ method: 1, param: 0, target: 2 }],
      learnset: L([1, 84], [1, 204], [6, 39], [8, 227], [11, 186]), eggMoves: [344, 3], machines: [0, 2] },
    2: { name: "PIKACHU", nationalDex: 25, genderRatio: 127, abilities: [9, 0], eggCycles: 10, evolutions: [{ method: 7, param: 95, target: 3 }],
      learnset: L([1, 84], [1, 45]), eggMoves: [], machines: [0, 1, 2] },
    3: { name: "RAICHU", nationalDex: 26, genderRatio: 127, abilities: [9, 0], eggCycles: 10, evolutions: [], learnset: [], eggMoves: [], machines: [] },
    29: { name: "NIDORAN♀", nationalDex: 29, genderRatio: 254, abilities: [38, 0], eggCycles: 20, evolutions: [], learnset: L([1, 45]), eggMoves: [], machines: [] },
    32: { name: "NIDORAN♂", nationalDex: 32, genderRatio: 0, abilities: [38, 0], eggCycles: 20, evolutions: [], learnset: L([1, 43]), eggMoves: [], machines: [] },
    132: { name: "DITTO", nationalDex: 132, genderRatio: 255, abilities: [7, 0], eggCycles: 20, evolutions: [], learnset: L([1, 144]), eggMoves: [], machines: [] },
    183: { name: "MARILL", nationalDex: 183, genderRatio: 127, abilities: [47, 37], eggCycles: 10, evolutions: [], learnset: L([1, 33]), eggMoves: [], machines: [] },
    298: { name: "AZURILL", nationalDex: 298, genderRatio: 191, abilities: [47, 37], eggCycles: 10, evolutions: [{ method: 1, param: 0, target: 183 }],
      learnset: L([1, 150]), eggMoves: [], machines: [] },
  },
  items: { 220: "SEA INCENSE", 4: "POKé BALL" },
  machines: [264, 337, 352],
  moves: { 84: { pp: 30 }, 204: { pp: 20 }, 344: { pp: 15 }, 352: { pp: 20 }, 45: { pp: 40 } },
  abilities: { 9: { name: "STATIC" }, 49: { name: "FLAME BODY" } },
};
const mon = (speciesId, pid, moves = [], extra = {}) => ({ speciesId, pid, moves: moves.map((id) => ({ id })), heldItemId: 0, ...extra });
const FEMALE = 0x10, MALE = 0xF0; // low bytes against ratio 127

test("the egg's species: the base form of the mother (or the one that isn't Ditto); Nidoran, incense", () => {
  assert.equal(baseForm(catalog, 3), 1, "Raichu -> Pichu");
  const pika = eggParents([mon(2, MALE), mon(3, FEMALE)], catalog);
  assert.equal(pika.mother.speciesId, 3);
  assert.equal(eggSpecies(pika, 0, catalog), 1, "a female Raichu's egg: Pichu");
  // male + Ditto: the species from the male, Ditto becomes the "mother"
  const withDitto = eggParents([mon(32, 1), mon(132, 2)], catalog);
  assert.deepEqual([withDitto.mother.speciesId, withDitto.father.speciesId, withDitto.from.speciesId], [132, 32, 32]);
  const nido = eggParents([mon(29, 1), mon(32, 2)], catalog);
  assert.equal(eggSpecies(nido, 0x00001234, catalog), 29, "Nidoran♀");
  assert.equal(eggSpecies(nido, 0x00009234, catalog), 32, "Nidoran♂ with the male bit");
  const marill = eggParents([mon(183, FEMALE), mon(183, MALE)], catalog);
  assert.equal(eggSpecies(marill, 0, catalog), 183, "no Sea Incense: Marill");
  marill.father.heldItemId = 220;
  assert.equal(eggSpecies(marill, 0, catalog), 298, "Sea Incense: Azurill");
});

test("the egg's moves: Lv.5 moves, the father's egg moves, his TM moves, the level moves both know", () => {
  assert.deepEqual(eggMoves(1, mon(2, MALE), mon(2, FEMALE), catalog), [84, 204], "only the level-1 moves (6 > 5)");
  // father: Volt Tackle (egg move), Water Pulse (TM03, learnable), Thunder Wave (shared, a level move: 186)
  const father = mon(2, MALE, [344, 352, 186]), mother = mon(2, FEMALE, [186]);
  assert.deepEqual(eggMoves(1, father, mother, catalog), [204, 344, 352, 186], "four: the first one forgotten");
  assert.deepEqual(eggMoves(1, mon(2, MALE, [3, 3]), mother, catalog), [84, 204, 3], "a move known already: skipped");
});

test("the egg waiting at the Day Care: nature, ability, gender, shininess known; IVs not", () => {
  const save = { id: "0000abcd", playerName: "RED", playerFemale: false };
  const pid = 0x12340011;
  const egg = waitingEgg({ place: "fourIsland", eggPid: pid, mons: [mon(183, FEMALE), mon(183, MALE)] }, { catalog, save });
  assert.equal(egg.speciesId, 183);
  assert.equal(egg.natureId, pid % 25);
  assert.equal(egg.abilitySlot, 1, "two abilities: the personality's low bit");
  assert.equal(egg.otId, 0xabcd);
  assert.ok(egg.isEgg && egg.waiting && egg.ivs === null && egg.level === 5);
  assert.deepEqual(egg.moves, [{ id: 33, pp: null, ppMax: null }]);
  assert.equal(egg.origin.otName, "RED");
  assert.equal(waitingEgg({ place: "fourIsland", eggPid: null, mons: [mon(183, 1), mon(183, 2)] }, { catalog, save }), null);
});

test("hatch bar: cycles gone out of the species' total; Flame Body halves where the game does", () => {
  const party = [{ speciesId: 2, abilitySlot: 0 }];
  const snap = { catalog: { ...catalog, species: { ...catalog.species, 2: { ...catalog.species[2], abilities: [49, 0] } } },
    party, eggSteps: 0, game: { rules: { hatchAbilities: true } } };
  assert.equal(hatchHalved(snap), true);
  assert.equal(hatchHalved({ ...snap, game: { rules: { hatchAbilities: false } } }), false, "not in every game");
  assert.equal(hatchHalved({ ...snap, party: [{ ...party[0], isEgg: true }] }), false, "an egg doesn't count");
  const p = hatchProgress({ speciesId: 1, friendship: 4 }, snap);
  assert.equal(p.done, 0.6);
  assert.equal(p.steps, 255 + 2 * 256);
});
