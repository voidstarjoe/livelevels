// The GUI's cached data (lib/data.js): catalog once per ROM, boxes only when
// their hash changes, the latest snapshot for offline use.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createData } from "../resources/js/lib/data.js";
import { memoryStore } from "../resources/js/lib/store.js";

const hashes = Array.from({ length: 14 }, (_, n) => `h${n}`);
const snapOf = (hs, save = "aaaa0001") => ({ save: { id: save }, boxes: { current: 0, hashes: hs } });
function backend() {
  const calls = [];
  const state = { romId: "rom1", hashes: [...hashes], save: "aaaa0001" };
  const fetchJson = async (url) => {
    calls.push(url);
    if (url.endsWith("/catalog")) return { v: 2, romId: state.romId, species: { 1: { name: "BULBASAUR" } } };
    const n = Number(url.match(/\/box\/(\d+)$/)[1]);
    return { v: 2, romId: state.romId, save: state.save, index: n, name: `BOX ${n + 1}`, hash: state.hashes[n], mons: [] };
  };
  return { calls, state, fetchJson };
}

test("catalog: fetched once per ROM, then from the store (also by a new instance)", async () => {
  const store = memoryStore(), be = backend();
  const data = createData({ store, fetchJson: be.fetchJson, base: () => "http://x" });
  assert.equal(data.catalogNow("rom1"), null);
  const [a, b] = await Promise.all([data.catalog("rom1"), data.catalog("rom1")]);
  assert.equal(a, b);
  assert.equal(a.species[1].name, "BULBASAUR");
  assert.equal(data.catalogNow("rom1"), a);
  assert.deepEqual(be.calls, ["http://x/catalog"], "one request");
  const again = createData({ store, fetchJson: be.fetchJson, base: () => "http://x" });
  await again.catalog("rom1");
  assert.equal(be.calls.length, 1, "the next launch reads the store");
  await assert.rejects(again.catalog("rom2"), /catalog of rom1/, "a catalog of another ROM is refused");
});

test("boxes: only the boxes whose hash changed are fetched", async () => {
  const store = memoryStore(), be = backend();
  let changes = 0;
  const data = createData({ store, fetchJson: be.fetchJson, base: () => "http://x", onChange: () => changes++ });
  await data.syncBoxes(snapOf(hashes));
  assert.equal(be.calls.length, 14, "first time: every box");
  assert.equal(changes, 1);
  assert.deepEqual(data.boxesNow("aaaa0001", 14).map((b) => b.name), hashes.map((_, n) => `BOX ${n + 1}`));
  await data.syncBoxes(snapOf(hashes));
  assert.equal(be.calls.length, 14, "nothing changed: no request");
  be.state.hashes[5] = "new5";
  await data.syncBoxes(snapOf(be.state.hashes));
  assert.deepEqual(be.calls.slice(14), ["http://x/box/5"], "only box 5");
  assert.equal(data.boxesNow("aaaa0001", 14)[5].hash, "new5");
  // a new instance (next launch) starts from the store
  const again = createData({ store, fetchJson: be.fetchJson, base: () => "http://x" });
  await again.syncBoxes(snapOf(be.state.hashes));
  assert.equal(be.calls.length, 15, "the next launch: from the store");
  // another save: its own boxes; a box answered for another save is ignored
  be.state.save = "bbbb0002";
  await data.syncBoxes(snapOf(hashes, "bbbb0002"));
  assert.equal(data.boxesNow("bbbb0002", 14).filter(Boolean).length, 14);
  assert.equal(data.boxesNow("aaaa0001", 14)[5].hash, "new5", "the first save's boxes stay");
  be.state.save = "cccc0003";
  await data.syncBoxes(snapOf(hashes, "dddd0004"));
  assert.equal(data.boxesNow("dddd0004", 14).filter(Boolean).length, 0, "wrong save in the answer: not stored");
});

test("the latest snapshot is kept for offline use, written at most every few seconds", async () => {
  const store = memoryStore();
  const data = createData({ store, fetchJson: async () => ({}), base: () => "x", saveDelayMs: 10, now: () => 123 });
  data.saveLast({ seq: 1 });
  data.saveLast({ seq: 2 });
  assert.equal(await data.loadLast(), null, "not yet");
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(await data.loadLast(), { snap: { seq: 2 }, savedAt: 123 }, "the newest one");
});

test("a snapshot without boxes keeps the boxes of the previous one of the same save", async () => {
  const store = memoryStore();
  const mk = () => createData({ store, fetchJson: async () => ({}), base: () => "x", saveDelayMs: 1, now: () => 1 });
  const wait = () => new Promise((r) => setTimeout(r, 10));
  const data = mk();
  data.saveLast({ seq: 1, ...snapOf(hashes) });
  data.saveLast({ seq: 2, save: { id: "aaaa0001" }, boxes: null }); // e.g. a reset: the PC isn't readable
  await wait();
  assert.deepEqual((await data.loadLast()).snap, { seq: 2, ...snapOf(hashes) }, "the boxes are kept");
  data.saveLast({ seq: 3, save: { id: "bbbb0002" }, boxes: null });
  await wait();
  assert.equal((await data.loadLast()).snap.boxes, null, "another save: not the first one's boxes");
  // the next launch learns the boxes from the stored snapshot
  data.saveLast({ seq: 4, ...snapOf(hashes) });
  await wait();
  const again = mk();
  await again.loadLast();
  again.saveLast({ seq: 5, save: { id: "aaaa0001" }, boxes: null });
  await wait();
  assert.deepEqual((await again.loadLast()).snap.boxes, snapOf(hashes).boxes);
});

test("boxesLoaded: true once the store was read for every box, even if none is there", async () => {
  const data = createData({ store: memoryStore(), fetchJson: async () => ({}), base: () => "x" });
  assert.equal(data.boxesLoaded("aaaa0001", 14), false);
  await data.loadBoxes("aaaa0001", 14);
  assert.equal(data.boxesLoaded("aaaa0001", 14), true);
  assert.equal(data.boxesNow("aaaa0001", 14).filter(Boolean).length, 0);
});
