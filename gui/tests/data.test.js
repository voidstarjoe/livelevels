// The GUI's cached data (lib/data.js): catalog once per ROM, boxes only when
// their hash changes, the latest snapshot for offline use.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createData, gameKey, CATALOG_DATA } from "../resources/js/lib/data.js";
import { memoryStore } from "../resources/js/lib/store.js";

const hashes = Array.from({ length: 14 }, (_, n) => `h${n}`);
const snapOf = (hs, save = "aaaa0001", extra = {}) => ({ game: { family: "fam", name: "Game", romId: "rom1" },
  save: { id: save, playerName: "P" + save.slice(-1), playerFemale: true, trainerId: 1 }, boxes: { current: 0, hashes: hs }, ...extra });
const gk = (save) => `fam_${save}`;
function backend() {
  const calls = [];
  const state = { romId: "rom1", hashes: [...hashes], save: "aaaa0001" };
  const fetchJson = async (url) => {
    calls.push(url);
    if (url.endsWith("/catalog")) return { v: 2, dataVersion: CATALOG_DATA, romId: state.romId, species: { 1: { name: "BULBASAUR" } }, items: { 13: "POTION" },
      moves: { 1: { name: "POUND" } }, expMax: [1000000, 600000, 1640000, 1059860, 800000, 1250000] };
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

test("catalog: one kept before it had the item names is used as it is (offline), replaced once when live", async () => {
  const store = memoryStore(), be = backend();
  const old = { v: 2, romId: "rom1", species: { 1: { name: "BULBASAUR" } } };
  await store.put("cat-rom1", old);
  const data = createData({ store, fetchJson: be.fetchJson, base: () => "http://x" });
  assert.equal((await data.catalog("rom1")).species[1].name, "BULBASAUR", "the kept one, no request (works offline)");
  assert.deepEqual(be.calls, []);
  assert.equal(await data.refreshCatalog("rom1"), true, "live: fetched again");
  assert.equal(data.catalogNow("rom1").items[13], "POTION");
  assert.equal((await store.get("cat-rom1")).items[13], "POTION", "kept with the items");
  assert.equal(await data.refreshCatalog("rom1"), false, "only once");
  assert.equal(be.calls.length, 1);
  // the backend failing: the old one stays, no retry in this session
  const store2 = memoryStore();
  await store2.put("cat-rom1", old);
  const down = createData({ store: store2, fetchJson: async () => { throw new Error("down"); }, base: () => "http://x" });
  await down.catalog("rom1");
  assert.equal(await down.refreshCatalog("rom1"), false);
  assert.deepEqual(down.catalogNow("rom1"), old);
  // a whole catalog of an older data version (e.g. names decoded the old way): stale too
  const store3 = memoryStore(), be3 = backend();
  await store3.put("cat-rom1", { ...old, dataVersion: CATALOG_DATA - 1, species: { 29: { name: "NIDORANF" } } });
  const older = createData({ store: store3, fetchJson: be3.fetchJson, base: () => "http://x" });
  await older.catalog("rom1");
  assert.equal(await older.refreshCatalog("rom1"), true, "older data version: fetched again when live");
  assert.equal(older.catalogNow("rom1").dataVersion, CATALOG_DATA);
  // the current data version: kept, never fetched again
  const store4 = memoryStore(), be4 = backend();
  await store4.put("cat-rom1", { ...old, dataVersion: CATALOG_DATA });
  const current = createData({ store: store4, fetchJson: be4.fetchJson, base: () => "http://x" });
  await current.catalog("rom1");
  assert.equal(await current.refreshCatalog("rom1"), false, "current data version: not fetched again");
  assert.deepEqual(be4.calls, []);
});

test("boxesLoaded: true once the store was read for every box, even if none is there", async () => {
  const data = createData({ store: memoryStore(), fetchJson: async () => ({}), base: () => "x" });
  assert.equal(data.boxesLoaded(gk("aaaa0001"), 14), false);
  await data.loadBoxes(gk("aaaa0001"), 14);
  assert.equal(data.boxesLoaded(gk("aaaa0001"), 14), true);
  assert.equal(data.boxesNow(gk("aaaa0001"), 14).filter(Boolean).length, 0);
});

test("gameKey: family + save id, store-safe; null without either", () => {
  assert.equal(gameKey(snapOf(hashes)), "fam_aaaa0001");
  assert.equal(gameKey({ game: { family: "a/b" }, save: { id: "x y" } }), "a_b_x_y");
  assert.equal(gameKey({ game: {}, save: { id: "1" } }), null, "older backend: no family");
  assert.equal(gameKey({ game: { family: "f" }, save: null }), null);
});

test("boxes: kept per game, only the boxes whose hash changed are fetched", async () => {
  const store = memoryStore(), be = backend();
  let changes = 0;
  const data = createData({ store, fetchJson: be.fetchJson, base: () => "http://x", onChange: () => changes++ });
  await data.syncBoxes(snapOf(hashes));
  assert.equal(be.calls.length, 14, "first time: every box");
  assert.equal(changes, 1);
  assert.deepEqual(data.boxesNow(gk("aaaa0001"), 14).map((b) => b.name), hashes.map((_, n) => `BOX ${n + 1}`));
  await data.syncBoxes(snapOf(hashes));
  assert.equal(be.calls.length, 14, "nothing changed: no request");
  be.state.hashes[5] = "new5";
  await data.syncBoxes(snapOf(be.state.hashes));
  assert.deepEqual(be.calls.slice(14), ["http://x/box/5"], "only box 5");
  // a new instance (next launch) starts from the store
  const again = createData({ store, fetchJson: be.fetchJson, base: () => "http://x" });
  await again.syncBoxes(snapOf(be.state.hashes));
  assert.equal(be.calls.length, 15, "the next launch: from the store");
  // another game: its own boxes; a box answered for another save is ignored
  be.state.save = "bbbb0002";
  await data.syncBoxes(snapOf(hashes, "bbbb0002"));
  assert.equal(data.boxesNow(gk("bbbb0002"), 14).filter(Boolean).length, 14);
  assert.equal(data.boxesNow(gk("aaaa0001"), 14)[5].hash, "new5", "the first game's boxes stay");
  be.state.save = "cccc0003";
  await data.syncBoxes(snapOf(hashes, "dddd0004"));
  assert.equal(data.boxesNow(gk("dddd0004"), 14).filter(Boolean).length, 0, "wrong save in the answer: not stored");
});

const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));

test("the latest snapshot of each game is kept, with an index of the games (written at most every few seconds)", async () => {
  const store = memoryStore();
  let t = 100, changes = 0;
  const data = createData({ store, fetchJson: async () => ({}), base: () => "x", saveDelayMs: 5, now: () => t, onChange: () => changes++ });
  data.saveLast(snapOf(hashes, "aaaa0001", { seq: 1, party: [{ speciesId: 7 }, { speciesId: 412, isEgg: true }] }));
  data.saveLast(snapOf(hashes, "aaaa0001", { seq: 2, party: [{ speciesId: 7 }] }));
  data.saveLast({ seq: 3, game: { family: "fam" }, save: null }); // no game: not kept
  assert.equal(await data.loadLast(gk("aaaa0001")), null, "not yet");
  await wait();
  assert.equal((await data.loadLast(gk("aaaa0001"))).snap.seq, 2, "the newest one");
  assert.equal(changes, 1, "the index changed: onChange");
  t = 200;
  data.saveLast(snapOf(hashes, "bbbb0002", { seq: 4 }));
  await wait();
  const games = await data.games();
  assert.deepEqual(games.map((g) => g.key), [gk("bbbb0002"), gk("aaaa0001")], "most recently seen first");
  assert.deepEqual(games[1], { key: gk("aaaa0001"), family: "fam", saveId: "aaaa0001", name: "Game", playerName: "P1",
    playerFemale: true, trainerId: 1, romId: "rom1", boxCount: 14, seenAt: 100 });
  assert.deepEqual(data.gamesNow().map((g) => g.key), games.map((g) => g.key));
  // the next launch reads the index
  const again = createData({ store, fetchJson: async () => ({}), base: () => "x" });
  assert.equal(again.gamesNow(), null, "not loaded yet");
  assert.equal((await again.games()).length, 2);
});

test("a snapshot without boxes keeps the boxes of the previous one of the same game", async () => {
  const store = memoryStore();
  const mk = () => createData({ store, fetchJson: async () => ({}), base: () => "x", saveDelayMs: 1, now: () => 1 });
  const data = mk();
  data.saveLast(snapOf(hashes, "aaaa0001", { seq: 1 }));
  data.saveLast(snapOf(hashes, "aaaa0001", { seq: 2, boxes: null })); // e.g. a reset: the PC isn't readable
  data.saveLast(snapOf(hashes, "bbbb0002", { seq: 3, boxes: null }));
  await wait();
  assert.deepEqual((await data.loadLast(gk("aaaa0001"))).snap.boxes, snapOf(hashes).boxes, "the boxes are kept");
  assert.equal((await data.loadLast(gk("bbbb0002"))).snap.boxes, null, "another game: not the first one's boxes");
  // the next launch learns the boxes from the stored snapshot
  const again = mk();
  await again.loadLast(gk("aaaa0001"));
  again.saveLast(snapOf(hashes, "aaaa0001", { seq: 5, boxes: null }));
  await wait();
  assert.deepEqual((await again.loadLast(gk("aaaa0001"))).snap.boxes, snapOf(hashes).boxes);
});

test("deleteGame: its entry, snapshot and boxes; the ROM's catalog and icons only when no game uses it", async () => {
  const store = memoryStore(), be = backend();
  const data = createData({ store, fetchJson: be.fetchJson, base: () => "http://x", saveDelayMs: 1 });
  await data.catalog("rom1");
  await store.put("icon-rom1-7", "data:7");
  for (const save of ["aaaa0001", "bbbb0002"]) {
    be.state.save = save;
    await data.syncBoxes(snapOf(hashes, save));
    data.saveLast(snapOf(hashes, save));
    await wait();
  }
  await data.deleteGame(gk("aaaa0001"));
  const keys = await store.keys();
  assert.deepEqual((await data.games()).map((g) => g.key), [gk("bbbb0002")]);
  assert.equal(keys.filter((k) => k.startsWith(`box-${gk("aaaa0001")}`)).length, 0, "its boxes");
  assert.ok(!keys.includes(`last-${gk("aaaa0001")}`), "its snapshot");
  assert.equal(data.boxesNow(gk("aaaa0001"), 14).filter(Boolean).length, 0, "not in memory either");
  assert.ok(keys.includes("cat-rom1") && keys.includes("icon-rom1-7"), "the ROM is still used by the other game");
  assert.equal(keys.filter((k) => k.startsWith(`box-${gk("bbbb0002")}`)).length, 14, "the other game's boxes stay");
  await data.deleteGame(gk("bbbb0002"));
  assert.deepEqual(await store.keys(), ["games"], "last game gone: the ROM's data too");
});

test("dropOldKeys: the keys from before games (one last, boxes per save id)", async () => {
  const store = memoryStore();
  for (const k of ["last", "box-bd79416e-0", "box-bd79416e-13", "last-fam_x", "box-fam_x-0", "cat-rom1", "icon-rom1-1"]) await store.put(k, 1);
  const data = createData({ store, fetchJson: async () => ({}), base: () => "x" });
  await data.dropOldKeys();
  assert.deepEqual((await store.keys()).sort(), ["box-fam_x-0", "cat-rom1", "icon-rom1-1", "last-fam_x"]);
});

test("the final forms chosen for a game's Pokemon: kept in the store, each game its own", async () => {
  const store = memoryStore(), make = () => createData({ store, fetchJson: async () => null, base: () => "http://x" });
  const a = make();
  assert.equal(a.formsNow("g1"), undefined, "not read yet");
  assert.deepEqual(await a.loadForms("g1"), {});
  const saving = a.saveForms("g1", { "7-9": 135 });
  assert.deepEqual(a.formsNow("g1"), { "7-9": 135 }, "at once");
  await saving;
  const b = make();
  assert.deepEqual([await b.loadForms("g1"), await b.loadForms("g2")], [{ "7-9": 135 }, {}], "after a restart");
});
