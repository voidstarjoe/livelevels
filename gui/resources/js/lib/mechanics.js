// Game mechanics over contract data (docs/dev/README.md): stat formula, natures,
// Hidden Power, stat stages, IV tiers. Pure functions, testable with Node.
// Game-dependent values come from `game.rules`; the Gen 3 specifics live here
// keyed by generation.

export const STAT_KEYS = ["hp", "atk", "def", "spe", "spa", "spd"];
// display names of the stats (game terms, not translated)
export const STAT_LABELS = { hp: "HP", atk: "Atk", def: "Def", spe: "Spe", spa: "SpA", spd: "SpD" };

// nature names are the same in every game (and stay in English)
export const NATURES = ["Hardy", "Lonely", "Brave", "Adamant", "Naughty", "Bold", "Docile",
  "Relaxed", "Impish", "Lax", "Timid", "Hasty", "Serious", "Jolly",
  "Naive", "Modest", "Mild", "Quiet", "Bashful", "Rash", "Calm",
  "Gentle", "Sassy", "Careful", "Quirky"];

// Natures raise/lower one of Atk Def Spe SpA SpD: id // 5 raises, id % 5 lowers.
const NATURE_STATS = ["atk", "def", "spe", "spa", "spd"];

// { up, down } stat keys, or null for the 5 neutral natures
export function natureEffect(natureId) {
  const up = Math.floor(natureId / 5), down = natureId % 5;
  return up === down ? null : { up: NATURE_STATS[up], down: NATURE_STATS[down] };
}

// "Modest (+SpA -Atk)"
export function natureText(natureId) {
  const e = natureEffect(natureId);
  const name = NATURES[natureId];
  return e ? `${name} (+${STAT_LABELS[e.up]} -${STAT_LABELS[e.down]})` : name;
}

// Stats the game stores at the next recalculation (level up, PC withdrawal,
// vitamin/berry): Gen 3 CalculateMonStats. A species with base HP 1 (Shedinja)
// always has 1 HP.
export function calcStats(baseStats, ivs, evs, level, natureId, rules) {
  const [boost, drop] = rules?.natureBoost ?? [110, 90];
  const eff = natureEffect(natureId);
  const out = {};
  for (const k of STAT_KEYS) {
    const core = Math.floor(((2 * baseStats[k] + ivs[k] + Math.floor(evs[k] / 4)) * level) / 100);
    if (k === "hp") {
      out.hp = baseStats.hp === 1 ? 1 : core + level + 10;
    } else {
      let v = core + 5;
      if (eff && k === eff.up) v = Math.floor((v * boost) / 100);
      else if (eff && k === eff.down) v = Math.floor((v * drop) / 100);
      out[k] = v;
    }
  }
  return out;
}

// Physical/special split. Gen 1-3 ("by-type"): the move's type decides; in
// Gen 3, type IDs 10-17 (Fire Water Grass Electric Psychic Ice Dragon Dark)
// are special, 9 is the unused "???" type.
export function isSpecialType(typeId, rules) {
  if (rules && rules.physicalSpecial && rules.physicalSpecial !== "by-type") return null; // depends on the move
  return typeId >= 10 && typeId <= 17;
}

// Is a damaging move special? By its type (above) or, in the games where each move has its
// own category (Gen 4+), by catalog.moves[id].category; null: neither (a status move, unknown).
export function isSpecialMove(move, rules) {
  if (move?.category) return move.category === "status" ? null : move.category === "special";
  return move?.type == null ? null : isSpecialType(move.type, rules);
}
// Hidden Power: always special where moves have their own category, by its type before
export function isHiddenPowerSpecial(typeId, rules) {
  return isSpecialType(typeId, rules) ?? true;
}

// Hidden Power type ID and power from the IVs (Gen 3 formula). The 16
// possible types are all types except Normal (0) and "???" (9).
// A move's type against a defender's types (1 or 2): the product of the type
// chart's factors (catalog.typeChart: [attacker, defender, factor]; pairs not
// listed are x1). null without a chart (a catalog from before the moves).
export function typeFactor(chart, moveType, defTypes) {
  if (!chart) return null;
  let f = 1;
  for (const d of new Set(defTypes)) {
    const e = chart.find(([a, b]) => a === moveType && b === d);
    if (e) f *= e[2];
  }
  return f;
}

// PP left as the game colors it (FRLG summary): "out" at 0, "low" up to a
// quarter of the max, "half" up to half, else null.
export function ppState(pp, max) {
  if (pp === 0) return "out";
  if (max && pp <= max / 4) return "low";
  if (max && pp <= max / 2) return "half";
  return null;
}

export function hiddenPower(ivs) {
  let t = 0, p = 0;
  STAT_KEYS.forEach((k, i) => {
    t |= (ivs[k] & 1) << i;
    p |= ((ivs[k] >> 1) & 1) << i;
  });
  const index = Math.floor((t * 15) / 63); // 0..15
  return { typeId: index < 8 ? index + 1 : index + 2, power: Math.floor((p * 40) / 63) + 30 };
}

// Gen 3 gStatStageRatios, stage -6..+6
const STAGE_RATIO = [[10, 40], [10, 35], [10, 30], [10, 25], [10, 20], [10, 15],
  [10, 10], [15, 10], [20, 10], [25, 10], [30, 10], [35, 10], [40, 10]];

export function applyStage(stat, stage) {
  const [num, den] = STAGE_RATIO[Math.max(-6, Math.min(6, stage)) + 6];
  return Math.floor((stat * num) / den);
}

// A stat of a Pokemon on the field as the turn uses it (key atk..spd): its stage applied, and Spe cut
// to a quarter by paralysis (Gen 3-6), unless its ability is Quick Feet (Gen 4+). The game keeps
// that cut out of the stored stat and of the stages. (A burn halves the damage of physical moves,
// not the Atk.) dir: "up" / "down" against the stat without stages, "" when equal.
const QUICK_FEET = 95;
export const slowedByParalysis = (status, abilityId) => status === "par" && abilityId !== QUICK_FEET;
export function battleStat(b, key, abilityId = null) {
  const base = b.stats[key], staged = applyStage(base, b.stages?.[key] ?? 0);
  const value = key === "spe" && slowedByParalysis(b.status, abilityId) ? Math.floor(staged / 4) : staged;
  return { value, dir: value > base ? "up" : value < base ? "down" : "" };
}

// Gen 3 gAccuracyStageRatios, stage -6..+6 (accuracy and evasion)
const ACC_RATIO = [[33, 100], [36, 100], [43, 100], [50, 100], [60, 100], [75, 100],
  [1, 1], [133, 100], [166, 100], [2, 1], [233, 100], [133, 50], [3, 1]];

// Multiplier of a stage: kind "stat" (Atk..SpD) or "acc" (accuracy/evasion)
export function stageMultiplier(stage, kind = "stat") {
  const [num, den] = (kind === "acc" ? ACC_RATIO : STAGE_RATIO)[Math.max(-6, Math.min(6, stage)) + 6];
  return num / den;
}

// Hit chance (%) of a move with the given accuracy: Gen 3 uses the attacker's
// accuracy stage minus the target's evasion stage (clamped to -6..+6), then
// rolls 1..100, so the chance never exceeds 100.
export function hitChance(accStage, evaStage, moveAccuracy = 100) {
  const [num, den] = ACC_RATIO[Math.max(-6, Math.min(6, accStage - evaStage)) + 6];
  return Math.min(100, Math.floor((moveAccuracy * num) / den));
}

// Gen 3 gender from the PID's low byte and the species' ratio: "male" |
// "female" | null (genderless or unknown)
export function genderOf(pid, ratio) {
  if (ratio == null || pid == null || ratio === 255) return null;
  if (ratio === 0) return "male";
  if (ratio === 254) return "female";
  return (pid & 0xff) < ratio ? "female" : "male";
}

// Gen 3 shiny: (TID ^ SID ^ PID high ^ PID low) < 8, i.e. 1/8192
export function isShiny(pid, otId) {
  if (pid == null || otId == null) return false;
  return ((otId >>> 16) ^ (otId & 0xffff) ^ (pid >>> 16) ^ (pid & 0xffff)) < 8;
}

// HP bar as the game draws it: 48 pixels; at least 1 pixel while HP > 0;
// green above half, yellow above 1/5, red below (GetHPBarLevel).
export const HP_BAR_PIXELS = 48;
export function hpBar(current, max) {
  const hp = Math.max(0, Math.min(current, max));
  let pixels = max > 0 ? Math.floor(hp * HP_BAR_PIXELS / max) : 0;
  if (pixels === 0 && hp > 0) pixels = 1;
  const level = hp === max ? "green" : pixels > 24 ? "green" : pixels > 9 ? "yellow" : pixels > 0 ? "red" : "empty";
  return { pixels, level };
}

// 16 grades; S only for IV 31 (or a weighted score that rounds to 31)
export const TIERS = ["E-", "E", "E+", "D-", "D", "D+", "C-", "C", "C+",
  "B-", "B", "B+", "A-", "A", "A+", "S"];

// IV 0-31 -> index into TIERS: 0-2 E-, 3-4 E, ... 29-30 A+, 31 S
export function ivTierIndex(v) {
  if (v >= 31) return 15;
  return Math.floor((Math.max(v, 1) - 1) / 2);
}

export function ivTier(v) {
  return TIERS[ivTierIndex(v)];
}

// Progress inside the current level: { done, need, fraction } or null at max level
export function expProgress(exp) {
  if (!exp || exp.nextLevel == null || exp.levelStart == null) return null;
  const need = exp.nextLevel - exp.levelStart;
  if (need <= 0) return null;
  const done = exp.total - exp.levelStart;
  return { done, need, fraction: Math.max(0, Math.min(1, done / need)) };
}
