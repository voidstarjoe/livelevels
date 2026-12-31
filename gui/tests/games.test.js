// Several games kept (lib/data.js) and the Games page: startup with no live
// game shows the Games page; a row views a game offline; another game going
// live doesn't move you; delete asks first. Fake DOM, fetch, EventSource and
// a small fake IndexedDB holding two games.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, FakeElement } from "./fakedom.js";
import { rawSnap, fakeFetch } from "./example.js";

const IDS = ["dlist", "ddetail", "dwrap", "rail", "rail-menu", "conn", "info", "game", "settings-form", "settings-apply", "port", "lang", "status", "party", "rows",
  "battle", "box", "nav", "screen-box", "screen-party", "screen-battle", "screen-settings", "screen-games", "screen-daycare", "page-dots", "daycare", "daycare-empty", "games", "more-btn", "more-menu", "more-back", "screen-atlas", "atlas", "atlas-list", "atlas-none", "atlas-head", "atlas-col", "atlas-search", "atlas-search-clear",
  "atlas-sort", "atlas-filter", "atlas-filter-count", "atlas-active", "atlas-active-line", "atlas-clear", "atlas-card", "atlas-track", "atlas-pop", "atlas-detail", "view-title",
  "box-search", "box-search-clear", "box-sort", "box-filter", "box-filter-count", "box-active-line", "box-clear", "box-active", "topbar",
  "sheet", "sheet-panel", "sheet-body", "overlay", "overlay-track", "loading", "drawer-side", "animations",
  "connect", "connect-first", "guide", "backend", "backend-row", "backend-help", "pair-row", "pair-open", "pair-panel", "pair-frame", "pair-error", "pair-close", "nodata", "nodata-retry", "status-title", "status-text", "connect-msg", "connect-fail", "connect-error", "connect-scan", "connect-form", "connect-go", "connect-host", "connect-port",
  "host", "keep-awake", "base-stats", "radar-center", "category", "category-row", "category-gen", "battle-chart", "wild-chart", "settings-error", "settings-scan", "scanner", "scanner-video", "scanner-msg", "scanner-cancel"];
const dom = installFakeDom(IDS);
// the two pages in the menu under the top bar's three dots
for (const name of ["games", "settings"]) {
  const b = new FakeElement("button");
  b.dataset.more = name;
  dom["more-menu"].append(b);
}
const fromMenu = (name) => dom["more-menu"].children.find((b) => b.dataset.more === name).listeners.click[0]();
for (const name of ["box", "main", "atlas"]) {
  const b = new FakeElement("button");
  b.dataset.screen = name;
  dom.nav.append(b);
}
dom.overlay.hidden = dom.sheet.hidden = dom.scanner.hidden = dom.connect.hidden = true;

// a minimal IndexedDB: one database, one object store "kv"
function fakeIndexedDB(kv) {
  const later = (fn) => setTimeout(fn, 0);
  const request = (fn) => { const r = {}; later(() => { r.result = fn(); r.onsuccess?.(); }); return r; };
  const db = {
    transaction() {
      const tx = {};
      let pending = 0;
      const done = () => { if (--pending === 0) later(() => tx.oncomplete?.()); };
      tx.objectStore = () => {
        const op = (fn) => { pending++; const r = request(fn); later(() => later(done)); return r; };
        return {
          get: (k) => op(() => (kv.has(k) ? structuredClone(kv.get(k)) : undefined)),
          put: (v, k) => op(() => { kv.set(k, structuredClone(v)); }),
          delete: (k) => op(() => { kv.delete(k); }),
          getAllKeys: () => op(() => [...kv.keys()]),
        };
      };
      return tx;
    },
  };
  return { open: () => { const r = {}; later(() => { r.result = db; r.onsuccess?.(); }); return r; } };
}
const game = (save, name, seenAt, female) => ({
  snap: { ...rawSnap, save: { id: save, playerName: name, playerFemale: female, trainerId: 7 }, battle: null },
  entry: { key: `frlgplus_${save}`, family: "frlgplus", saveId: save, name: "Pokemon FRLG+", playerName: name, playerFemale: female, trainerId: 7,
    romId: rawSnap.game.romId, party: [], boxCount: 14, seenAt },
});
const A = game("aaaa0001", "ASH", 100, false), B = game("bbbb0002", "MISTY", 200, true);
const kv = new Map([
  ["games", [A.entry, B.entry]],
  [`last-${A.entry.key}`, { snap: A.snap, savedAt: 100 }],
  [`last-${B.entry.key}`, { snap: B.snap, savedAt: 200 }],
  ["last", { snap: rawSnap, savedAt: 1 }], // from before games: dropped
]);
globalThis.indexedDB = fakeIndexedDB(kv);
globalThis.livelevelsStartupWaitMs = 30;
globalThis.fetch = fakeFetch({ requests: [] });
const ls = {};
globalThis.localStorage = { getItem: (k) => ls[k] ?? null, setItem: (k, v) => { ls[k] = v; } };
let source = null;
globalThis.EventSource = class {
  static CLOSED = 2;
  constructor(url) { this.url = url; this.readyState = 0; this.handlers = {}; source = this; }
  addEventListener(ev, fn) { this.handlers[ev] = fn; }
  close() { this.readyState = 2; }
};
globalThis.history = { state: null, pushState() {}, back() {} };

await import("../resources/js/main.js");
const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const rows = () => dom.games.children.filter((c) => c.className?.startsWith("game-row"));
const text = (e) => e.textContent;

test("startup: no live game, several kept → after the wait, the Games page (most recent first)", async () => {
  assert.equal(dom["screen-games"].hidden, true, "not before the wait");
  assert.equal(dom.loading.hidden, false, "waiting for the backend: the spinner");
  await settle(80);
  assert.equal(dom["screen-games"].hidden, false);
  assert.deepEqual(rows().map((r) => text(r).includes("MISTY") ? "B" : "A"), ["B", "A"]);
  assert.ok(text(rows()[0]).includes("00007"));
  // the player as a card's OT line: the name in the game's red (a girl) / blue, then "ID 00007" muted
  const player = rows()[0].findAll((e) => e.className === "game-player")[0];
  assert.deepEqual(player.children.map((c) => [c.className, c.textContent]), [["ot-f", "MISTY"], ["muted", "  ID 00007"]]);
  assert.equal(rows()[1].findAll((e) => e.className === "ot-m")[0]?.textContent, "ASH");
  assert.ok(!kv.has("last"), "the key from before games is dropped");
});

test("the Games page left without choosing: what the backend says, or the steps; never an empty page", async () => {
  const go = (name) => dom.nav.children.find((b) => b.dataset.screen === name).listeners.click[0]();
  const says = (status) => source.handlers.snapshot({ data: JSON.stringify({ ...rawSnap, status, game: {}, save: null, party: [], battle: null, boxes: null }) });
  source.onopen();
  says({ state: "no-game", message: null, reason: "no-emulator" }); // (while on the Games page)
  await settle();
  go("main");
  assert.equal(dom.guide.hidden, false);
  assert.ok(text(dom.guide).includes("Open RetroArch"));
  fromMenu("games");
  assert.equal(dom.guide.hidden, true);
  says({ state: "no-game", message: null });
  go("box");
  assert.equal(dom.status.hidden, false);
  assert.equal(text(dom["status-title"]), "No game running");
  fromMenu("games");
});

test("a row views that game offline, on Party", async () => {
  const open = rows()[1].children.find((c) => c.className === "game-open");
  open.listeners.click[0]();
  await settle();
  assert.equal(dom["screen-party"].hidden, false);
  assert.equal(dom.conn.textContent, "offline");
  assert.equal(dom.party.hidden, false);
});

test("another game going live doesn't move you; it shows live on the Games page", async () => {
  source.readyState = 1;
  source.onopen?.();
  source.handlers.snapshot({ data: JSON.stringify({ ...B.snap, seq: 9 }) });
  await settle();
  assert.equal(dom["screen-party"].hidden, false, "still on ASH's game");
  assert.equal(dom.conn.textContent, "offline", "the pill is about the game viewed");
  fromMenu("games");
  const misty = rows().find((r) => text(r).includes("MISTY"));
  assert.ok(misty.children.some((c) => c.className.includes("pill live")), "the live pill");
  assert.ok(!misty.children.some((c) => c.className?.includes("game-delete")), "the live game can't be deleted");
  const ash = rows().find((r) => text(r).includes("ASH"));
  assert.ok(ash.className.includes("current"), "the game viewed is marked");
  // the live game: a tap views it live
  misty.children.find((c) => c.className === "game-open").listeners.click[0]();
  await settle();
  assert.equal(dom.conn.textContent, "live");
});

test("delete: asks in the row, then removes the game's kept data", async () => {
  fromMenu("games");
  const ash = () => rows().find((r) => text(r).includes("ASH"));
  ash().children.find((c) => c.className?.includes("game-delete")).listeners.click[0]();
  assert.ok(ash().className.includes("confirm"));
  const buttons = () => ash().children[1].children[1].children; // details, then question + [Cancel, Delete]
  assert.ok(text(ash()).includes("ASH"), "the details stay");
  buttons().find((c) => text(c) === "Cancel").listeners.click[0]();
  assert.ok(!ash().className.includes("confirm"), "cancel: back to the row");
  ash().children.find((c) => c.className?.includes("game-delete")).listeners.click[0]();
  buttons().find((c) => c.className === "danger").listeners.click[0]();
  await settle(50);
  assert.equal(ash(), undefined);
  assert.ok(!kv.has("last-frlgplus_aaaa0001"));
  assert.equal(kv.get("games").length, 1);
});

test("live, but the PC isn't readable yet (title screen): the boxes kept for the game show, no spinner", async () => {
  // the example save (the fake backend's boxes belong to it) goes live: its boxes are fetched and kept
  source.handlers.snapshot({ data: JSON.stringify({ ...rawSnap, seq: 20 }) });
  await settle(2200); // (the games index is written at most every 2 s)
  fromMenu("games");
  rows().find((r) => text(r).includes(rawSnap.save.playerName)).children.find((c) => c.className === "game-open").listeners.click[0]();
  await settle(50);
  // then the title screen: same save, PC not readable
  source.handlers.snapshot({ data: JSON.stringify({ ...rawSnap, seq: 21, boxes: null }) });
  await settle(50);
  dom.nav.children.find((b) => b.dataset.screen === "box").listeners.click[0]();
  await settle(50);
  assert.ok(!dom.box.className.includes("loading"), "not the spinner");
  assert.ok(dom.box.children.length > 0, "the kept PC rows");
});

test("the game replays its recap (fake party/PC): the viewed game stays with its kept data, pill 'live'", async () => {
  source.handlers.snapshot({ data: JSON.stringify({ type: "snapshot", v: 2, seq: 30, backend: rawSnap.backend,
    status: { state: "replay", message: null }, game: { code: "AGB-BPRE" } }) });
  await settle(50);
  assert.equal(dom.conn.textContent, "live", "the backend answers: live, no 'recap' pill");
  assert.equal(dom.status.hidden, true, "no notice: the kept data shows");
  assert.ok(dom.box.children.length > 0 && !dom.box.className.includes("loading"), "the kept PC, not the fake one");
  source.handlers.snapshot({ data: JSON.stringify({ ...rawSnap, seq: 31 }) });
  await settle(50);
  assert.equal(dom.conn.textContent, "live", "the recap ends: live again");
});
