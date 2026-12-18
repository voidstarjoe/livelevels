// Persistent key -> JSON value storage for the GUI's caches (lib/data.js).
// Inside the Neutralino app: Neutralino.storage (files next to the app; the
// app's page origin changes at every launch, so browser storage wouldn't
// last). In a normal browser (e.g. a phone): IndexedDB. Without either (tests)
// or when they fail: memory only. Every method is async and never throws:
// get(key) (null if missing), put(key, value), del(key), keys().
import { inNeutralino } from "./settings.js";

// Neutralino keys: letters, digits, - and _, at most 50 characters
export const safeKey = (key) => String(key).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 50);

export function memoryStore() {
  const m = new Map();
  return {
    kind: "memory",
    async get(key) { return m.has(key) ? structuredClone(m.get(key)) : null; },
    async put(key, value) { m.set(key, structuredClone(value)); },
    async del(key) { m.delete(key); },
    async keys() { return [...m.keys()]; },
  };
}

function neutralinoStore(storage) {
  return {
    kind: "neutralino",
    async get(key) {
      try { return JSON.parse(await storage.getData(safeKey(key))); } catch { return null; } // missing key: throws
    },
    async put(key, value) {
      try { await storage.setData(safeKey(key), JSON.stringify(value)); } catch (e) { console.warn("storage", e); }
    },
    async del(key) {
      try { await storage.removeData(safeKey(key)); } catch { /* not there */ }
    },
    // (Neutralino keys are the safeKey() of the original ones)
    async keys() {
      try { return await storage.getKeys(); } catch { return []; }
    },
  };
}

function idbStore(idb, name = "livelevels") {
  const db = new Promise((resolve, reject) => {
    const req = idb.open(name, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const run = (mode, fn) => db.then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction("kv", mode);
    const req = fn(tx.objectStore("kv"));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  }));
  return {
    kind: "indexeddb",
    async get(key) {
      try { return (await run("readonly", (s) => s.get(key))) ?? null; } catch { return null; }
    },
    async put(key, value) {
      try { await run("readwrite", (s) => s.put(value, key)); } catch (e) { console.warn("storage", e); }
    },
    async del(key) {
      try { await run("readwrite", (s) => s.delete(key)); } catch (e) { console.warn("storage", e); }
    },
    async keys() {
      try { return (await run("readonly", (s) => s.getAllKeys())).map(String); } catch { return []; }
    },
  };
}

export function openStore() {
  if (inNeutralino() && Neutralino.storage) return neutralinoStore(Neutralino.storage);
  if (globalThis.indexedDB) return idbStore(globalThis.indexedDB);
  return memoryStore();
}
