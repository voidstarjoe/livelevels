// The Box screen's list: every Pokemon in the PC as one flat list, with
// filters and sorting. Pure functions over the cached boxes (lib/data.js) and
// the catalog: no DOM.
import { TIERS } from "./mechanics.js";
import { analyze } from "./analysis.js";

// Grades from worst to best: TIERS ends with "S".
export const GRADES = TIERS;
const gradeIndex = (tier) => (tier ? GRADES.indexOf(tier) : -1);

// boxes: the cached boxes (null = not fetched yet), snap: snapshot + catalog.
// One entry per valid Pokemon: { mon, box (0-based), slot, name, types,
// dex, level, grade (verdict tier or null: eggs, unknown species), ivTotal }.
export function boxEntries(boxes, snap) {
  const catalog = snap.catalog, rules = snap.game?.rules;
  const out = [];
  for (const b of boxes) {
    if (!b) continue;
    for (const mon of b.mons ?? []) {
      if (mon.invalid) continue;
      const sp = catalog.species[String(mon.speciesId)];
      out.push({
        mon, box: b.index, slot: mon.slot,
        name: sp?.name ?? `#${mon.speciesId}`,
        types: mon.isEgg ? [] : sp?.types ?? [],
        dex: sp?.nationalDex ?? 9999,
        level: mon.level ?? 0,
        grade: mon.isEgg ? null : analyze(mon, catalog, rules)?.verdict.tier ?? null,
        ivTotal: Object.values(mon.ivs).reduce((a, v) => a + v, 0),
      });
    }
  }
  return out;
}

// filters: { text: species name contains (case-insensitive), types: type IDs
// (a Pokemon matches if it has any of them, in either slot), grade: null or
// { op: "gte" | "lte", value: tier } (at least / at most) or { op: "eq",
// values: tiers } (any of them) }. Between different filters: all must match.
// Pokemon without a grade (eggs) never match a grade filter.
export const GRADE_OPS = ["gte", "eq", "lte"];
export function gradeMatches(grade, filter) {
  if (!filter) return true;
  const g = gradeIndex(grade);
  if (g < 0) return false;
  if (filter.op === "eq") return (filter.values ?? []).includes(grade);
  const v = gradeIndex(filter.value);
  return filter.op === "lte" ? g <= v : g >= v;
}
export function filterEntries(entries, { text = "", types = [], grade = null } = {}) {
  const q = text.trim().toLowerCase();
  return entries.filter((e) => (!q || e.name.toLowerCase().includes(q))
    && (!types.length || e.types.some((t) => types.includes(t)))
    && gradeMatches(e.grade, grade));
}

// Sort keys: position (as in the PC: box, then slot), grade and ivTotal (best
// first), dex (Pokedex order), level (highest first). Ties: PC position.
export const SORTS = ["position", "grade", "ivTotal", "dex", "level"];
const byPosition = (a, b) => a.box - b.box || a.slot - b.slot;
const KEYS = {
  position: () => 0,
  grade: (a, b) => gradeIndex(b.grade) - gradeIndex(a.grade),
  ivTotal: (a, b) => b.ivTotal - a.ivTotal,
  dex: (a, b) => a.dex - b.dex,
  level: (a, b) => b.level - a.level,
};
// reverse: the whole order upside down
export function sortEntries(entries, key = "position", reverse = false) {
  const cmp = KEYS[key] ?? KEYS.position;
  const out = [...entries].sort((a, b) => cmp(a, b) || byPosition(a, b));
  return reverse ? out.reverse() : out;
}
