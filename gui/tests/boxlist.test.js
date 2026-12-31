// The Box screen's list (lib/boxlist.js): one flat list of the PC Pokemon,
// filters (OR inside a filter, AND between filters) and sorting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeOf } from "../resources/js/lib/judge.js";
import { NATURE_FITS, boxEntries, filterEntries, sortEntries } from "../resources/js/lib/boxlist.js";
import { snap, boxExample } from "./example.js";

const e = (name, box, slot, { types = [], grade = null, ivTotal = 0, dex = 1, level = 5, natureFit = null,
  hpType = null, ivs = { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 }, isEgg = false } = {}) =>
  ({ name, box, slot, types, grade, ivTotal, dex, level, natureFit, hpType, mon: { ivs, isEgg } });
const list = [
  e("PIDGEY", 0, 4, { types: [0, 2], grade: "B+", ivTotal: 120, dex: 16, level: 12, natureFit: "helps", hpType: 10,
    ivs: { hp: 20, atk: 25, def: 10, spe: 31, spa: 5, spd: 29 } }),
  e("SQUIRTLE", 0, 1, { types: [11], grade: "A", ivTotal: 140, dex: 7, level: 8, natureFit: "best", hpType: 13,
    ivs: { hp: 30, atk: 20, def: 25, spe: 24, spa: 31, spd: 10 } }),
  e("GYARADOS", 2, 3, { types: [11, 2], grade: "C", ivTotal: 80, dex: 130, level: 30, natureFit: "no", hpType: 10,
    ivs: { hp: 9, atk: 31, def: 8, spe: 12, spa: 10, spd: 10 } }),
  // (an egg waiting at a Day Care: IVs not decided yet)
  e("EGG", 1, 9, { types: [], grade: null, ivTotal: 90, dex: 9999, level: 5, isEgg: true, ivs: null }),
];
const names = (l) => l.map((x) => x.name);

test("entries from the cached boxes: every valid Pokemon, with what the list shows", () => {
  const out = boxEntries([boxExample, null, { ...boxExample, index: 3, mons: [{ slot: 2, invalid: true }] }], snap);
  assert.equal(out.length, 1, "not fetched boxes and invalid slots are skipped");
  const [x] = out;
  assert.deepEqual([x.box, x.slot, x.name], [0, 3, "PIDGEY"]);
  assert.match(x.grade, /^[A-ES][+-]?$/);
  assert.equal(x.ivTotal, Object.values(x.mon.ivs).reduce((a, v) => a + v, 0));
  assert.ok(NATURE_FITS.includes(x.natureFit));
  const all = [...Array(25).keys()].map((natureId) => ({ ...x.mon, natureId }));
  assert.deepEqual(boxEntries([{ ...boxExample, mons: all }], snap).filter((y) => !NATURE_FITS.includes(y.natureFit)), [], "every nature has its place in the filter");
  assert.equal(x.grade, gradeOf(x.mon, snap.catalog, snap.game), "the same letter as on its card");
  assert.ok(Number.isInteger(x.hpType) && x.hpType !== 0 && x.hpType !== 9);
});

test("filters: species text, types (OR: either slot), minimum grade; AND between them", () => {
  assert.deepEqual(names(filterEntries(list, { text: "  sQu " })), ["SQUIRTLE"]);
  assert.deepEqual(names(filterEntries(list, { types: [2] })), ["PIDGEY", "GYARADOS"], "FLYING in slot 2 counts");
  assert.deepEqual(names(filterEntries(list, { types: [11, 0] })), ["PIDGEY", "SQUIRTLE", "GYARADOS"], "WATER or NORMAL");
  assert.deepEqual(names(filterEntries(list, { grade: { op: "gte", value: "B+" } })), ["PIDGEY", "SQUIRTLE"], "unknown IVs: no grade");
  assert.deepEqual(names(filterEntries(list, { grade: { op: "lte", value: "B+" } })), ["PIDGEY", "GYARADOS"], "at most B+");
  assert.deepEqual(names(filterEntries(list, { grade: { op: "eq", values: ["A", "C"] } })), ["SQUIRTLE", "GYARADOS"], "exactly A or C");
  assert.deepEqual(names(filterEntries(list, { grade: { op: "eq", values: [] } })), [], "exactly nothing");
  assert.deepEqual(names(filterEntries(list, { types: [11], grade: { op: "gte", value: "B" } })), ["SQUIRTLE"], "WATER and at least B");
  assert.equal(filterEntries(list, {}).length, 4, "no filters: everything");
  assert.deepEqual(names(filterEntries(list, { natures: ["best", "helps"] })), ["PIDGEY", "SQUIRTLE"], "nature fit: any of them");
  assert.deepEqual(names(filterEntries(list, { stats: { spe: 24 } })), ["PIDGEY", "SQUIRTLE"], "Spe at least 24 (not the egg: IVs unknown)");
  assert.deepEqual(names(filterEntries(list, { stats: { atk: 31 } })), ["GYARADOS"]);
  assert.deepEqual(names(filterEntries(list, { stats: { atk: 20, spe: 24 } })), ["PIDGEY", "SQUIRTLE"], "every stat set must hold");
  assert.deepEqual(names(filterEntries(list, { stats: { atk: 21, spe: 24 } })), ["PIDGEY"]);
  assert.equal(filterEntries(list, { stats: { hp: 0, atk: 0 } }).length, 4, "0 = no filter on that stat");
  assert.deepEqual(names(filterEntries(list, { hpTypes: [10] })), ["PIDGEY", "GYARADOS"], "Hidden Power Fire");
  assert.deepEqual(names(filterEntries(list, { boxes: [0, 1] })), ["PIDGEY", "SQUIRTLE", "EGG"], "boxes 1 or 2");
  assert.deepEqual(names(filterEntries(list, { boxes: [0], natures: ["helps"], hpTypes: [10] })), ["PIDGEY"], "all together");
  const withItem = list.map((e) => (e.name === "SQUIRTLE" ? { ...e, mon: { ...e.mon, heldItemId: 13 } } : e));
  assert.deepEqual(names(filterEntries(withItem, { holds: true })), ["SQUIRTLE"], "holds an item");
  assert.equal(filterEntries(withItem, { holds: false }).length, 4, "switch off: no filter");
  const withHidden = list.map((e) => (e.name === "PIDGEY" ? { ...e, mon: { ...e.mon, abilitySlot: 2 } } : e));
  assert.deepEqual(names(filterEntries(withHidden, { hidden: true })), ["PIDGEY"], "with its Hidden Ability");
  assert.equal(filterEntries(withHidden, { hidden: false }).length, 4);
});

test("sorting: PC order, best grade, IV total, Pokedex, level; ties keep the PC order", () => {
  assert.deepEqual(names(sortEntries(list, "position")), ["SQUIRTLE", "PIDGEY", "EGG", "GYARADOS"]);
  assert.deepEqual(names(sortEntries(list, "grade")), ["SQUIRTLE", "PIDGEY", "GYARADOS", "EGG"]);
  assert.deepEqual(names(sortEntries(list, "ivTotal")), ["SQUIRTLE", "PIDGEY", "EGG", "GYARADOS"]);
  assert.deepEqual(names(sortEntries(list, "dex")), ["SQUIRTLE", "PIDGEY", "GYARADOS", "EGG"]);
  assert.deepEqual(names(sortEntries(list, "level")), ["GYARADOS", "PIDGEY", "SQUIRTLE", "EGG"]);
  assert.deepEqual(names(sortEntries(list, "grade", true)), ["EGG", "GYARADOS", "PIDGEY", "SQUIRTLE"], "reversed");
  const tie = [e("B", 1, 2, { level: 5 }), e("A", 0, 7, { level: 5 })];
  assert.deepEqual(names(sortEntries(tie, "level")), ["A", "B"], "same level: PC order");
  assert.deepEqual(names(list), ["PIDGEY", "SQUIRTLE", "GYARADOS", "EGG"], "the input is not changed");
});
