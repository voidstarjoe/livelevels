// The page inside the Android app (Capacitor): connecting to the PC. Fake DOM,
// fetch, localStorage, EventSource and Capacitor (App, KeepAwake plugins).
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFakeDom, FakeElement } from "./fakedom.js";
import { rawSnap as snap, fakeFetch } from "./example.js";

const IDS = ["conn", "info", "game", "settings-form", "port", "lang", "status", "hint", "party", "rows",
  "battle", "box", "nav", "screen-box", "screen-party", "screen-battle", "screen-settings", "screen-games", "games", "games-btn", "view-title",
  "box-search", "box-search-clear", "box-sort", "box-filter", "box-filter-count", "box-active-line", "box-clear", "box-active", "topbar",
  "sheet", "sheet-panel", "sheet-body", "overlay", "overlay-track", "loading", "drawer-side", "animations",
  "connect", "connect-msg", "connect-checks", "connect-scan", "connect-form", "connect-host", "connect-port",
  "host", "keep-awake", "settings-error", "settings-scan", "scanner", "scanner-video", "scanner-msg", "scanner-cancel"];
const dom = installFakeDom(IDS);
for (const name of ["box", "main", "settings"]) {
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
const appListeners = {}, awake = [];
globalThis.Capacitor = {
  isNativePlatform: () => true,
  Plugins: {
    App: { getLaunchUrl: async () => ({}), addListener: (ev, fn) => { appListeners[ev] = fn; } },
    KeepAwake: { keepAwake: async () => { awake.push("on"); }, allowSleep: async () => { awake.push("off"); } },
  },
};

await import("../resources/js/main.js");
const settle = () => new Promise((r) => setTimeout(r, 10));
await settle();
const submit = (id) => dom[id].listeners.submit[0]({ preventDefault() {} });
const saved = () => JSON.parse(store["ivev.settings"]);

test("first start: no PC yet → the connect panel, no connection", () => {
  assert.equal(sources.length, 0);
  assert.equal(dom.connect.hidden, false);
  assert.equal(dom.hint.hidden, true, "the desktop hint (load the script) is not for the phone");
  assert.ok(dom["connect-msg"].textContent.includes("scan the QR code"));
  assert.equal(dom["connect-checks"].hidden, true, "nothing failed yet");
});

test("a wrong address is refused", () => {
  dom["connect-host"].value = "not an address";
  dom["connect-port"].value = "8642";
  submit("connect-form");
  assert.equal(sources.length, 0);
  assert.ok(dom["connect-msg"].textContent.includes("192.168.1.20"), "says what an address looks like");
});

test("typed address → connects there (spinner meanwhile), saved", async () => {
  dom["connect-host"].value = "192.168.1.20";
  submit("connect-form");
  await settle();
  assert.equal(source().url, "http://192.168.1.20:8642/events");
  assert.equal(saved().host, "192.168.1.20");
  assert.equal(dom.connect.hidden, true);
  assert.equal(dom.loading.hidden, false);
  assert.equal(dom.loading.dataset.label, "Connecting to 192.168.1.20:8642…");
});

test("PC not reachable, no data → the panel with what to check", () => {
  source().onerror();
  assert.equal(dom.connect.hidden, false);
  assert.ok(dom["connect-msg"].textContent.includes("Cannot reach 192.168.1.20:8642"));
  assert.equal(dom["connect-checks"].hidden, false);
});

test("a pairing link (camera app / QR) switches PC; connected → screen kept on", async () => {
  appListeners.appUrlOpen({ url: "ivev://connect?host=10.0.0.5&port=9000" });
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

test("the pill opens Settings (change the PC)", () => {
  dom.conn.listeners.click[0]();
  assert.equal(dom["screen-settings"].hidden, false);
});

test("Settings: a typed host:port is applied", async () => {
  dom.host.value = "192.168.1.30:8650";
  dom.port.value = "8642";
  await submit("settings-form");
  await settle();
  assert.equal(source().url, "http://192.168.1.30:8650/events");
  assert.equal(dom.port.value, 8650);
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

test("own drags stop the browser's fling (Chrome dropped the next tap)", () => {
  let prevented = 0;
  const ev = (target) => ({ cancelable: true, target, touches: [], preventDefault: () => { prevented++; } });
  dom["sheet-panel"].listeners.touchmove[0](ev({ closest: () => null }));
  assert.equal(prevented, 1, "sheet: its drags are ours");
  dom["sheet-panel"].listeners.touchmove[0](ev({ closest: (sel) => (sel === "input" ? {} : null) }));
  assert.equal(prevented, 1, "but not the slider's");
  assert.equal(dom.overlay.listeners.touchmove.length, 1, "card overlay too");
});
