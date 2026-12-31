// The desktop app (a fake Neutralino) with nothing kept: the steps to connect the backend chosen
// in Settings, the RetroArch backend started and stopped by the app, the pairing panel.
import { readFileSync } from "node:fs";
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
for (const id of ["overlay", "sheet", "scanner", "connect", "guide", "pair-panel"]) dom[id].hidden = true;

const calls = [], stored = {};
let onProcess, served = false, nextId = 1, busy = false;
globalThis.NL_PORT = 1; globalThis.NL_PATH = "/opt/it's here"; globalThis.NL_OS = "Linux";
globalThis.Neutralino = {
  init() {}, app: { exit() {} },
  events: { on: (name, fn) => { if (name === "spawnedProcess") onProcess = fn; } },
  storage: {
    getData: async (k) => { if (!(k in stored)) throw new Error("NE_ST_NOSTKEX"); return stored[k]; },
    setData: async (k, v) => { stored[k] = v; }, getKeys: async () => Object.keys(stored), removeData: async (k) => { delete stored[k]; },
  },
  os: {
    spawnProcess: async (command) => {
      calls.push(command);
      const id = nextId++;
      if (busy) setTimeout(() => onProcess({ detail: { id, action: "exit", data: 3 } }), 5);
      else served = true;
      return { id, pid: 100 + id };
    },
    updateSpawnedProcess: async (id, what) => {
      calls.push(`${what} ${id}`);
      served = false;
      setTimeout(() => onProcess({ detail: { id, action: "exit", data: 0 } }), 1);
    },
  },
};
const files = fakeFetch();
let pairPage = "<html>QR</html>";
globalThis.fetch = async (url, o) => {
  if (url.endsWith("/snapshot")) { if (!served) throw new TypeError("down"); return { ok: false, status: 503 }; }
  if (url.endsWith("/pair")) { if (!served) throw new TypeError("down"); return { ok: !!pairPage, status: pairPage ? 200 : 404, text: async () => pairPage }; }
  return files(url, o);
};
let source, opened = 0;
globalThis.EventSource = class {
  static CLOSED = 2;
  constructor(url) { this.url = url; this.readyState = 0; this.handlers = {}; source = this; opened++; }
  addEventListener(ev, fn) { this.handlers[ev] = fn; }
  close() { this.readyState = 2; }
};
globalThis.livelevelsStartupWaitMs = 10;
await import("../resources/js/main.js");
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
await settle();
const send = (snap) => source.handlers.snapshot({ data: JSON.stringify({ ...rawSnap, ...snap }) });
const silent = { backend: { name: "livelevels-retroarch", version: "1", emulator: "RetroArch" }, status: { state: "no-game", message: null, reason: "no-emulator" }, game: {}, save: null, party: [], battle: null, boxes: null };
const go = (name) => dom.nav.children.find((b) => b.dataset.screen === name).listeners.click[0]();
const apply = async (backend) => {
  dom.backend.value = backend;
  dom["settings-form"].listeners.submit[0]({ preventDefault() {} });
  await settle();
};

test("the app starts the RetroArch backend, then connects to it", () => {
  assert.deepEqual(calls, [`exec '/opt/it'\\''s here/livelevels-retroarch' -child -port 8642`]);
  assert.equal(source.url, "http://127.0.0.1:8642/events");
  assert.equal(dom["backend-row"].hidden, false);
  assert.equal(dom.backend.value, "retroarch");
});

test("RetroArch silent: its steps, not an error; Settings says it", async () => {
  source.onopen();
  send(silent);
  await settle();
  assert.equal(dom.guide.hidden, false);
  assert.equal(dom.connect.hidden, true);
  assert.equal(dom.status.hidden, true);
  assert.equal(dom.conn.textContent, "waiting");
  assert.equal(dom.info.textContent, "RetroArch not connected");
  assert.ok(dom.guide.textContent.includes("Turn on Network Commands"));
  assert.ok(!/White|melonDS/.test(dom.guide.textContent), "no single game named");
  const drawn = dom.guide.children[0];
  send(silent);
  assert.equal(dom.guide.children[0], drawn, "not drawn again for nothing (its spinner)");
});

test("RetroArch open without a game: the usual message, no steps", async () => {
  send({ ...silent, status: { state: "no-game", message: null } });
  await settle();
  assert.equal(dom.guide.hidden, true);
  assert.equal(dom["status-title"].textContent, "No game running");
});

test("Pair: only with a pairing page; it opens in a panel, Close closes it", async () => {
  assert.equal(dom["pair-row"].hidden, false);
  await dom["pair-open"].listeners.click[0]();
  assert.equal(dom["pair-panel"].hidden, false);
  assert.ok(dom["pair-frame"].srcdoc.startsWith("<html>QR</html>"));
  assert.equal(dom["pair-error"].hidden, true);
  dom["pair-close"].listeners.click[0]();
  assert.equal(dom["pair-panel"].hidden, true);
  served = false; // (mGBA paused)
  await dom["pair-open"].listeners.click[0]();
  assert.equal(dom["pair-frame"].hidden, true);
  assert.ok(dom["pair-error"].textContent.includes("doesn't answer"));
  dom["pair-close"].listeners.click[0]();
  served = true;
  pairPage = null; // a backend without the page
  source.onopen();
  await settle();
  assert.equal(dom["pair-row"].hidden, true);
  pairPage = "x";
});

test("another backend: the text at once, the change with Apply: ours stops, mGBA's steps", async () => {
  dom.guide.children.at(-1).children.at(-1).listeners.click[0]({ preventDefault() {} }); // "Use another backend"
  assert.equal(dom["screen-settings"].hidden, false);
  assert.equal(dom["settings-apply"].disabled, true, "nothing changed: Apply can't be pressed");
  dom.port.value = "9000";
  dom.port.listeners.input[0]();
  assert.equal(dom["settings-apply"].disabled, false);
  dom.port.value = "8642"; // (as before again)
  dom.port.listeners.input[0]();
  assert.equal(dom["settings-apply"].disabled, true);
  dom.backend.value = "mgba";
  dom.backend.listeners.change[0]();
  assert.equal(dom["settings-apply"].disabled, false);
  assert.ok(dom["backend-help"].textContent.includes("livelevels.lua"));
  assert.equal(calls.length, 1, "nothing before Apply");
  await apply("mgba");
  assert.deepEqual(calls.slice(1), ["stdInEnd 1"]);
  assert.equal(JSON.parse(stored.settings).backend, "mgba");
  assert.equal(dom["settings-apply"].disabled, true, "applied");
  source.onerror();
  go("main");
  await settle();
  assert.ok(dom.guide.textContent.includes("Load livelevels.lua"));
  assert.equal(calls.length, 2, "nothing started for mGBA");
});

test("other: the address and port fields", async () => {
  await apply("other");
  source.onerror();
  assert.equal(dom.guide.hidden, true);
  assert.equal(dom.connect.hidden, false);
});

test("somebody already answers on the port: used, nothing started; when it leaves, ours starts", async () => {
  served = true;
  await apply("retroarch");
  assert.equal(calls.length, 2);
  served = false;
  source.onerror();
  await settle();
  assert.equal(calls.length, 3);
});

test("another backend than the chosen one holds the port: Settings says it, until it is as chosen", async () => {
  const from = (name, emulator) => send({ ...silent, status: { state: "no-game", message: null }, backend: { name, version: "1", emulator } });
  source.onopen();
  from("livelevels-mgba", "mGBA");
  await settle();
  assert.equal(dom.info.textContent, "Connected to mGBA, not RetroArch: mGBA is already using port 8642. Close it, or choose another port here.");
  assert.ok(dom.info.classList.contains("fail"));
  from("livelevels-retroarch", "RetroArch 1.22.2");
  await settle();
  assert.equal(dom.info.textContent, "Connected to RetroArch 1.22.2");
  assert.ok(!dom.info.classList.contains("fail"));
});

test("RetroArch on another machine: nothing runs here", async () => {
  dom.host.value = "192.168.1.50";
  await apply("retroarch");
  assert.equal(calls.at(-1), "stdInEnd 2");
  assert.equal(source.url, "http://192.168.1.50:8642/events");
  source.onerror();
  assert.equal(dom.guide.hidden, true, "the panel with the address, not the steps");
  assert.equal(dom.connect.hidden, false);
});

test("the port taken by another program: said in the steps", async () => {
  busy = true;
  dom.host.value = "";
  await apply("retroarch");
  source.onerror();
  await settle();
  assert.ok(dom.guide.textContent.includes("Port 8642 is used by another program"));
  assert.ok(dom.info.textContent.startsWith("Port 8642 is used"), "in Settings too");
});

test("settings from before the choice: they were for mGBA", async () => {
  const { loadSettings } = await import("../resources/js/lib/settings.js");
  stored.settings = JSON.stringify({ port: 9000 });
  assert.equal((await loadSettings()).backend, "mgba");
  delete stored.settings;
  assert.equal((await loadSettings()).backend, "retroarch");
});

test("the links to the repository's pages: the page and its section exist here", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const src = read("../resources/js/main.js"), html = read("../resources/index.html");
  const pages = [...html.matchAll(/github\.com\/voidstarjoe\/livelevels(#[\w-]+)/g)].map((m) => "README.md" + m[1]);
  // (as guideUrl builds them, and what is added to it)
  assert.ok(src.includes('`${REPO}/blob/master/docs/${b === "other" ? "app/README.md#connect" : `backends/${b}/README.md`}`'), "guideUrl changed: update this test");
  const added = [...src.matchAll(/guideUrl\("(\w+)"\) \+ "(#[\w-]+)"/g), ...src.matchAll(/\$\{guideUrl\("(\w+)"\)\}(#[\w-]+)/g)];
  pages.push("docs/app/README.md#connect", "docs/backends/retroarch/README.md", "docs/backends/mgba/README.md",
    ...added.map((m) => `docs/backends/${m[1]}/README.md${m[2]}`));
  for (const page of pages) {
    const [file, section] = page.split("#"), text = read("../../" + file);
    const heads = [...text.matchAll(/^#+ (.+)$/gm)].map((m) => m[1].toLowerCase().replace(/[^\w\- ]/g, "").replaceAll(" ", "-"));
    assert.ok(!section || heads.includes(section), `${page}: no such section`);
  }
  assert.ok(pages.length >= 5);
});
