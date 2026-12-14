// The GUI's data beyond the live snapshot (docs/contract.md v2), cached in a
// store (lib/store.js) so the backend sends each thing once:
// - catalog: static data of a ROM (`/catalog`), per romId, fetched once;
// - boxes: the 14 PC boxes of a save (`/box/<n>`), per save id; a box is
//   fetched again only when its hash in the snapshot differs from the cached one;
// - last: the latest snapshot, shown when the backend is not reachable.
// Keys: cat-<romId>, box-<saveId>-<n>, last.
// fetchJson(url) -> parsed body (throws on HTTP errors); base() -> backend URL.

export function createData({ store, fetchJson, base, onChange = () => {}, now = () => Date.now(), saveDelayMs = 2000 }) {
  const catalogs = new Map(), catalogLoads = new Map();
  const boxes = new Map(), boxBusy = new Set();
  let lastTimer = null, lastPending = null, knownBoxes = null;

  async function catalog(romId) {
    if (catalogs.has(romId)) return catalogs.get(romId);
    if (!catalogLoads.has(romId)) {
      catalogLoads.set(romId, (async () => {
        let c = await store.get(`cat-${romId}`);
        if (!c) {
          c = await fetchJson(`${base()}/catalog`);
          if (c.romId !== romId) throw new Error(`catalog of ${c.romId}, wanted ${romId}`);
          await store.put(`cat-${romId}`, c);
        }
        catalogs.set(romId, c);
        return c;
      })().finally(() => catalogLoads.delete(romId)));
    }
    return catalogLoads.get(romId);
  }

  // the cached boxes of a save (count: how many boxes the game has), loaded into memory once
  async function loadBoxes(saveId, count) {
    for (let n = 0; n < count; n++) {
      const key = `box-${saveId}-${n}`;
      if (!boxes.has(key)) boxes.set(key, await store.get(key));
    }
  }

  // fetch the boxes whose hash changed (one at a time: easy on the emulator)
  async function syncBoxes(snap) {
    const saveId = snap.save?.id, hashes = snap.boxes?.hashes;
    if (!saveId || !hashes) return;
    await loadBoxes(saveId, hashes.length);
    let changed = false;
    for (let n = 0; n < hashes.length; n++) {
      const key = `box-${saveId}-${n}`;
      if (boxes.get(key)?.hash === hashes[n] || boxBusy.has(key)) continue;
      boxBusy.add(key);
      try {
        const box = await fetchJson(`${base()}/box/${n}`);
        if (box.save === saveId && box.index === n) {
          box.fetchedAt = now();
          boxes.set(key, box);
          await store.put(key, box);
          changed = true;
        }
      } catch { /* retried with the next snapshot */ } finally { boxBusy.delete(key); }
    }
    if (changed) onChange();
  }

  return {
    catalog,
    catalogNow: (romId) => catalogs.get(romId) ?? null,
    syncBoxes,
    loadBoxes,
    // true once the store has been read for every box of the save (loadBoxes)
    boxesLoaded: (saveId, count) => Array.from({ length: count }, (_, n) => `box-${saveId}-${n}`).every((k) => boxes.has(k)),
    // the boxes of a save as cached (null = not fetched yet)
    boxesNow: (saveId, count) => Array.from({ length: count }, (_, n) => boxes.get(`box-${saveId}-${n}`) ?? null),
    // the latest snapshot, written at most every saveDelayMs. A snapshot
    // without boxes (the PC isn't readable for a moment, e.g. on a reset)
    // keeps the boxes of the previous one of the same save: offline, the Box
    // screen finds the cached boxes through them.
    saveLast(snap) {
      const saveId = snap.save?.id;
      if (snap.boxes) knownBoxes = { saveId, boxes: snap.boxes };
      else if (saveId && knownBoxes?.saveId === saveId) snap = { ...snap, boxes: knownBoxes.boxes };
      lastPending = snap;
      if (lastTimer) return;
      lastTimer = setTimeout(() => {
        lastTimer = null;
        store.put("last", { snap: lastPending, savedAt: now() });
      }, saveDelayMs);
      lastTimer.unref?.(); // (Node tests: don't keep the process alive)
    },
    async loadLast() {
      const last = await store.get("last");
      if (last?.snap?.boxes && !knownBoxes) knownBoxes = { saveId: last.snap.save?.id, boxes: last.snap.boxes };
      return last;
    },
  };
}
