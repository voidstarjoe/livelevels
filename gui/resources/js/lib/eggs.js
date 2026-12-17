// Eggs (Gen 3, as in FRLG+'s src/daycare.c): the steps left before an egg
// hatches, and what is already known of the egg waiting at a Day Care. Pure
// functions over the snapshot and the catalog: no DOM.
import { abilityOf } from "./model.js";

// Species found by their National Pokédex number (internal IDs differ for Hoenn species).
const DEX = { ditto: 132, nidoranF: 29, nidoranM: 32, volbeat: 313, illumise: 314, marill: 183, azurill: 298,
  wobbuffet: 202, wynaut: 360 };
const EGG_GENDER_MALE = 0x8000; // the personality bit that makes a Nidoran♂ / Volbeat egg
const STEPS_PER_CYCLE = 256;
const HATCH_LEVEL = 5;
const POKE_BALL = 4;

const byDex = (catalog, dex) => {
  for (const [id, sp] of Object.entries(catalog.species)) if (sp.nationalDex === dex) return Number(id);
  return null;
};
const itemId = (catalog, name) => {
  for (const [id, n] of Object.entries(catalog.items ?? {})) if (n === name) return Number(id);
  return null;
};

// The party halves the steps (2 cycles at a time): a Pokemon with Flame Body or Magma
// Armor in it (not an egg), where the game does that (rules.hatchAbilities).
export function hatchHalved(snap) {
  if (!snap.game?.rules?.hatchAbilities) return false;
  return (snap.party ?? []).some((m) => {
    if (m.invalid || m.isEgg) return false;
    const name = abilityOf(snap.catalog, m)?.name;
    return name === "FLAME BODY" || name === "MAGMA ARMOR";
  });
}

// Steps left before an egg with `cycles` egg cycles left hatches, in the party: every
// egg loses its cycles (2 at a time when halved, 1 for the last odd one) each time the
// shared step counter reaches 255, and hatches at the first such moment with 0 left.
// eggSteps: the counter now (null: unknown, taken as 0).
export function hatchSteps(cycles, eggSteps, halved = false) {
  const s = eggSteps ?? 0;
  const first = s >= 255 ? STEPS_PER_CYCLE : 255 - s;
  const checks = Math.ceil(cycles / (halved ? 2 : 1)); // the ones taking cycles away; then one more hatches it
  return first + checks * STEPS_PER_CYCLE;
}

// The hatch bar of an egg: { done (0-1), steps left } (cycles from its friendship byte,
// the species' total from the catalog).
export function hatchProgress(mon, snap) {
  const total = snap.catalog.species[String(mon.speciesId)]?.eggCycles ?? null;
  const left = mon.friendship ?? 0;
  return { done: total ? Math.max(0, Math.min(1, 1 - left / total)) : 0,
    steps: hatchSteps(left, snap.eggSteps, hatchHalved(snap)) };
}

// The species an egg's evolution line starts from (GetEggSpecies: the species that
// evolves into it, again, up to 5 times).
export function baseForm(catalog, speciesId) {
  let sp = speciesId;
  for (let n = 0; n < 5; n++) {
    let from = null;
    for (const [id, s] of Object.entries(catalog.species)) {
      if ((s.evolutions ?? []).some((e) => e.target === sp)) { from = Number(id); break; }
    }
    if (from == null) break;
    sp = from;
  }
  return sp;
}

const genderOf = (mon, catalog) => {
  const ratio = catalog.species[String(mon.speciesId)]?.genderRatio;
  if (ratio == null || ratio === 255) return null;
  if (ratio === 0) return "male";
  if (ratio === 254) return "female";
  return (mon.pid & 0xFF) < ratio ? "female" : "male";
};

// The two Pokemon at a Day Care: { mother, father } as the game picks them when the egg is
// collected (DetermineEggSpeciesAndParentSlots), and the egg's species (from the mother, or
// the one that isn't Ditto, before a male + Ditto pair swaps them).
export function eggParents(mons, catalog) {
  const ditto = byDex(catalog, DEX.ditto);
  let mother = 0, father = 1;
  mons.forEach((m, i) => {
    if (m.speciesId === ditto) { mother = i ^ 1; father = i; }
    else if (genderOf(m, catalog) === "female") { mother = i; father = i ^ 1; }
  });
  const from = mons[mother];
  if (mons[father].speciesId === ditto && genderOf(mons[mother], catalog) !== "female") [mother, father] = [father, mother];
  return { mother: mons[mother], father: mons[father], from };
}

// The egg's species: the base form of `from`; Nidoran♀ / Illumise give Nidoran♂ / Volbeat with
// the personality's male bit; Azurill / Wynaut only if a parent holds Sea / Lax Incense.
export function eggSpecies(parents, pid, catalog) {
  let sp = baseForm(catalog, parents.from.speciesId);
  const is = (key) => sp === byDex(catalog, DEX[key]);
  if (is("nidoranF") && pid & EGG_GENDER_MALE) sp = byDex(catalog, DEX.nidoranM);
  if (is("illumise") && pid & EGG_GENDER_MALE) sp = byDex(catalog, DEX.volbeat);
  const holds = (name) => [parents.mother, parents.father].some((m) => m.heldItemId === itemId(catalog, name));
  if (is("wynaut") && !holds("LAX INCENSE")) sp = byDex(catalog, DEX.wobbuffet);
  if (is("azurill") && !holds("SEA INCENSE")) sp = byDex(catalog, DEX.marill);
  return sp;
}

// The moves the egg gets when collected (the game's initial moveset at Lv.5, then
// BuildEggMoveset): the father's egg moves, the father's TM/HM moves it can learn,
// then the level-up moves both parents know. A move already known is skipped; with
// four known the first is forgotten.
export function eggMoves(speciesId, father, mother, catalog) {
  const sp = catalog.species[String(speciesId)] ?? {};
  const known = [];
  const give = (id) => {
    if (!id || known.includes(id)) return;
    if (known.length === 4) known.shift();
    known.push(id);
  };
  const learnset = sp.learnset ?? [];
  for (const [level, id] of learnset) { if (level > HATCH_LEVEL) break; give(id); }
  const fatherMoves = (father.moves ?? []).map((m) => m.id).filter(Boolean);
  const motherMoves = (mother.moves ?? []).map((m) => m.id).filter(Boolean);
  for (const id of fatherMoves) if ((sp.eggMoves ?? []).includes(id)) give(id);
  const machines = (sp.machines ?? []).map((i) => catalog.machines?.[i]);
  for (const id of fatherMoves) if (machines.includes(id)) give(id);
  const levelMoves = learnset.map(([, id]) => id);
  for (const id of fatherMoves) if (motherMoves.includes(id) && levelMoves.includes(id)) give(id);
  return known;
}

// The egg waiting at a Day Care (place.eggPid), as a Mon of the contract with what is
// already known: species (from the parents), nature, gender, ability, shininess (the
// personality, with the player's trainer ID: the egg's OT will be the player), its Lv.5,
// the moves it would get if collected now. Its IVs are decided at the pickup: `ivs` null,
// `waiting` true.
export function waitingEgg(place, snap) {
  if (place.eggPid == null || (place.mons ?? []).length !== 2 || place.mons.some((m) => m.invalid)) return null;
  const catalog = snap.catalog;
  const pid = place.eggPid >>> 0;
  const parents = eggParents(place.mons, catalog);
  const speciesId = eggSpecies(parents, pid, catalog);
  const sp = catalog.species[String(speciesId)];
  if (!sp) return null;
  const otId = snap.save?.id ? parseInt(snap.save.id, 16) >>> 0 : null;
  const moves = eggMoves(speciesId, parents.father, parents.mother, catalog).map((id) => {
    const pp = catalog.moves?.[String(id)]?.pp ?? null;
    return { id, pp, ppMax: pp };
  });
  const zero = { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 };
  return {
    slot: 0, pid, otId, nickname: "", speciesId, level: HATCH_LEVEL, natureId: pid % 25,
    abilitySlot: sp.abilities?.[1] ? pid & 1 : 0,
    ivs: null, evs: zero, pokerus: { strain: 0, daysLeft: 0 }, isEgg: true, waiting: true,
    friendship: sp.eggCycles ?? 0, heldItemId: 0, moves,
    origin: snap.save ? { otName: snap.save.playerName, otFemale: !!snap.save.playerFemale, metLocation: null,
      metLevel: 0, game: null, ball: POKE_BALL } : null,
  };
}
