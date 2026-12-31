// One Pokemon of yours (or a wild one) through the species analysis (species.js): which final form it
// is judged as, and what it is worth. A branched species (Eevee) is judged as the form its grade is
// best in; the others come along.
import { speciesIndex, rarityGrade } from "./species.js";

export { rarityGrade };

const kept = new WeakMap(); // the last ones judged, per catalog: a card is drawn again at every snapshot
export function judge(mon, catalog, game) {
  if (!mon?.ivs || !catalog?.species?.[mon.speciesId]) return null;
  if (!kept.has(catalog)) kept.set(catalog, new Map());
  const done = kept.get(catalog), key = JSON.stringify([mon.speciesId, mon.abilitySlot, mon.abilityId, mon.natureId, mon.ivs, mon.evs]);
  if (!done.has(key)) {
    if (done.size > 2000) done.clear(); // (more than a whole PC: its list needs every one)
    done.set(key, make(mon, catalog, game));
  }
  return done.get(key);
}

function make(mon, catalog, game) {
  const S = catalog.species, index = speciesIndex(catalog, game), forms = index.finalForms(mon.speciesId).filter((f) => S[f]);
  const all = forms.map((f) => {
    // its Ability once evolved: the one in the same place (the first, where there is none)
    const its = S[f].abilities ?? [], ability = (f === mon.speciesId && mon.abilityId) || its[mon.abilitySlot ?? 0] || its.find((a) => a) || 0;
    return { ...index.specimen(f, { ability, ivs: mon.ivs, nature: mon.natureId, evs: mon.evs ?? null }), ranks: index.natureRanks(f, ability, mon.ivs) };
  }).sort((a, b) => (b.grade?.beats ?? 0) - (a.grade?.beats ?? 0));
  return all.length ? { ...all[0], tier: all[0].grade?.letter ?? null, others: all.slice(1), of: index.finals.length } : null;
}
// what its nature does for the grade (its place among the 25, species.js natureRanks): "best" (or as good
// as it: "tie"), "helps", "none", "costs" (worse than a neutral one), "harms" (in the worse half of those)
export function natureEffectOn(j, nature) {
  if (!j?.grade || !j.ranks) return null;
  const v = j.ranks[nature];
  return nature === j.grade.bestNature ? "best" : v > 1 ? "tie" : Math.abs(v) < 0.08 ? "none" : v > 0 ? "helps" : v > -0.5 ? "costs" : "harms";
}
export const gradeOf = (mon, catalog, game) => judge(mon, catalog, game)?.tier ?? null;
