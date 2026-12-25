// Per-species analysis of a Pokemon, returning structured data (texts are produced by
// format.js through i18n). Everything is measured on the final form at Lv.100, where
// IVs, EVs and the nature have their full effect:
// - weights: how much each stat matters to that species, from its own base stats (the
//   stat it attacks with, how fast it is, which of its defenses gains most from a point);
// - an EV plan from the weights, and how far the EVs are along it;
// - the verdict: where its weighted Lv.100 stats sit between the worst and the best
//   specimen of its species (IVs 0..31, worst..best nature, the same EV plan), so the
//   IVs and the nature count in the same unit, stat points.
import { STAT_KEYS, NATURES, natureEffect, hiddenPower, isSpecialType, isSpecialMove, isHiddenPowerSpecial, calcStats, TIERS } from "./mechanics.js";

const LEVEL = 100;
const NEUTRAL = 0; // Hardy
const ALL = (v) => Object.fromEntries(STAT_KEYS.map((k) => [k, v]));
const round2 = (x) => Math.round(x * 100) / 100;

// The final forms a species can reach: one for a linear chain, several when it branches
// (e.g. Eevee); [itself] when it doesn't evolve.
export function finalForms(catalog, speciesId, depth = 0) {
  const evos = catalog.species[String(speciesId)]?.evolutions ?? [];
  const targets = [...new Set(evos.map((e) => e.target))].filter((t) => catalog.species[String(t)]);
  if (!targets.length || depth > 3) return [speciesId];
  return [...new Set(targets.flatMap((t) => finalForms(catalog, t, depth + 1)))];
}
// (the linear case, kept for the tests and the old callers): { id, branched }
export function finalForm(catalog, speciesId) {
  const all = finalForms(catalog, speciesId);
  return all.length === 1 ? { id: all[0], branched: false } : { id: speciesId, branched: true };
}

// The best power of a damaging move the species can learn (level-up and TMs/HMs), per
// category; null when the catalog has no learnsets (a kept catalog from before them).
const DAMAGE_MIN = 60;
function bestMoves(species, catalog, rules) {
  if (!species.learnset || !catalog.moves) return null;
  const ids = [...species.learnset.map(([, id]) => id), ...(species.machines ?? []).map((i) => catalog.machines?.[i])];
  const best = { physical: 0, special: 0 };
  for (const id of ids) {
    const m = catalog.moves[String(id)];
    if (!m || m.power <= 1) continue; // (1: computed by the move, e.g. Hidden Power)
    const special = isSpecialMove(m, rules);
    if (special == null) continue;
    const k = special ? "special" : "physical";
    best[k] = Math.max(best[k], m.power);
  }
  return best;
}

// How bulky a species is against the others: HP x the mean of Def and SpD, over the
// median of the final forms (its square root, kept within 0.5..1.5). A frail one gains
// little from a point of defense (it falls anyway), a sturdy one a lot.
const MEDIAN_BULK = 6075; // (FRLG+'s final forms: the fallback without a catalog)
const medians = new WeakMap();
function medianBulk(catalog) {
  if (!catalog?.species) return MEDIAN_BULK;
  if (!medians.has(catalog)) {
    const xs = Object.values(catalog.species).filter((s) => !(s.evolutions ?? []).length && s.nationalDex && s.baseStats)
      .map((s) => s.baseStats.hp * (s.baseStats.def + s.baseStats.spd) / 2).sort((x, y) => x - y);
    medians.set(catalog, xs.length >= 20 ? xs[xs.length >> 1] : MEDIAN_BULK);
  }
  return medians.get(catalog);
}
const bulkFactor = (b, catalog) => Math.min(1.5, Math.max(0.5, Math.sqrt(b.hp * (b.def + b.spd) / 2 / medianBulk(catalog))));

// How much each stat matters to a species (its final form): { weights, role }.
// - Attack: the stat it attacks with 3, the other 0; both 2 when they are close (mixed).
//   Its types nudge it (+15: its own-type moves use that stat), and a category it has
//   no move of 60+ power in doesn't count. "defensive" when its better attack is below
//   60% of its best defense: the better one 1.
// - Speed: from its base Speed (30 → 0.2, 65 → 1, 115 → 3); half for a defensive one.
// - HP / Def / SpD share 4 (defensive: 7), times how bulky it is (bulkFactor), by what a point is worth: physical bulk is
//   HP x Def, special HP x SpD, so a point counts more on the lower one (HP twice: it
//   counts for both).
export function weightsOf(species, catalog, rules) {
  const b = species.baseStats;
  let atk = b.atk, spa = b.spa;
  for (const t of species.types) {
    const special = isSpecialType(t, rules);
    if (t === 9 || special === null) continue;
    if (special) spa += 15; else atk += 15;
  }
  const moves = bestMoves(species, catalog, rules);
  const canAtk = !moves || moves.physical >= DAMAGE_MIN, canSpa = !moves || moves.special >= DAMAGE_MIN;
  const defensive = Math.max(b.atk, b.spa) < 0.6 * Math.max(b.hp, b.def, b.spd);
  const w = ALL(0);
  let role;
  if (defensive) {
    role = "defensive";
    if ((atk >= spa && canAtk) || !canSpa) w.atk = 1; else w.spa = 1;
  } else if (canAtk && !canSpa) { role = "physical"; w.atk = 3; }
  else if (canSpa && !canAtk) { role = "special"; w.spa = 3; }
  else {
    const r = atk / Math.max(1, spa);
    if (r >= 1.15) { role = "physical"; w.atk = 3; }
    else if (r <= 1 / 1.15) { role = "special"; w.spa = 3; }
    else { role = "mixed"; w.atk = 2; w.spa = 2; }
  }
  w.spe = Math.min(3, Math.max(0.2, (b.spe - 40) / 25)) * (defensive ? 0.5 : 1);
  const s = calcStats(b, ALL(31), ALL(0), LEVEL, NEUTRAL, rules);
  const inv = { hp: b.hp === 1 ? 0 : 2 / s.hp, def: 1 / s.def, spd: 1 / s.spd };
  const total = inv.hp + inv.def + inv.spd, bulk = (defensive ? 7 : 4) * bulkFactor(b, catalog);
  for (const k of ["hp", "def", "spd"]) w[k] = (bulk * inv[k]) / total;
  for (const k of STAT_KEYS) w[k] = round2(w[k]);
  return { weights: w, role };
}

// The role alone (from the base stats and types; without the catalog's moves)
export const roleOf = (species, rules) => weightsOf(species, {}, rules).role;

// The EV plan ({ plan, order: the stats in it, the most important first }): the full amount (rules.evCapStat) in the two stats that matter most, the
// rest of the total in the third (ties: the higher base stat).
export function evPlan(w, baseStats, rules) {
  const cap = rules?.evCapStat ?? 252, total = rules?.evCapTotal ?? 510;
  const order = [...STAT_KEYS].sort((x, y) => w[y] - w[x] || baseStats[y] - baseStats[x]);
  const plan = ALL(0);
  plan[order[0]] = cap;
  plan[order[1]] = cap;
  plan[order[2]] = Math.max(0, Math.min(cap, total - 2 * cap));
  return { plan, order: order.slice(0, 3).filter((k) => plan[k] > 0) };
}

const weighted = (stats, w) => STAT_KEYS.reduce((t, k) => t + w[k] * stats[k], 0);

// One final form: its weights, plan, and where this Pokemon sits.
function judge(mon, speciesId, catalog, rules) {
  const species = catalog.species[String(speciesId)];
  const b = species.baseStats;
  const { weights: w, role } = weightsOf(species, catalog, rules);
  const { plan, order } = evPlan(w, b, rules);
  const score = (ivs, nature) => weighted(calcStats(b, ivs, plan, LEVEL, nature, rules), w);
  // the natures from the best to the worst for it (31 IVs)
  const byNature = NATURES.map((_, n) => score(ALL(31), n));
  const best = Math.max(...byNature), worst = Math.min(...byNature), neutral = byNature[NEUTRAL];
  const top = score(ALL(31), byNature.indexOf(best)), bottom = score(ALL(0), byNature.indexOf(worst));
  const value = score(mon.ivs, mon.natureId);
  const norm = top > bottom ? (value - bottom) / (top - bottom) : 1;
  // the IVs alone (neutral nature): the same scale between all 0 and all 31
  const ivLow = score(ALL(0), NEUTRAL), ivHigh = score(ALL(31), NEUTRAL);
  const ivNorm = ivHigh > ivLow ? (score(mon.ivs, NEUTRAL) - ivLow) / (ivHigh - ivLow) : 1;
  return { speciesId, species, w, role, plan, order, norm, ivNorm, byNature, best, worst, neutral };
}

// 0..1 → E- … A+; S only for the best possible one
const tierOf = (x) => TIERS[x >= 0.9999 ? 15 : Math.max(0, Math.min(14, Math.floor(x * 15)))];

// The nature against the others, for this species (31 IVs): ideal = as good as the best,
// good / poor = better / worse than a neutral one, harmful = as bad as the worst.
function natureOf(j, natureId) {
  const e = natureEffect(natureId);
  // (within 15% of the way to the best / the worst from a neutral one: as good as neutral)
  const d = j.byNature[natureId] - j.neutral, eps = 0.5;
  const up = j.best - j.neutral, down = j.neutral - j.worst;
  let verdict;
  if (!e) verdict = "neutral";
  else if (d >= up - eps) verdict = up > eps ? "ideal" : "neutral";
  else if (d > 0.15 * up) verdict = "good";
  else if (d >= -0.15 * down) verdict = "neutral";
  else if (d <= -down + eps) verdict = "harmful";
  else verdict = "poor";
  const best = verdict === "ideal" ? [] : NATURES.filter((_, n) => j.byNature[n] >= j.best - eps);
  return { verdict, neutralNature: !e, up: e?.up, down: e?.down, upWeight: e ? j.w[e.up] : 0, downWeight: e ? j.w[e.down] : 0,
    id: natureId, name: NATURES[natureId], best };
}

// mon: contract Mon. Returns null for invalid slots, unknown IVs (the egg waiting at a Day Care) or unknown species.
export function analyze(mon, catalog, rules) {
  if (mon.invalid || !mon.ivs || !catalog.species[String(mon.speciesId)]) return null;
  const forms = finalForms(catalog, mon.speciesId);
  const all = forms.map((id) => judge(mon, id, catalog, rules)).sort((x, y) => y.norm - x.norm);
  const j = all[0];
  const w = j.w;

  const ivs = { good: [], poor: [], wasted: [] };
  for (const k of STAT_KEYS) {
    const v = mon.ivs[k];
    if (w[k] >= 0.8 && v >= 21) ivs.good.push({ stat: k, iv: v });
    else if (w[k] >= 0.8 && v <= 10) ivs.poor.push({ stat: k, iv: v });
    else if (w[k] < 0.5 && v >= 21) ivs.wasted.push({ stat: k, iv: v });
  }

  // Hidden Power uses the same attack stat as every other move of its category: what
  // matters is whether the category fits; then its type: one of its own (STAB) or not
  const hp = hiddenPower(mon.ivs);
  const special = isHiddenPowerSpecial(hp.typeId, rules);
  const usesStat = special ? "spa" : "atk";
  let usefulness;
  if (j.role === "defensive") usefulness = "defensive";
  else if (w[usesStat] >= 1.5) usefulness = hp.power >= 60 ? "strong" : hp.power >= 50 ? "decent" : "weak";
  else usefulness = "notUseful";
  const hiddenPowerResult = { ...hp, special, usesStat, usefulness, attacksWith: special ? "atk" : "spa",
    stab: j.species.types.includes(hp.typeId) };

  const evs = { plan: j.plan, order: j.order, done: mon.evs ?? ALL(0) };
  const nature = natureOf(j, mon.natureId);
  return {
    finalId: j.speciesId,
    finalName: j.species.name,
    branched: forms.length > 1,
    others: all.slice(1).map((o) => ({ id: o.speciesId, name: o.species.name, tier: tierOf(o.norm) })),
    role: j.role,
    weights: w,
    nature,
    ivs,
    hiddenPower: hiddenPowerResult,
    evs,
    verdict: { tier: tierOf(j.norm), ivTier: tierOf(j.ivNorm), score: j.norm, natureVerdict: nature.verdict },
  };
}
