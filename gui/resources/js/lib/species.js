// The analysis of a species (the Atlas): what it is worth among the final forms of its game, how it
// is best trained, how rare a good one is. Facts come from the catalog (docs/dev/README.md); the
// rules are explained in docs/app/atlas.md.
//
// Everything is judged as the final form at Lv.100, against every final form of the same game. The two
// stats to train are decided first, with nobody trained; then everyone is compared at its best.
import { STAT_KEYS, NATURES, TIERS, calcStats, isSpecialMove, natureEffect, hiddenPower } from "./mechanics.js";

const pick = (...ids) => new Set(ids);
// Moves by their ID (the same in every generation)
const RETURN = 216, HIDDEN_POWER = 237, TRANSFORM = 144, SKETCH = 166;
const RETURN_POWER = 102; // at the highest friendship
// two turns for one hit: they count half
const TWO_TURNS = pick(13, 19, 63, 76, 91, 130, 143, 291, 307, 308, 338, 340, 416, 439, 459, 467);
// they need a condition, or work once: not ranked
const CONDITIONAL = pick(120, 138, 153, 173, HIDDEN_POWER, 248, 252, 253, 255, 264, 276, 284, 315, 323, 353, 354, 363, 374,
  387, 389, 434, 437, 485, 492);
const HITS_2_TO_5 = pick(3, 4, 31, 42, 131, 140, 154, 198, 292, 331, 333, 350, 541);
const HITS_TWICE = pick(24, 41, 155, 458, 530, 544);
// the damage that comes back to the user is taken off
const RECOIL = { 36: 1 / 4, 66: 1 / 4, 38: 1 / 3, 344: 1 / 3, 394: 1 / 3, 413: 1 / 3, 452: 1 / 3, 457: 1 / 2, 528: 1 / 4, 543: 1 / 4 };
// status moves that can make a species worth it whatever its attacks (healing, boosts, sleep, screens...)
const SUPPORT = pick(14, 47, 73, 78, 79, 86, 92, 95, 105, 109, 112, 113, 115, 133, 135, 142, 147, 151, 156, 191, 195, 208, 215,
  219, 226, 227, 234, 235, 236, 261, 273, 275, 281, 303, 312, 322, 334, 339, 347, 349, 355, 366, 390, 392, 417, 446, 455, 456,
  464, 483, 489, 504, 505, 508, 538);
// Abilities that always multiply the Atk, and those the numbers don't tell
const HUSTLE = 55, ATK_ABILITIES = { 37: 2, 74: 2, [HUSTLE]: 1.5 };
export const ABILITY_WARNINGS = { 25: "wonderGuard", 54: "truant", 112: "slowStart", 129: "defeatist" };

const OTHER = { atk: "spa", spa: "atk" };
const isAttack = (k) => k === "atk" || k === "spa";
// a stat at Lv.100 with the best IV, no EVs, a neutral nature
const at100 = (base) => 2 * base + 36;
const hpAt100 = (base) => (base === 1 ? 1 : 2 * base + 141);
// how many of `all` a value beats, in percent (the equal ones count half)
const percentile = (all, v) => {
  let n = 0;
  for (const x of all) n += x < v ? 1 : x === v ? 0.5 : 0;
  return (100 * n) / all.length;
};
const median = (all) => {
  const s = [...all].sort((a, b) => a - b), n = s.length;
  return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : 0;
};
const same = (n) => Object.fromEntries(STAT_KEYS.map((k) => [k, n])), NO_EVS = same(0);
const bstOf = (b) => STAT_KEYS.reduce((n, k) => n + b[k], 0);

// Letters: each step up is twice as rare (half of the specimens reach C+, one in 256 S); mirrored below
export function rarityGrade(p) {
  const q = Math.min(Math.max(p, 1e-6), 1 - 1e-6);
  return q >= 0.5 ? TIERS[Math.min(15, 7 + Math.trunc(Math.log2(1 / (1 - q))))]
    : TIERS[Math.max(0, 8 - Math.trunc(Math.log2(1 / q)))];
}

const made = new WeakMap(); // one per catalog: the comparisons are among all its species
export function speciesIndex(catalog, game) {
  if (!made.has(catalog)) made.set(catalog, createIndex(catalog, game?.rules, game?.generation ?? 3));
  return made.get(catalog);
}

function createIndex(catalog, rules, generation) {
  const S = catalog.species, M = catalog.moves ?? {};
  // the species of the National Dex (a form with data of its own is an entry too, but not another species)
  const ids = Object.keys(S).map(Number).filter((id) => S[id].nationalDex && !S[id].baseSpecies);
  const listed = new Set(ids);
  const finals = ids.filter((id) => !S[id].evolutions?.length);
  const parent = new Map(); // what a species evolves from
  for (const id of ids) for (const e of S[id].evolutions ?? []) if (!parent.has(e.target)) parent.set(e.target, id);

  function finalForms(id, seen = []) {
    const next = S[id]?.evolutions ?? [];
    if (!next.length) { if (!seen.includes(id)) seen.push(id); } else for (const e of next) finalForms(e.target, seen);
    return seen;
  }

  // --- moves ---
  // how strong a move is for a species, its attacking stat apart; 0: not an attack, or not ranked
  const several = generation < 5 ? 3 : 19 / 6;
  function strength(id, types) {
    const m = M[id];
    if (!m || m.category === "status" || !m.power || CONDITIONAL.has(id)) return 0;
    const power = id === RETURN ? RETURN_POWER : m.power;
    if (power <= 1) return 0; // (computed by the move: fixed damage, one-hit KOs...)
    const hits = HITS_2_TO_5.has(id) ? several : HITS_TWICE.has(id) ? 2 : 1;
    return ((power * Math.min(m.accuracy || 100, 100)) / 100) * hits * (types.includes(m.type) ? 1.5 : 1)
      * (1 - (RECOIL[id] ?? 0)) / (TWO_TURNS.has(id) ? 2 : 1);
  }
  const attackOf = (id) => (isSpecialMove(M[id], rules) ? "spa" : "atk");

  // what the Ability does to a move's strength
  const abilityOn = (id, ability) => (attackOf(id) === "atk" ? (ATK_ABILITIES[ability] ?? 1) * (ability === HUSTLE && M[id].accuracy ? 0.8 : 1) : 1);

  // every move a final form can have learned: { id: { levels: [[species, level]...], machine, tutor } },
  // its earlier stages' included; egg moves left out (a wild one can't have them)
  const learned = new Map();
  function movesOf(final) {
    if (learned.has(final)) return learned.get(final);
    const out = new Map();
    const at = (id) => out.get(id) ?? out.set(id, { levels: [], machine: null, tutor: false }).get(id);
    for (let id = final; id != null; id = parent.get(id)) {
      const s = S[id];
      for (const [level, move] of s.learnset ?? []) at(move).levels.push([id, level]);
      for (const i of s.machines ?? []) if (catalog.machines?.[i]) at(catalog.machines[i]).machine ??= i;
      for (const i of s.tutors ?? []) if (catalog.tutors?.[i]) at(catalog.tutors[i]).tutor = true;
    }
    learned.set(final, out);
    return out;
  }

  // --- the comparisons ---
  // the strongest move of each kind, with what the Ability does to the Atk
  function strongest(final, ability = 0, taught = true) {
    const s = S[final], e = { atk: 0, spa: 0 };
    for (const [id, how] of movesOf(final)) {
      if (!M[id] || (!taught && !how.levels.length)) continue;
      const k = attackOf(id);
      const v = strength(id, s.types) * abilityOn(id, ability);
      if (v > e[k]) e[k] = v;
    }
    return e;
  }
  const hitOf = (final, e) => Math.max(e.atk * at100(S[final].baseStats.atk), e.spa * at100(S[final].baseStats.spa));
  const stand = (id, k) => hpAt100(S[id].baseStats.hp) * at100(S[id].baseStats[k]);
  const all = { // (nobody trained: IVs of 31, no EVs, a neutral nature)
    hit: finals.map((id) => hitOf(id, strongest(id))), def: finals.map((id) => stand(id, "def")), spd: finals.map((id) => stand(id, "spd")),
    bst: finals.map((id) => bstOf(S[id].baseStats)), stats: Object.fromEntries(STAT_KEYS.map((k) => [k, finals.map((id) => S[id].baseStats[k])])),
  };

  // --- the profile: the two stats worth training ---
  // `att`: which attacking stat is used
  function rulesFor(final, e, ability, att) {
    const b = S[final].baseStats, physical = percentile(all.def, stand(final, "def")), special = percentile(all.spd, stand(final, "spd"));
    const hit = percentile(all.hit, hitOf(final, e)), resist = (physical + special) / 2; // (untrained)
    const attacks = Math.max(e.atk, e.spa) > 0, moves = [...movesOf(final).keys()];
    const transforms = !attacks && moves.length === 1 && moves[0] === TRANSFORM;
    // a stat that does nothing for the species weighs nothing
    let stats = STAT_KEYS.filter((k) => k !== OTHER[att] && (attacks || k !== att));
    if (transforms) stats = ["hp", "spe"]; // (all the rest is copied)
    if (b.hp === 1) stats = stats.filter((k) => k === "spe" || k === att);
    // what 252 EVs add to the damage it stands; a defense counts half: it works against half of the attacks
    const gain = { hp: 6300 / (2 * b.hp + 141), def: 3150 / at100(b.def), spd: 3150 / at100(b.spd) };
    const sturdy = ["hp", "def", "spd"].sort((x, y) => Math.round(gain[y]) - Math.round(gain[x]) || (x !== "hp") - (y !== "hp") || gain[y] - gain[x]);
    const fastest = (except) => stats.includes("spe") && stats.every((k) => k === "spe" || k === except || b.spe > b[k]);
    let first, second;
    if (transforms) { first = ["hp"]; second = "spe"; }
    else if (b.hp === 1) { first = [att]; second = "spe"; }
    else if (resist > hit && resist > 50) {
      const top = sturdy[0];
      first = sturdy.filter((k) => k === top || (top !== "hp" && k !== "hp" && gain[k] === gain[top])); // (two equal defenses go together)
      second = attacks && hit > 50 ? att : fastest(null) ? "spe" : sturdy[1];
    } else if (attacks) { first = [att]; second = fastest(att) ? "spe" : "hp"; }
    else { first = [fastest(null) ? "spe" : "hp"]; second = first[0] === "spe" ? "hp" : "spe"; }
    // where the EVs go: 252 in each of the two (two equal defenses share the first stat's)
    const evs = { ...NO_EVS }, two = !first.includes(second);
    for (const k of first) evs[k] = two && first.length > 1 ? 126 : 252;
    if (two) evs[second] = 252;
    // how much a point of each stat counts in the grade: 1 to 2 from the lowest to the highest base
    // stat, twice for the first one
    const own = { ...b, atk: b.atk * (ATK_ABILITIES[ability] ?? 1) };
    const low = Math.min(...stats.map((k) => own[k])), high = Math.max(...stats.map((k) => own[k]));
    const weights = Object.fromEntries(stats.map((k) => [k, (1 + (high > low ? (own[k] - low) / (high - low) : 0)) * (first.includes(k) ? 2 : 1)]));
    // who trains to resist: HP, Def and SpD by how much a point makes it resist, not by the base stat
    if (first[0] in gain && !transforms && b.hp > 1) {
      const least = Math.min(...sturdy.map((k) => gain[k])), most = Math.max(...sturdy.map((k) => gain[k]));
      for (const k of sturdy) weights[k] = (1 + (most > least ? (gain[k] - least) / (most - least) : 0)) * (first.includes(k) ? 2 : 1);
    }
    return { untrained: { hit, resist }, attack: attacks ? att : null, first, second: two ? second : null, evs, weights, gain, transforms };
  }

  // the attacking stat a species hits harder with, with the EVs each would have
  function sideOf(final, e, ability) {
    const hit = (k) => e[k] * (at100(S[final].baseStats[k]) + rulesFor(final, e, ability, k).evs[k] / 4);
    return hit("atk") >= hit("spa") ? "atk" : "spa";
  }
  // A species at its best: IVs of 31, the EVs in its two stats, and the nature that suits them: the one
  // that gives the best grade among those that raise one of the two and don't lower the attack it uses
  const firstAbility = (final) => S[final].abilities?.find((a) => a) ?? 0, builds = new Map();
  function buildOf(final, ability = firstAbility(final)) {
    const key = `${final}/${ability}`;
    if (builds.has(key)) return builds.get(key);
    const e = strongest(final, ability), p = rulesFor(final, e, ability, sideOf(final, e, ability)), trained = [...p.first, p.second];
    let nature = 0, top = -Infinity;
    for (let n = 0; n < NATURES.length; n++) {
      const x = natureEffect(n);
      if (!x || !trained.includes(x.up) || x.down === p.attack) continue;
      const v = position(final, ability, same(15), n) + position(final, ability, same(16), n);
      if (v > top + 1e-9) { top = v; nature = n; }
    }
    const stats = statsOf(final, same(31), nature, p.evs);
    const out = { ...p, e, nature, stats, hits: p.attack ? e[p.attack] * stats[p.attack] : 0, stands: { def: stats.hp * stats.def, spd: stats.hp * stats.spd } };
    builds.set(key, out);
    return out;
  }
  let best = null; // every final form at its best, made when first needed
  function placeOf(x) {
    if (!best) { const b = finals.map((id) => buildOf(id)); best = { hits: b.map((y) => y.hits), def: b.map((y) => y.stands.def), spd: b.map((y) => y.stands.spd) }; }
    const physical = percentile(best.def, x.stands.def), special = percentile(best.spd, x.stands.spd);
    return { hit: percentile(best.hits, x.hits), physical, special, resist: (physical + special) / 2 };
  }

  // Does it hit as hard as its best attacking stat promises? { stat, pct (how many final forms have a
  // lower best attacking stat), below }, or null when the two are close, or neither is high. Nobody
  // trained: who trains something else would always look below
  const topAttack = (id) => Math.max(S[id].baseStats.atk, S[id].baseStats.spa), topAttacks = finals.map(topAttack);
  function promiseOf(final, p) {
    const { atk, spa } = S[final].baseStats, pct = percentile(topAttacks, topAttack(final));
    if (Math.abs(pct - p.untrained.hit) < 25 || Math.max(pct, p.untrained.hit) < 60) return null;
    return { stat: atk === spa ? p.attack : atk > spa ? "atk" : "spa", pct, below: pct > p.untrained.hit };
  }

  const profiles = new Map();
  function profile(final, ability = firstAbility(final)) {
    const key = `${final}/${ability}`;
    if (profiles.has(key)) return profiles.get(key);
    const x = buildOf(final, ability), e = x.e, p = { ...x, ...placeOf(x) }, list = moves(final), b = S[final].baseStats;
    const best = (k, machines = true) => list.find((m) => m.force > 0 && m.attack === k && (machines || m.levels.length)) ?? null;
    p.best = { atk: best("atk"), spa: best("spa") };
    p.multiplier = ATK_ABILITIES[ability] ?? 1;
    if (p.attack) {
      const other = OTHER[p.attack], ev = p.evs[p.attack], v = (k, iv, nature) => e[k] * Math.floor((2 * b[k] + iv + ev / 4 + 5) * nature + 1e-6);
      // open: a good specimen of the other side can hit harder than a bad one of this side, with the
      // same EVs; "ivs": with a neutral nature too, "nature": only with one that helps
      p.open = v(p.attack, 0, 1) <= v(other, 31, 1) ? "ivs" : v(p.attack, 0, 0.9) <= v(other, 31, 1.1) ? "nature" : null;
      // without what is taught (machines, tutors), does it attack from the other side?
      const alone = strongest(final, ability, false), side = sideOf(final, alone, ability), instead = best(side, false);
      if (instead && side !== p.attack) p.taught = { move: p.best[p.attack], attack: side, instead };
    }
    const only = (id) => { const m = [...movesOf(final).keys()]; return m.length === 1 && m[0] === id; };
    p.oddity = b.hp === 1 ? "oneHp" : p.transforms ? "transforms" : only(SKETCH) ? "sketch" : only(HIDDEN_POWER) ? "hiddenPower" : !p.attack ? "noAttack" : null;
    if (!p.oddity && p.untrained.hit < 50 && !isAttack(p.first[0])) {
      const support = list.filter((m) => m.levels.length && SUPPORT.has(m.id)).sort((x, y) => y.levels[0][1] - x.levels[0][1]);
      if (support.length > 1) p.support = support.slice(0, 4);
    }
    if (p.attack && !p.oddity) p.promise = promiseOf(final, p);
    p.warnings = (S[final].abilities ?? []).filter((a) => ABILITY_WARNINGS[a]);
    profiles.set(key, p);
    return p;
  }

  // --- the moves of a final form at its best, the strongest first ---
  const force = (final, id) => strength(id, S[final].types) * abilityOn(id, firstAbility(final)) * buildOf(final).stats[attackOf(id)];
  const byMove = new Map(); // how hard every final form that learns it hits with a move
  function forcesOf(id) {
    if (!byMove.size) for (const f of finals) for (const m of movesOf(f).keys()) if (M[m]) (byMove.get(m) ?? byMove.set(m, []).get(m)).push(force(f, m));
    return byMove.get(id) ?? [];
  }
  const lists = new Map();
  function moves(final) {
    if (lists.has(final)) return lists.get(final);
    const order = { attack: 0, unranked: 1, status: 2 }, out = [];
    for (const [id, how] of movesOf(final)) {
      const m = M[id];
      if (!m) continue;
      const v = force(final, id), others = forcesOf(id), status = m.category ? m.category === "status" : !m.power;
      out.push({ id, ...how, kind: status ? "status" : v ? "attack" : "unranked", attack: attackOf(id), force: v,
        rank: v ? 1 + others.filter((x) => x > v + 0.5).length : null, of: others.length,
        power: id === RETURN ? RETURN_POWER : m.power, twoTurns: TWO_TURNS.has(id), recoil: RECOIL[id] ?? 0, ability: abilityOn(id, firstAbility(final)),
        hits: HITS_2_TO_5.has(id) ? several : HITS_TWICE.has(id) ? 2 : 1, ownType: S[final].types.includes(m.type) });
    }
    out.sort((x, y) => order[x.kind] - order[y.kind] || y.force - x.force || M[x.id].name.localeCompare(M[y.id].name));
    lists.set(final, out);
    return out;
  }

  // --- a specimen among the others of its species ---
  // (the EVs of the two stats to train are in: a nature takes its tenth of them too)
  const statsOf = (final, ivs, nature, evs) => calcStats(S[final].baseStats, ivs, evs, 100, nature, rules);
  const score = (w, stats) => Object.keys(w).reduce((n, k) => n + w[k] * stats[k], 0);
  // What a specimen is measured with, the same for all of its species: the weights, the EVs of the two
  // stats to train, and its attack, that counts for how hard the stronger of the two hits (stat ×
  // move), written as the stat the species attacks with. No side to choose: one that attacks from the
  // other side is on the same scale, and a better IV never makes the grade worse.
  // e: the moves' strength, when it is the specimen's own (Unown's Hidden Power)
  const scales = new Map();
  function scaleOf(final, ability, e = null) {
    const key = e ? null : `${final}/${ability}`;
    if (key && scales.has(key)) return scales.get(key);
    e ??= strongest(final, ability);
    const side = sideOf(final, e, ability), { weights: w, evs: its, first, second } = rulesFor(final, e, ability, side);
    const evs = { ...its, atk: its[side], spa: its[side] }, rest = Object.keys(w).filter((k) => !isAttack(k));
    const hit = (atk, spa) => (w[side] ? (w[side] * Math.max(e.atk * atk, e.spa * spa)) / (e[side] || 1) : 0);
    const total = (stats) => rest.reduce((n, k) => n + w[k] * stats[k], hit(stats.atk, stats.spa));
    const ends = (v) => NATURES.map((_, n) => total(statsOf(final, same(v), n, evs)));
    // the plan as it is for who attacks from side k: the same stats to train, what a point of its attack counts
    const as = (k) => ({ first: first.map((x) => (x === side ? k : x)), second: second === side ? k : second, evs: { ...evs, [OTHER[k]]: 0 },
      weights: Object.fromEntries(Object.entries(w).map(([x, v]) => (x === side ? [k, (v * e[k]) / (e[side] || 1)] : [x, v]))) });
    const out = { e, w, evs, rest, hit, total, as, low: Math.min(...ends(0)), high: Math.max(...ends(31)) };
    if (key) scales.set(key, out);
    return out;
  }
  // where a specimen is between its species' worst (0) and best (1)
  function position(final, ability, ivs, nature) {
    const x = scaleOf(final, ability);
    return (x.total(statsOf(final, ivs, nature, x.evs)) - x.low) / (x.high - x.low);
  }
  // The positions of every possible specimen (six IVs, 25 natures, all equally likely), as shares of
  // BINS steps: exact but for the step. For each nature, the two attacking IVs together (the stronger
  // attack counts), then the other stats one at a time.
  const BINS = 256, ONE = Float64Array.of(1), spreads = new Map();
  function spread(final, ability) {
    const key = `${final}/${ability}`;
    if (spreads.has(key)) return spreads.get(key);
    const x = scaleOf(final, ability), total = new Float64Array(BINS + 1), byIv = Array.from({ length: 32 }, (_, v) => same(v)), unit = BINS / (x.high - x.low);
    const add = (to, from, by, share) => { // moves `from` up by `by` steps (a part of one splits in two)
      const lo = Math.floor(by), up = by - lo;
      for (let i = 0; i < from.length; i++) {
        if (!from[i]) continue;
        const v = from[i] * share, j = Math.min(BINS, i + lo);
        to[j] += v * (1 - up); to[Math.min(BINS, j + 1)] += v * up;
      }
    };
    for (let n = 0; n < NATURES.length; n++) {
      if (n && !natureEffect(n)) continue; // (the five neutral ones are the same: counted at the first)
      const times = natureEffect(n) ? 1 : 5;
      const at = byIv.map((ivs) => statsOf(final, ivs, n, x.evs)); // each stat for its 32 IVs
      const start = x.rest.reduce((v, k) => v + x.w[k] * at[0][k], 0) - x.low;
      let sum = new Float64Array(BINS + 1);
      for (let a = 0; a < 32; a++) for (let c = 0; c < 32; c++) add(sum, ONE, Math.max(0, (start + x.hit(at[a].atk, at[c].spa)) * unit), 1 / 1024);
      for (const k of x.rest) {
        const next = new Float64Array(BINS + 1);
        for (let v = 0; v < 32; v++) add(next, sum, x.w[k] * (at[v][k] - at[0][k]) * unit, 1 / 32);
        sum = next;
      }
      for (let i = 0; i <= BINS; i++) total[i] += (sum[i] * times) / NATURES.length;
    }
    let run = 0;
    const below = total.map((v) => { const here = run + v / 2; run += v; return here; }); // (its own step counts half)
    spreads.set(key, below);
    return below;
  }
  const rarity = (final, ability, where) => {
    const below = spread(final, ability), p = Math.min(Math.max(where, 0), 1) * BINS, i = Math.floor(p);
    return i >= BINS ? below[BINS] : below[i] + (below[i + 1] - below[i]) * (p - i);
  };
  // for each nature, how many of the species one with average IVs beats (0 to 1); null where it
  // depends on the specimen (Unown: its own Hidden Power)
  const natureLists = new Map();
  function natures(final, ability = firstAbility(final)) {
    const key = `${final}/${ability}`;
    if (!natureLists.has(key)) natureLists.set(key, profile(final, ability).oddity === "hiddenPower" ? null
      : NATURES.map((_, n) => rarity(final, ability, (position(final, ability, same(15), n) + position(final, ability, same(16), n)) / 2)));
    return natureLists.get(key);
  }

  // the best nature for that very specimen (among as good ones, the species')
  function bestNature(final, ability, ivs) {
    const of = natures(final, ability), at = NATURES.map((_, n) => position(final, ability, ivs, n)), top = Math.max(...at) - 1e-9;
    return of.reduce((b, v, n) => (at[n] >= top && (b < 0 || v > of[b]) ? n : b), -1);
  }
  // Where each nature stands for a specimen (ivs; left out: the average one): -1 the worst, 0 as a
  // neutral one, 1 the best (2: it, or one as good). By stats, not by percentile: that one flattens for
  // the specimens better, or worse, than nearly all. null: no order among them.
  function natureRanks(final, ability = firstAbility(final), ivs = null) {
    const of = natures(final, ability);
    if (!of) return null;
    const at = NATURES.map((_, n) => (ivs ? position(final, ability, ivs, n) : (position(final, ability, same(15), n) + position(final, ability, same(16), n)) / 2));
    const best = ivs ? bestNature(final, ability, ivs) : of.indexOf(Math.max(...of)), none = at[0], top = Math.max(...at), low = Math.min(...at);
    return at.map((v, n) => { const r = v >= none ? (v - none) / (top - none || 1) : (v - none) / (none - low || 1); return n === best || r > 0.99 ? 2 : r; });
  }

  // --- one Pokemon, judged as `final` at Lv.100 ---
  // Two readings of how it hits and resists, both against every final form at its best: `trained`
  // (with 252 EVs in its two stats) and `now` (with its own EVs). The grade is about IVs and nature
  // only, among its species: `beats` (0 to 1), with a neutral nature, with the best one, and with an
  // IV of 31 in each stat that counts. null for who has no attack but Hidden Power (Unown).
  function specimen(final, { ability = firstAbility(final), ivs, nature, evs = null }) {
    const own = hiddenPower(ivs), types = S[final].types, list = movesOf(final);
    const secret = M[HIDDEN_POWER] && { ...M[HIDDEN_POWER], type: own.typeId }, secretOn = secret && isSpecialMove(secret, rules) ? "spa" : "atk";
    const secretForce = own.power * (types.includes(own.typeId) ? 1.5 : 1) * (secretOn === "atk" ? (ATK_ABILITIES[ability] ?? 1) * (ability === HUSTLE ? 0.8 : 1) : 1);
    const p = profile(final, ability), only = p.oddity === "hiddenPower", e = only ? { atk: 0, spa: 0, [secretOn]: secretForce } : strongest(final, ability);
    const x = scaleOf(final, ability, only ? e : null), attacks = Math.max(e.atk, e.spa) > 0;
    // how it does with some EVs
    const read = (evs) => {
      const s = statsOf(final, ivs, nature, evs), side = e.atk * s.atk >= e.spa * s.spa ? "atk" : "spa";
      return { side, attack: attacks ? side : null, stats: s, ...placeOf({ hits: e[side] * s[side], stands: { def: s.hp * s.def, spd: s.hp * s.spd } }) };
    };
    const { side, ...strong } = read(x.evs), { first, second, weights, evs: its } = x.as(side);
    const trained = { ...strong, stats: statsOf(final, ivs, nature, its) }, now = evs && read(evs);
    const beats = (v, n) => rarity(final, ability, position(final, ability, v, n));
    const top = only ? null : bestNature(final, ability, ivs);
    const grade = only ? null : { beats: beats(ivs, nature), letter: rarityGrade(beats(ivs, nature)), neutral: beats(ivs, 0), bestNature: top, withBest: beats(ivs, top),
      with31: Object.fromEntries(Object.keys(weights).filter((k) => ivs[k] < 31).map((k) => [k, beats({ ...ivs, [k]: 31 }, nature)])) };
    return { final, ability, first, second, weights, move: only || !attacks ? null : p.best[side], trained, now, grade,
      hiddenPower: list.has(HIDDEN_POWER) ? { type: own.typeId, power: own.power, attack: secretOn, force: secretForce * trained.stats[secretOn] } : null };
  }

  return { ids, finals, specimen, parent: (id) => parent.get(id) ?? null, has: (id) => listed.has(id),
    finalForms: (id) => finalForms(id), profile, moves, natures, natureRanks,
    bst: (id) => bstOf(S[id].baseStats), bstPct: (id) => percentile(all.bst, bstOf(S[id].baseStats)),
    statPct: (id, k) => percentile(all.stats[k], S[id].baseStats[k]), median: (k) => median(all.stats[k]) };
}

// "TM36", "HM03": the name of a machine by its index in the catalog
export function machineName(index, catalog, generation = 3) {
  const tms = catalog.machines.length - (generation >= 5 ? 6 : 8);
  return index < tms ? `TM${String(index + 1).padStart(2, "0")}` : `HM${String(index - tms + 1).padStart(2, "0")}`;
}
