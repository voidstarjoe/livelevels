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
    return index.specimen(f, { ability, ivs: mon.ivs, nature: mon.natureId, evs: mon.evs ?? null });
  }).sort((a, b) => (b.grade?.beats ?? 0) - (a.grade?.beats ?? 0));
  return all.length ? { ...all[0], tier: all[0].grade?.letter ?? null, others: all.slice(1), of: index.finals.length } : null;
}
// what its nature does for the grade: "best" (or as good as it: "tie"), "helps", "none", "costs"
export function natureEffectOn(j, nature) {
  const g = j?.grade;
  if (!g) return null;
  return nature === g.bestNature ? "best" : g.beats >= g.withBest - 0.002 ? "tie"
    : Math.abs(g.beats - g.neutral) < 0.02 ? "none" : g.beats > g.neutral ? "helps" : "costs";
}
export const gradeOf = (mon, catalog, game) => judge(mon, catalog, game)?.tier ?? null;
