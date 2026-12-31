// The GUI's data beyond the live snapshot (docs/dev/README.md v2), cached in a
// store (lib/store.js) so the backend sends each thing once, and kept per
// game (game.family + save.id, see gameKey) so every game seen can be viewed
// offline:
// - catalog: static data of a ROM (`/catalog`), per romId, fetched once;
// - boxes: the PC boxes of a game (`/box/<n>`); a box is fetched again only
//   when its hash in the snapshot differs from the cached one;
// - last: the latest snapshot of a game, shown while it isn't live;
// - games: the index of the games seen (for the Games page).
// Keys: cat-<romId>, box-<game>-<n>, last-<game>, games (icons:
// icon-<romId>-<id>, lib/icons.js). Before games existed: last, box-<save>-<n>
// (dropped by dropOldKeys).
// fetchJson(url) -> parsed body (throws on HTTP errors); base() -> backend URL.

// The game a snapshot belongs to, as a store-safe key; null without a save
// (or from a backend older than game.family).
export function gameKey(snap) {
  const family = snap?.game?.family, id = snap?.save?.id;
  if (!family || !id) return null;
  return `${family}_${id}`.replace(/[^A-Za-z0-9_]/g, "_").slice(0, 40);
}

// The index entry of a game from one of its snapshots.
function gameEntry(snap, key, seenAt) {
  return {
    key, family: snap.game.family, saveId: snap.save.id, name: snap.game.name ?? snap.game.family,
    playerName: snap.save.playerName ?? null, playerFemale: snap.save.playerFemale ?? null, trainerId: snap.save.trainerId ?? null, romId: snap.game.romId ?? null,
    boxCount: snap.boxes?.hashes?.length ?? 0, seenAt,
  };
}

// the catalog's data version this GUI expects (contract: catalog.dataVersion)
export const CATALOG_DATA = 3;

export function createData({ store, fetchJson, base, onChange = () => {}, now = () => Date.now(), saveDelayMs = 2000 }) {
  const catalogs = new Map(), catalogLoads = new Map();
  const boxes = new Map(), boxBusy = new Set();
  const pending = new Map(); // game key -> snapshot waiting to be written
  const knownBoxes = new Map(); // game key -> the latest `boxes` seen
  let lastTimer = null, games = null;
  const forms = new Map(); // game key -> the final forms chosen for its Pokemon
  const eggSeen = new Map(); // game key -> the personality of the last waiting egg looked at (null: none)

  // a kept catalog older than CATALOG_DATA (`stale`: missing fields, names decoded the old way):
  // used as it is (it works offline); refreshCatalog() fetches a newer one, once per session, when live
  const stale = new Set(), refreshed = new Set();
  const fetchCatalog = async (romId) => {
    const c = await fetchJson(`${base()}/catalog`);
    if (c.romId !== romId) throw new Error(`catalog of ${c.romId}, wanted ${romId}`);
    await store.put(`cat-${romId}`, c);
    return c;
  };
  async function catalog(romId) {
    if (catalogs.has(romId)) return catalogs.get(romId);
    if (!catalogLoads.has(romId)) {
      catalogLoads.set(romId, (async () => {
        let c = await store.get(`cat-${romId}`);
        if (!c) c = await fetchCatalog(romId);
        else if ((c.dataVersion ?? 0) < CATALOG_DATA) stale.add(romId);
        catalogs.set(romId, c);
        return c;
      })().finally(() => catalogLoads.delete(romId)));
    }
    return catalogLoads.get(romId);
  }
  // → true if a newer catalog replaced the stale one
  async function refreshCatalog(romId) {
    if (!stale.has(romId) || refreshed.has(romId)) return false;
    refreshed.add(romId);
    try {
      catalogs.set(romId, await fetchCatalog(romId));
      stale.delete(romId);
      return true;
    } catch (e) {
      console.warn("catalog refresh", e);
      return false;
    }
  }

  // the cached boxes of a game (count: how many boxes the game has), loaded into memory once
  async function loadBoxes(game, count) {
    for (let n = 0; n < count; n++) {
      const key = `box-${game}-${n}`;
      if (!boxes.has(key)) boxes.set(key, await store.get(key));
    }
  }

  // fetch the boxes whose hash changed (one at a time: easy on the emulator)
  async function syncBoxes(snap) {
    const game = gameKey(snap), hashes = snap.boxes?.hashes;
    if (!game || !hashes) return;
    await loadBoxes(game, hashes.length);
    let changed = false;
    for (let n = 0; n < hashes.length; n++) {
      const key = `box-${game}-${n}`;
      if (boxes.get(key)?.hash === hashes[n] || boxBusy.has(key)) continue;
      boxBusy.add(key);
      try {
        const box = await fetchJson(`${base()}/box/${n}`);
        if (box.save === snap.save.id && box.index === n) {
          box.fetchedAt = now();
          boxes.set(key, box);
          await store.put(key, box);
          changed = true;
        }
      } catch { /* retried with the next snapshot */ } finally { boxBusy.delete(key); }
    }
    if (changed) onChange();
  }

  // the index of the games, loaded once
  async function loadGames() {
    games ??= (await store.get("games")) ?? [];
    return games;
  }

  async function writePending() {
    const list = await loadGames();
    const savedAt = now();
    for (const [key, snap] of pending) {
      await store.put(`last-${key}`, { snap, savedAt });
      const entry = gameEntry(snap, key, savedAt), i = list.findIndex((g) => g.key === key);
      if (i < 0) list.push(entry); else list[i] = entry;
    }
    pending.clear();
    await store.put("games", list);
    onChange();
  }

  return {
    catalog,
    catalogNow: (romId) => catalogs.get(romId) ?? null,
    refreshCatalog,
    syncBoxes,
    loadBoxes,
    // true once the store has been read for every box of the game (loadBoxes)
    boxesLoaded: (game, count) => Array.from({ length: count }, (_, n) => `box-${game}-${n}`).every((k) => boxes.has(k)),
    // the boxes of a game as cached (null = not fetched yet)
    boxesNow: (game, count) => Array.from({ length: count }, (_, n) => boxes.get(`box-${game}-${n}`) ?? null),

    // The latest snapshot of a live game (and its index entry), written at
    // most every saveDelayMs. A snapshot without boxes (the PC isn't readable
    // for a moment, e.g. on a reset) keeps the game's previous boxes: offline,
    // the Box screen finds the cached boxes through them.
    saveLast(snap) {
      const key = gameKey(snap);
      if (!key) return;
      if (snap.boxes) knownBoxes.set(key, snap.boxes);
      else if (knownBoxes.has(key)) snap = { ...snap, boxes: knownBoxes.get(key) };
      pending.set(key, snap);
      if (lastTimer) return;
      lastTimer = setTimeout(() => { lastTimer = null; writePending(); }, saveDelayMs);
      lastTimer.unref?.(); // (Node tests: don't keep the process alive)
    },
    // the latest `boxes` summary known for a game (live or kept), or null
    boxesOf: (key) => knownBoxes.get(key) ?? null,
    // → { snap, savedAt } or null
    async loadLast(key) {
      if (!key) return null;
      const last = await store.get(`last-${key}`);
      if (last?.snap?.boxes && !knownBoxes.has(key)) knownBoxes.set(key, last.snap.boxes);
      return last;
    },

    // the games seen, most recently seen first (gamesNow: null until loaded)
    async games() {
      return [...await loadGames()].sort((a, b) => b.seenAt - a.seenAt);
    },
    gamesNow: () => (games ? [...games].sort((a, b) => b.seenAt - a.seenAt) : null),
    // The egg waiting at the Day Care that was last looked at (its personality), per game:
    // undefined until read from the store (loadEggSeen), null for none.
    eggSeenNow: (key) => eggSeen.get(key),
    async loadEggSeen(key) {
      if (!eggSeen.has(key)) eggSeen.set(key, (await store.get(`eggseen-${key}`)) ?? null);
      return eggSeen.get(key);
    },
    async markEggSeen(key, pid) {
      eggSeen.set(key, pid);
      await store.put(`eggseen-${key}`, pid);
    },
    // The final forms chosen for its Pokemon (judge.js): undefined until read from the store
    formsNow: (key) => forms.get(key),
    async loadForms(key) {
      if (!forms.has(key)) forms.set(key, (await store.get(`forms-${key}`)) ?? {});
      return forms.get(key);
    },
    async saveForms(key, all) {
      forms.set(key, all);
      await store.put(`forms-${key}`, all);
    },
    // Deletes a game: its index entry, last snapshot and boxes; a ROM's
    // catalog and icons go too when no game left uses that ROM.
    async deleteGame(key) {
      const list = await loadGames();
      const i = list.findIndex((g) => g.key === key);
      if (i < 0) return;
      const [gone] = list.splice(i, 1);
      pending.delete(key);
      knownBoxes.delete(key);
      await store.put("games", list);
      await store.del(`last-${key}`);
      await store.del(`eggseen-${key}`);
      eggSeen.delete(key);
      await store.del(`forms-${key}`);
      forms.delete(key);
      for (const k of [...boxes.keys()]) if (k.startsWith(`box-${key}-`)) boxes.delete(k);
      const romUsed = list.some((g) => g.romId === gone.romId);
      for (const k of await store.keys()) {
        if (k.startsWith(`box-${key}-`)) await store.del(k);
        else if (gone.romId && !romUsed && (k === `cat-${gone.romId}` || k.startsWith(`icon-${gone.romId}-`))) await store.del(k);
      }
      if (gone.romId && !romUsed) catalogs.delete(gone.romId);
    },
    // The keys used before games existed (one `last`, boxes per save id):
    // dropped, the next connection fills the new ones.
    async dropOldKeys() {
      for (const k of await store.keys()) {
        if (k === "last" || /^box-[0-9a-f]{8}-\d+$/.test(k)) await store.del(k);
      }
    },
  };
}
