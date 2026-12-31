// The page inside the Android app (Capacitor): connecting to the PC. Fake DOM,
// fetch, localStorage, EventSource and Capacitor (App, KeepAwake plugins).
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, FakeElement } from "./fakedom.js";
import { rawSnap as snap, fakeFetch } from "./example.js";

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

globalThis.fetch = fakeFetch({ requests: [] });
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
const sources = [];
globalThis.EventSource = class {
  static CLOSED = 2;
  constructor(url) { this.url = url; this.readyState = 0; this.handlers = {}; sources.push(this); }
  addEventListener(ev, fn) { this.handlers[ev] = fn; }
  close() { this.readyState = 2; }
};
const source = () => sources.at(-1);
// no history entries in the app (the WebView dropped the first tap after history.back())
const historyCalls = [];
globalThis.history = { state: null, pushState: () => historyCalls.push("push"), back: () => historyCalls.push("back") };
let exits = 0;
const appListeners = {}, awake = [];
globalThis.Capacitor = {
  isNativePlatform: () => true,
  Plugins: {
    App: { getLaunchUrl: async () => ({}), addListener: (ev, fn) => { appListeners[ev] = fn; }, exitApp: () => { exits++; } },
    KeepAwake: { keepAwake: async () => { awake.push("on"); }, allowSleep: async () => { awake.push("off"); } },
  },
};

globalThis.livelevelsLiveLossMs = 40; // (the real wait: 5 s)
await import("../resources/js/main.js");
const settle = () => new Promise((r) => setTimeout(r, 10));
await settle();
const submit = (id) => dom[id].listeners.submit[0]({ preventDefault() {} });
const saved = () => JSON.parse(store["livelevels.settings"]);

test("first start: no PC yet → the connect panel, no connection", () => {
  assert.equal(sources.length, 0);
  assert.equal(dom.connect.hidden, false);
  assert.ok(dom["connect-fail"].classList.contains("off"), "nothing failed yet (the line keeps its room, invisible)");
  assert.equal(dom["connect-host"].value, "", "no host: the app can't guess it");
});

test("a wrong address is refused", () => {
  dom["connect-host"].value = "not an address";
  dom["connect-port"].value = "8642";
  submit("connect-form");
  assert.equal(sources.length, 0);
  assert.equal(dom["connect-error"].hidden, false);
  assert.ok(dom["connect-error"].textContent.includes("192.168.1.20"), "says what an address looks like");
  dom["connect-host"].value = "";
  submit("connect-form");
  assert.equal(sources.length, 0, "the app needs an address");
});

test("typed address → connects there (a spinner in the button meanwhile), saved", async () => {
  dom["connect-host"].value = "192.168.1.20";
  submit("connect-form");
  await settle();
  assert.equal(source().url, "http://192.168.1.20:8642/events");
  assert.equal(saved().host, "192.168.1.20");
  assert.equal(dom.connect.hidden, false, "the panel stays");
  assert.ok(dom["connect-go"].classList.contains("busy"), "the button shows a spinner");
  assert.equal(dom["connect-go"].attrs["aria-label"], "Connecting to 192.168.1.20:8642…");
  const before = sources.length;
  submit("connect-form");
  await settle();
  assert.equal(sources.length, before, "a click while connecting does nothing");
});

test("PC not reachable, no data → the panel with what to check", () => {
  source().onerror();
  assert.equal(dom.connect.hidden, false);
  assert.ok(dom["connect-msg"].textContent.includes("Cannot reach 192.168.1.20:8642"));
  assert.ok(!dom["connect-fail"].classList.contains("off"));
  assert.ok(!dom["connect-go"].classList.contains("busy"), "the button is back");
});

test("a backend error or another contract version, nothing kept: the message on Party / PC, not in Settings", async () => {
  source().onopen();
  source().handlers.snapshot({ data: JSON.stringify({ ...snap, status: { state: "error", message: "boom" } }) });
  await settle();
  const nav = (name) => dom.nav.children.find((b) => b.dataset.screen === name).listeners.click[0]();
  assert.equal(dom.status.hidden, false);
  assert.equal(dom["status-title"].textContent, "Backend Error");
  assert.equal(dom["status-text"].textContent, "boom");
  fromMenu("settings");
  assert.equal(dom.status.hidden, true, "Settings stays usable");
  assert.equal(dom["screen-settings"].hidden, false);
  nav("box");
  assert.equal(dom.status.hidden, false);
  nav("main");
  // a backend of another contract version: what to update; Settings says it too
  source().handlers.snapshot({ data: JSON.stringify({ ...snap, v: 99 }) });
  await settle();
  assert.equal(dom.status.hidden, false);
  assert.equal(dom["status-title"].textContent, "Backend Mismatch");
  assert.equal(dom["status-text"].textContent, "The app's version is too old for this backend. Please update it.");
  fromMenu("settings");
  assert.equal(dom.status.hidden, true);
  assert.equal(dom.info.textContent, "The app's version is too old for this backend. Please update it.");
  assert.ok(dom.info.classList.contains("fail"));
  nav("main");
  source().handlers.snapshot({ data: JSON.stringify({ ...snap, v: 1 }) });
  await settle();
  assert.equal(dom["status-text"].textContent, "The backend's version is too old for this app. Please update it.");
  source().onerror();
  awake.length = 0; // (the screen-on calls of this connection: not the next tests' business)
});

test("live, the PC not readable yet (the title screen), none kept here: a message, not a spinner", async () => {
  source().onopen();
  source().handlers.snapshot({ data: JSON.stringify({ ...snap, boxes: null }) });
  await settle();
  const nav = (name) => dom.nav.children.find((b) => b.dataset.screen === name).listeners.click[0]();
  nav("box");
  assert.equal(dom.box.textContent, "PC data not availableEnter your game once while connected to load the PC.");
  nav("main");
  source().onerror();
  awake.length = 0;
});

test("a pairing link (camera app / QR) switches PC; connected → screen kept on", async () => {
  appListeners.appUrlOpen({ url: "livelevels://connect?host=10.0.0.5&port=9000" });
  await settle();
  assert.equal(source().url, "http://10.0.0.5:9000/events");
  assert.deepEqual([saved().host, saved().port], ["10.0.0.5", 9000]);
  assert.equal(dom.port.value, 9000, "Settings show it");
  source().onopen();
  assert.deepEqual(awake, ["on"]);
  source().handlers.snapshot({ data: JSON.stringify(snap) });
  await settle();
  assert.equal(dom.connect.hidden, true);
  assert.equal(dom.party.hidden, false);
});

test("connection lost: data stays, screen may sleep; resume reconnects", () => {
  const n = sources.length;
  source().onerror();
  assert.deepEqual(awake, ["on", "off"]);
  assert.equal(dom.party.hidden, false, "the data stays");
  assert.equal(dom.connect.hidden, true);
  appListeners.resume();
  assert.equal(sources.length, n + 1, "a new connection at once");
  assert.equal(source().url, "http://10.0.0.5:9000/events");
});

test("connection lost during a battle: past the wait, the game shows offline, no battle, back on Party", async () => {
  source().onopen();
  const battle = { ...snap, seq: 50, opponent: { lastBattle: false, party: [snap.party[1]] },
    battle: { kind: "wild", double: false, pending: false, active: [
      { side: "player", position: 0, slot: 1, hp: { current: 30, max: 35 },
        stats: { atk: 20, def: 18, spe: 22, spa: 16, spd: 14 }, stages: { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 } },
      { side: "opponent", position: 1, slot: 2, hp: { current: 5, max: 22 },
        stats: { atk: 13, def: 11, spe: 16, spa: 8, spd: 11 }, stages: { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 } },
    ] } };
  const nav = (name) => dom.nav.children.find((b) => b.dataset.screen === name).listeners.click[0]();
  nav("main");
  source().handlers.snapshot({ data: JSON.stringify(battle) });
  await settle();
  assert.equal(dom["screen-battle"].hidden, false, "the battle started while on Party: Battle");
  source().onerror();
  await settle();
  assert.equal(dom["screen-battle"].hidden, false, "a short drop changes nothing");
  source().onopen(); // back at once: the wait starts again from zero on the next drop
  source().onerror();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(dom["screen-battle"].hidden, true);
  assert.equal(dom["screen-party"].hidden, false);
  assert.equal(dom.rows.hidden, true, "no battle rows");
  assert.equal(dom.conn.textContent, "offline");
  appListeners.resume(); // reconnects; the next snapshot is live again
  source().onopen();
  source().handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 51 }) });
  await settle();
  assert.equal(dom.conn.textContent, "live");
  awake.length = 0;
});

test("the pill opens Settings (change the PC)", () => {
  dom.conn.listeners.click[0]();
  assert.equal(dom["screen-settings"].hidden, false);
});

test("Settings: a typed host:port is applied", async () => {
  source().onerror(); // (the previous attempt, the pairing link's, is over)
  dom.host.value = "192.168.1.30:8650";
  dom.port.value = "8642";
  await submit("settings-form");
  await settle();
  assert.equal(source().url, "http://192.168.1.30:8650/events");
  assert.equal(dom.port.value, 8650);
  assert.ok(dom["settings-apply"].classList.contains("busy"), "Apply spins while connecting");
  const pending = sources.length;
  await submit("settings-form");
  assert.equal(sources.length, pending, "a click while connecting does nothing");
  source().onerror();
  assert.ok(!dom["settings-apply"].classList.contains("busy"));
  assert.equal(dom.info.textContent, "Cannot reach 192.168.1.30:8650.", "in place of 'Not connected'");
  assert.ok(dom.info.classList.contains("fail"));
  dom.host.value = "bad host!";
  const n = sources.length;
  await submit("settings-form");
  assert.equal(dom["settings-error"].hidden, false);
  assert.equal(sources.length, n);
});

test("the keep-awake setting", () => {
  source().onopen();
  assert.equal(awake.at(-1), "on");
  dom["keep-awake"].checked = false;
  dom["keep-awake"].listeners.change[0]();
  assert.equal(awake.at(-1), "off");
  assert.equal(saved().keepAwake, false);
});

test("the back button closes the sheet; no history entries in the app", () => {
  dom["box-sort"].listeners.click[0]();
  assert.equal(dom.sheet.hidden, false);
  appListeners.backButton({ canGoBack: false });
  assert.equal(dom.sheet.hidden, true);
  assert.deepEqual(historyCalls, []);
});

test("the back button with nothing open: first the Party screen, then out of the app", () => {
  const nav = (name) => dom.nav.children.find((b) => b.dataset.screen === name).listeners.click[0]();
  fromMenu("settings");
  const before = exits;
  appListeners.backButton({ canGoBack: false });
  assert.equal(dom["screen-party"].hidden, false, "Settings → the Party screen");
  assert.equal(exits, before, "still in the app");
  appListeners.backButton({ canGoBack: false });
  assert.equal(exits, before + 1, "from the Party screen: out");
});

test("own drags stop the browser's fling (Chrome dropped the next tap)", () => {
  let prevented = 0;
  const ev = (target) => ({ cancelable: true, target, touches: [], preventDefault: () => { prevented++; } });
  dom["sheet-panel"].listeners.touchmove[0](ev({ closest: () => null }));
  assert.equal(prevented, 1, "sheet: its drags are ours");
  dom["sheet-panel"].listeners.touchmove[0](ev({ closest: (sel) => (sel === "input" ? {} : null) }));
  assert.equal(prevented, 1, "but not the slider's");
  assert.equal(dom.overlay.listeners.touchmove.length, 1, "card overlay too");
});

test("the QR scanner: a camera that can't be opened says why in our words, no frame, Back", async () => {
  globalThis.jsQR = () => null;
  const err = (name) => Object.assign(new Error("browser text"), { name });
  for (const [name, msg] of [["NotAllowedError", "Camera access denied. Allow it in the app's settings, or type the address."],
    ["NotFoundError", "No camera found. Type the address instead."], ["NotReadableError", "Cannot open the camera."]]) {
    Object.defineProperty(globalThis.navigator, "mediaDevices", { configurable: true,
      value: { getUserMedia: async () => { throw err(name); } } });
    await dom["connect-scan"].listeners.click[0]();
    assert.equal(dom.scanner.hidden, false);
    assert.equal(dom["scanner-msg"].textContent, msg);
    assert.ok(dom.scanner.classList.contains("failed"), "no frame to aim with");
    assert.equal(dom["scanner-cancel"].textContent, "Back");
    dom["scanner-cancel"].listeners.click[0]();
    assert.equal(dom.scanner.hidden, true);
  }
});
