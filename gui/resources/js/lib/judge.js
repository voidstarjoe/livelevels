// One Pokemon of yours (or a wild one) through the species analysis (species.js): which final form it
// is judged as, and what it is worth. A branched species (Eevee) is judged as the form its grade is
// best in, or as the one the user chose for that very Pokemon (setForms); the others come along. Only the forms it can still become: some are decided at birth.
import { speciesIndex, rarityGrade } from "./species.js";
import { genderOf } from "./mechanics.js";

export { rarityGrade };

// The evolutions decided at birth, by the games' method numbers: Wurmple's by its personality, others by
// the gender (Gen 5)
const BORN = { 3: { silcoon: 11, cascoon: 12 }, 5: { silcoon: 12, cascoon: 13, male: [17, 23], female: [18, 24] } };
function canEvolve(mon, e, catalog, generation) {
  if (mon.pid == null) return true;
  const born = BORN[generation >= 5 ? 5 : 3], silcoon = (mon.pid >>> 16) % 10 < 5;
  if (e.method === born.silcoon) return silcoon;
  if (e.method === born.cascoon) return !silcoon;
  const wants = born.male?.includes(e.method) ? "male" : born.female?.includes(e.method) ? "female" : null;
  return !wants || genderOf(mon.pid, catalog.species[mon.speciesId].genderRatio) === wants;
}
function formsOf(mon, catalog, generation, id = mon.speciesId, out = []) {
  const all = catalog.species[id]?.evolutions ?? [], next = all.filter((e) => canEvolve(mon, e, catalog, generation));
  // (nothing it can become: it stays what it is)
  if (!next.length) { if (!out.includes(id)) out.push(id); } else for (const e of next) formsOf(mon, catalog, generation, e.target, out);
  return out;
}

// The final forms chosen by the user: { "<pid>-<otId>": species }, the game's being viewed (main.js)
let chosen = {};
export const formKey = (mon) => `${mon.pid}-${mon.otId ?? 0}`;
export function setForms(forms) { chosen = forms ?? {}; }

const kept = new WeakMap(); // the last ones judged, per catalog: a card is drawn again at every snapshot
export function judge(mon, catalog, game) {
  if (!mon?.ivs || !catalog?.species?.[mon.speciesId]) return null;
  if (!kept.has(catalog)) kept.set(catalog, new Map());
  const forms = formsOf(mon, catalog, game?.generation ?? 3), done = kept.get(catalog), key = JSON.stringify([mon.speciesId, forms, mon.abilitySlot, mon.abilityId, mon.natureId, mon.ivs, mon.evs]);
  if (!done.has(key)) {
    if (done.size > 2000) done.clear(); // (more than a whole PC: its list needs every one)
    done.set(key, make(mon, forms, catalog, game));
  }
  const best = done.get(key), id = mon.pid == null ? null : chosen[formKey(mon)], own = id != null && best?.others.find((x) => x.final === id);
  if (!own) return best;
  if (!done.has(key + id)) {
    const { others, tier, of, ...first } = best;
    done.set(key + id, { ...own, tier: own.grade?.letter ?? null, others: [first, ...others.filter((x) => x !== own)], of });
  }
  return done.get(key + id);
}

// its Ability once evolved: the one in the same place (the first, where there is none)
function abilityAs(mon, f, catalog) {
  const its = catalog.species[f].abilities ?? [];
  return (f === mon.speciesId && mon.abilityId) || its[mon.abilitySlot ?? 0] || its.find((a) => a) || 0;
}
// Where each nature stands for it (species.js natureRanks); IVs not decided yet (the egg waiting at a Day
// Care): for the average one, if it can become one form only
export function ranksOf(mon, catalog, game) {
  if (mon.ivs || !catalog?.species?.[mon.speciesId]) return judge(mon, catalog, game)?.ranks ?? null;
  const forms = formsOf(mon, catalog, game?.generation ?? 3);
  return forms.length === 1 ? speciesIndex(catalog, game).natureRanks(forms[0], abilityAs(mon, forms[0], catalog)) : null;
}
function make(mon, possible, catalog, game) {
  const S = catalog.species, index = speciesIndex(catalog, game), forms = possible.filter((f) => S[f]);
  const all = forms.map((f) => {
    const ability = abilityAs(mon, f, catalog);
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
