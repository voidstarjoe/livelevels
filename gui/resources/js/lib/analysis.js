// Per-role analysis of a Pokemon: the same rules as ivev/panes.lua (kept in
// parity by gui/tests/parity.test.js), but returning structured data; texts are
// produced by format.js through i18n.
import { STAT_KEYS, NATURES, natureEffect, hiddenPower, isSpecialType, ivTierIndex, TIERS } from "./mechanics.js";

// Weights per stat used to judge IVs and natures, by role.
export const ROLES = {
  physical: { hp: 2, atk: 3, def: 1, spe: 2, spa: 0, spd: 1 },
  special: { hp: 2, atk: 0, def: 1, spe: 2, spa: 3, spd: 1 },
  mixed: { hp: 2, atk: 2, def: 1, spe: 2, spa: 2, spd: 1 },
  defensive: { hp: 3, atk: 0, def: 2, spe: 1, spa: 0, spd: 2 },
};

// Follows the evolution chain while it is linear: { id, branched }.
// Branched chains (e.g. Eevee) stop at the current form.
export function finalForm(catalog, speciesId) {
  let sp = speciesId;
  for (let i = 0; i < 3; i++) {
    const evos = catalog.species[String(sp)]?.evolutions ?? [];
    const targets = [...new Set(evos.map((e) => e.target))].filter((t) => catalog.species[String(t)]);
    if (targets.length === 0) return { id: sp, branched: false };
    if (targets.length > 1) return { id: sp, branched: true };
    sp = targets[0];
  }
  return { id: sp, branched: false };
}

// Role from the final form's base stats, nudged by its types (same-type moves
// are physical or special depending on the type): +15 to the matching stat.
export function roleOf(species, rules) {
  const b = species.baseStats;
  let atk = b.atk, spa = b.spa;
  for (const t of species.types) {
    const special = isSpecialType(t, rules);
    if (t === 9 || special === null) continue;
    if (special) spa += 15; else atk += 15;
  }
  const bulk = Math.max(b.hp, b.def, b.spd);
  if (Math.max(b.atk, b.spa) < 0.6 * bulk) return "defensive";
  if (Math.abs(atk - spa) < 10) return "mixed";
  return atk > spa ? "physical" : "special";
}

// Nature fit for a role's weights: { verdict, step, up, down, upWeight, downWeight }
export function natureFit(natureId, w) {
  const e = natureEffect(natureId);
  if (!e) return { verdict: "neutral", step: 0, neutralNature: true };
  let d = 0;
  if (w[e.up] >= 2) d += 1; else if (w[e.up] === 0) d -= 1;
  if (w[e.down] >= 2) d -= 1; else if (w[e.down] === 0) d += 1;
  // trading one important stat for another (e.g. Timid on a physical
  // attacker: +Spe -Atk) is a loss when the lowered stat weighs more
  if (d === 0 && w[e.up] >= 2 && w[e.down] > w[e.up]) d = -1;
  const [verdict, step] = d >= 2 ? ["ideal", 1] : d === 1 ? ["good", 0] : d === 0 ? ["neutral", 0]
    : d === -1 ? ["poor", -1] : ["harmful", -2];
  return { verdict, step, up: e.up, down: e.down, upWeight: w[e.up], downWeight: w[e.down] };
}

// Natures that are "ideal" for a role (else the "good" ones), by name.
export function bestNatures(w) {
  for (const target of ["ideal", "good"]) {
    const out = NATURES.filter((_, n) => natureFit(n, w).verdict === target);
    if (out.length) return out;
  }
  return [];
}

// mon: contract Mon. Returns null for invalid slots, unknown IVs (the egg waiting at a Day Care) or unknown species.
export function analyze(mon, catalog, rules) {
  if (mon.invalid || !mon.ivs || !catalog.species[String(mon.speciesId)]) return null;
  const final = finalForm(catalog, mon.speciesId);
  const finalSpecies = catalog.species[String(final.id)];
  const role = roleOf(finalSpecies, rules);
  const w = ROLES[role];

  const nature = { ...natureFit(mon.natureId, w), id: mon.natureId, name: NATURES[mon.natureId] };
  nature.best = nature.verdict === "ideal" ? [] : bestNatures(w);

  const ivs = { good: [], poor: [], wasted: [] };
  for (const k of STAT_KEYS) {
    const v = mon.ivs[k];
    if (w[k] > 0 && v >= 21) ivs.good.push({ stat: k, iv: v });
    else if (w[k] > 0 && v <= 10) ivs.poor.push({ stat: k, iv: v });
    else if (w[k] === 0 && v >= 21) ivs.wasted.push({ stat: k, iv: v });
  }

  // Hidden Power uses the same attack stat as every other move of its
  // category, so what matters is whether the category fits the role.
  const hp = hiddenPower(mon.ivs);
  const special = isSpecialType(hp.typeId, rules) === true;
  const usesStat = special ? "spa" : "atk";
  let usefulness;
  if (role === "defensive") usefulness = "defensive";
  else if (w[usesStat] >= 2) usefulness = hp.power >= 60 ? "strong" : hp.power >= 50 ? "decent" : "weak";
  else usefulness = "notUseful";
  const hiddenPowerResult = { ...hp, special, usesStat, usefulness, attacksWith: special ? "atk" : "spa" };

  let sum = 0, ws = 0;
  for (const k of STAT_KEYS) { sum += w[k] * mon.ivs[k]; ws += w[k]; }
  const baseIdx = ivTierIndex(Math.floor(sum / ws + 0.5));
  let idx = baseIdx + nature.step;
  if (idx >= 15 && baseIdx < 15) idx = 14; // nature alone can't make an S
  idx = Math.max(0, Math.min(15, idx));

  return {
    finalId: final.id,
    finalName: finalSpecies.name,
    branched: final.branched,
    role,
    nature,
    ivs,
    hiddenPower: hiddenPowerResult,
    verdict: { tier: TIERS[idx], ivTier: TIERS[baseIdx], step: nature.step, natureVerdict: nature.verdict },
  };
}
