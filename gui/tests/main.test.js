// Loads the whole page script (main.js) in a fake browser: fake DOM, fetch
// (serves the i18n files), localStorage and EventSource. Then simulates a
// connection and a snapshot and checks that the page gets drawn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeDom, FakeElement } from "./fakedom.js";
import { rawSnap as snap, fakeFetch } from "./example.js";

const IDS = ["conn", "info", "game", "settings-form", "port", "lang", "status", "hint", "party", "rows",
  "battle", "box", "nav", "screen-box", "screen-party", "screen-battle", "screen-settings"];
const dom = installFakeDom(IDS);
// the nav buttons (index.html): one per screen
for (const name of ["box", "main", "settings"]) {
  const b = new FakeElement("button");
  b.dataset.screen = name;
  dom.nav.append(b);
}
const click = (name) => dom.nav.children.find((b) => b.dataset.screen === name).listeners.click[0]();
// every id used by main.js must exist in index.html
const html = readFileSync(new URL("../resources/index.html", import.meta.url), "utf8");
const mainSrc = readFileSync(new URL("../resources/js/main.js", import.meta.url), "utf8");
for (const m of mainSrc.matchAll(/\$\("([\w-]+)"\)/g)) {
  test(`index.html has #${m[1]}`, () => assert.ok(html.includes(`id="${m[1]}"`)));
  assert.ok(IDS.includes(m[1]), `add #${m[1]} to IDS in this test`);
}

const requests = [];
const iconRequests = () => requests.filter((u) => u.includes("/icon/"));
globalThis.fetch = fakeFetch({ requests });
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
let source;
globalThis.EventSource = class {
  static CLOSED = 2;
  constructor(url) { this.url = url; this.readyState = 0; this.handlers = {}; source = this; }
  addEventListener(ev, fn) { this.handlers[ev] = fn; }
  close() { this.readyState = 2; }
};

await import("../resources/js/main.js");
const settle = () => new Promise((r) => setTimeout(r, 10));
await settle();


test("connects to the default port", () => {
  assert.equal(source.url, "http://127.0.0.1:8642/events");
  assert.equal(dom.conn.textContent, "Connecting…");
});

test("starts on the Party screen", () => {
  assert.equal(dom["screen-party"].hidden, false);
  assert.equal(dom["screen-box"].hidden, true);
  assert.equal(dom["screen-settings"].hidden, true);
});

test("a snapshot draws the page (after fetching the ROM's catalog once)", async () => {
  source.onopen();
  source.handlers.snapshot({ data: JSON.stringify(snap) });
  assert.equal(dom.status.textContent, "Loading the game data…", "contract v2: the catalog comes apart");
  await settle();
  assert.equal(requests.filter((u) => u.endsWith("/catalog")).length, 1);
  assert.equal(dom.status.hidden, true);
  assert.equal(dom.conn.textContent, "Live");
  assert.equal(dom.hint.hidden, true, "the start hint must disappear");
  assert.equal(dom.party.hidden, false);
  assert.ok(dom.party.textContent.includes("PIDGEY") && dom.party.textContent.includes("Verdict"));
  assert.ok(dom.info.textContent.includes("frlgplus"), "backend/version/updated: in Settings");
  assert.equal(dom.game.textContent, snap.game.name, "ROM name under the connection chip");
  assert.equal(dom.rows.hidden, true, "no battle in the example");
  assert.equal(dom["screen-party"].className, "screen fill", "out of battle: the card fills the screen");
  assert.ok(iconRequests().includes(`http://127.0.0.1:8642/icon/${snap.party[0].speciesId}`), "icons requested");
  // the PC boxes: each fetched once (their hashes are new), the current one shown
  assert.equal(requests.filter((u) => /\/box\/\d+$/.test(u)).length, 14);
  assert.equal(dom.box.hidden, false);
  assert.ok(dom.box.textContent.startsWith("BOX 1"), "the current box, with its name");
  assert.ok(dom.box.textContent.includes("PIDGEY"));
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 43 }) });
  await settle();
  assert.equal(requests.filter((u) => u.endsWith("/catalog") || /\/box\/\d+$/.test(u)).length, 15,
    "the next snapshot: nothing fetched again");
});

test("a battle snapshot draws the battle cards", () => {
  const battle = { ...snap, seq: 43, opponent: { lastBattle: false, party: [snap.party[1]] },
    battle: { kind: "wild", double: false, pending: false, active: [
      { side: "player", position: 0, slot: 1, hp: { current: 30, max: 35 },
        stats: { atk: 20, def: 18, spe: 22, spa: 16, spd: 14 }, stages: { atk: 1, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 } },
      { side: "opponent", position: 1, slot: 2, hp: { current: 5, max: 22 },
        stats: { atk: 13, def: 11, spe: 16, spa: 8, spd: 11 }, stages: { atk: 0, def: -2, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 } },
    ] } };
  source.handlers.snapshot({ data: JSON.stringify(battle) });
  assert.equal(dom.rows.hidden, false);
  assert.equal(dom.party.hidden, true, "in battle the two rows replace the party carousel");
  assert.equal(dom["screen-party"].className, "screen battle");
  const [own, foe] = dom.rows.children;
  assert.deepEqual([own.className, foe.className], ["row own", "row foe"]);
  const ownSlides = own.children[0].children, foeSlides = foe.children[0].children;
  assert.equal(ownSlides.length, snap.party.length, "the whole party, in party order");
  assert.deepEqual(ownSlides.map((s) => s.className), snap.party.map((m) => (m.slot === 1 ? "slide active" : "slide")),
    "the Pokemon on the field are marked");
  assert.ok(ownSlides.every((s) => s.children[1]?.className === "row-hint down"), "an arrow down under every own card");
  assert.ok(foeSlides.every((s) => s.children[1]?.className === "row-hint up"), "an arrow up on every opponent card");
  // analysis: the wild opponent's is open, yours closed; separate states
  const an = (slides) => slides[0].findAll((e) => (e.className ?? "").startsWith("analysis"))[0];
  assert.equal(an(foeSlides).className, "analysis open");
  assert.equal(an(foeSlides).attrs["data-group"], "wild");
  assert.equal(an(ownSlides).className, "analysis");
  assert.equal(an(ownSlides).attrs["data-group"], "own");
  // closing the wild one's doesn't touch yours (and vice versa)
  an(foeSlides).children[0].listeners.click[0]();
  source.handlers.snapshot({ data: JSON.stringify({ ...battle, seq: 45 }) });
  const rowsNow = dom.rows.children;
  assert.equal(an(rowsNow[1].children[0].children).className, "analysis", "wild: closed now");
  assert.equal(an(rowsNow[0].children[0].children).className, "analysis", "yours: still closed");
  an(rowsNow[0].children[0].children).children[0].listeners.click[0]();
  source.handlers.snapshot({ data: JSON.stringify({ ...battle, seq: 46 }) });
  assert.equal(an(dom.rows.children[0].children[0].children).className, "analysis open", "yours: open");
  assert.equal(an(dom.rows.children[1].children[0].children).className, "analysis", "wild: still closed");
  an(dom.rows.children[0].children[0].children).children[0].listeners.click[0](); // back to closed
  assert.deepEqual(foeSlides.map((s) => s.className), ["slide active"]);
  assert.ok(foeSlides[0].findAll((e) => e.className.startsWith("stage-row")).length > 0, "foe stage chart");
  // a fainted opponent is greyed out
  const ko = { ...battle, seq: 44, opponent: { lastBattle: false, party: [snap.party[1], { ...snap.party[0], slot: 1, hp: { current: 0, max: 35 } }] } };
  source.handlers.snapshot({ data: JSON.stringify(ko) });
  assert.ok(dom.rows.children[1].children[0].children[1].children[0].className.includes("fainted"));
  assert.equal(dom.rows.children[0], own, "rows kept across snapshots");
});

test("party carousel: the scrolling track is kept across snapshots (scroll position survives)", () => {
  assert.equal(dom.party.children.length, 1, "no 'Party' title");
  const track = dom.party.children[0];
  assert.equal(track.className, "carousel");
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 77 }) });
  assert.equal(dom.party.children[0], track, "same element");
  assert.ok(track.children.length >= 1 && track.children[0].className.startsWith("card"));
});

test("nav: switches screens; a new snapshot doesn't move away", () => {
  click("box");
  assert.deepEqual([dom["screen-box"].hidden, dom["screen-party"].hidden, dom["screen-settings"].hidden], [false, true, true]);
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 99 }) });
  assert.equal(dom["screen-box"].hidden, false, "still on Box");
  click("settings");
  assert.deepEqual([dom["screen-box"].hidden, dom["screen-party"].hidden, dom["screen-settings"].hidden], [true, true, false]);
  assert.equal(dom.nav.children[2].attrs["aria-current"], "page");
  click("main");
  assert.equal(dom["screen-party"].hidden, false);
});

test("no 'last battle' box: the opponent's row shows only during a battle", () => {
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 100, battle: null,
    opponent: { lastBattle: true, party: [snap.party[1]] } }) });
  assert.equal(dom.rows.hidden, true);
});

test("backend gone: retrying state", () => {
  source.readyState = 0;
  source.onerror();
  assert.equal(dom.conn.textContent, "Backend not reachable, retrying…");
  assert.equal(dom.party.hidden, false, "the last data stays on screen");
});

test("unsupported game and incompatible contract", () => {
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, status: { state: "unsupported", message: "unsupported game AGB-BPEE" } }) });
  assert.equal(dom.status.hidden, false);
  assert.ok(dom.status.textContent.includes("AGB-BPEE"));
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, v: 1 }) });
  assert.ok(dom.conn.textContent.startsWith("Incompatible backend"));
});
