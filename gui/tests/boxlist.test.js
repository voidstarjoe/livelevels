// The Box screen's list (lib/boxlist.js): one flat list of the PC Pokemon,
// filters (OR inside a filter, AND between filters) and sorting.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boxEntries, filterEntries, sortEntries } from "../resources/js/lib/boxlist.js";
import { snap, boxExample } from "./example.js";

const e = (name, box, slot, { types = [], grade = null, ivTotal = 0, dex = 1, level = 5 } = {}) =>
  ({ name, box, slot, types, grade, ivTotal, dex, level });
const list = [
  e("PIDGEY", 0, 4, { types: [0, 2], grade: "B+", ivTotal: 120, dex: 16, level: 12 }),
  e("SQUIRTLE", 0, 1, { types: [11], grade: "A", ivTotal: 140, dex: 7, level: 8 }),
  e("GYARADOS", 2, 3, { types: [11, 2], grade: "C", ivTotal: 80, dex: 130, level: 30 }),
  e("EGG", 1, 9, { types: [], grade: null, ivTotal: 90, dex: 9999, level: 5 }),
];
const names = (l) => l.map((x) => x.name);

test("entries from the cached boxes: every valid Pokemon, with what the list shows", () => {
  const out = boxEntries([boxExample, null, { ...boxExample, index: 3, mons: [{ slot: 2, invalid: true }] }], snap);
  assert.equal(out.length, 1, "not fetched boxes and invalid slots are skipped");
  const [x] = out;
  assert.deepEqual([x.box, x.slot, x.name], [0, 3, "PIDGEY"]);
  assert.match(x.grade, /^[A-ES][+-]?$/);
  assert.equal(x.ivTotal, Object.values(x.mon.ivs).reduce((a, v) => a + v, 0));
});

test("filters: species text, types (OR: either slot), minimum grade; AND between them", () => {
  assert.deepEqual(names(filterEntries(list, { text: "  sQu " })), ["SQUIRTLE"]);
  assert.deepEqual(names(filterEntries(list, { types: [2] })), ["PIDGEY", "GYARADOS"], "FLYING in slot 2 counts");
  assert.deepEqual(names(filterEntries(list, { types: [11, 0] })), ["PIDGEY", "SQUIRTLE", "GYARADOS"], "WATER or NORMAL");
  assert.deepEqual(names(filterEntries(list, { grade: { op: "gte", value: "B+" } })), ["PIDGEY", "SQUIRTLE"], "eggs have no grade");
  assert.deepEqual(names(filterEntries(list, { grade: { op: "lte", value: "B+" } })), ["PIDGEY", "GYARADOS"], "at most B+");
  assert.deepEqual(names(filterEntries(list, { grade: { op: "eq", values: ["A", "C"] } })), ["SQUIRTLE", "GYARADOS"], "exactly A or C");
  assert.deepEqual(names(filterEntries(list, { grade: { op: "eq", values: [] } })), [], "exactly nothing");
  assert.deepEqual(names(filterEntries(list, { types: [11], grade: { op: "gte", value: "B" } })), ["SQUIRTLE"], "WATER and at least B");
  assert.equal(filterEntries(list, {}).length, 4, "no filters: everything");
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
