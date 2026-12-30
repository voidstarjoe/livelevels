// Loads the whole page script (main.js) in a fake browser: fake DOM, fetch
// (serves the i18n files), localStorage and EventSource. Then simulates a
// connection and a snapshot and checks that the page gets drawn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeDom, FakeElement } from "./fakedom.js";
import { rawSnap as snap, fakeFetch, catalog, boxExample } from "./example.js";
import { judge, natureEffectOn } from "../resources/js/lib/judge.js";
import { hiddenPower } from "../resources/js/lib/mechanics.js";
// the example box's Pokemon: its nature fit, IVs and Hidden Power type name
function boxExampleMon() {
  const m = boxExample.mons[0];
  return { fit: { best: "best", tie: "best", helps: "helps", none: "doesn't help", costs: "doesn't help" }[natureEffectOn(judge(m, catalog, snap.game), m.natureId)], ivs: m.ivs, hp: catalog.types[hiddenPower(m.ivs).typeId] };
}

const IDS = ["dlist", "ddetail", "dwrap", "rail", "rail-menu", "conn", "info", "game", "settings-form", "settings-apply", "port", "lang", "status", "party", "rows",
  "battle", "box", "nav", "screen-box", "screen-party", "screen-battle", "screen-settings", "screen-games", "screen-daycare", "page-dots", "daycare", "daycare-empty", "games", "more-btn", "more-menu", "more-back", "more-game", "screen-atlas", "atlas", "atlas-list", "atlas-none", "atlas-search", "atlas-search-clear",
  "atlas-sort", "atlas-filter", "atlas-filter-count", "atlas-active", "atlas-active-line", "atlas-clear", "atlas-card", "atlas-track", "atlas-pop", "view-title",
  "box-search", "box-search-clear", "box-sort", "box-filter", "box-filter-count", "box-active-line", "box-clear", "box-active", "topbar",
  "sheet", "sheet-panel", "sheet-body", "overlay", "overlay-track", "loading", "drawer-side", "animations",
  "connect", "connect-first", "guide", "backend", "backend-row", "backend-help", "pair-row", "pair-open", "pair-panel", "pair-frame", "pair-error", "pair-close", "nodata", "nodata-retry", "status-title", "status-text", "connect-msg", "connect-fail", "connect-error", "connect-scan", "connect-form", "connect-go", "connect-host", "connect-port",
  "host", "keep-awake", "base-stats", "category", "category-row", "category-gen", "battle-chart", "wild-chart", "settings-error", "settings-scan", "scanner", "scanner-video", "scanner-msg", "scanner-cancel"];
const dom = installFakeDom(IDS);
// the nav buttons (index.html): one per screen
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
// the PC section's dots (index.html)
for (const page of ["box", "daycare"]) {
  const b = new FakeElement("button");
  b.dataset.page = page;
  dom["page-dots"].append(b);
}
dom.overlay.hidden = dom.sheet.hidden = dom.scanner.hidden = dom.connect.hidden = true; // hidden in index.html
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
// the page's own listeners (document.addEventListener), e.g. the drawers' outside tap
const pageListeners = {};
document.addEventListener = (ev, fn) => { (pageListeners[ev] ??= []).push(fn); };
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
  assert.equal(dom.conn.textContent, "connecting");
});

test("starts on the Party screen", () => {
  assert.equal(dom["screen-party"].hidden, false);
  assert.equal(dom["screen-box"].hidden, true);
  assert.equal(dom["screen-settings"].hidden, true);
});

test("a snapshot draws the page (after fetching the ROM's catalog once)", async () => {
  source.onopen();
  source.handlers.snapshot({ data: JSON.stringify(snap) });
  assert.equal(dom.loading.hidden, false, "contract v2: the catalog comes apart; the spinner while it loads");
  assert.equal(dom.loading.children[0].children[0].className, "spinner");
  assert.equal(dom.connect.hidden, true);
  await settle();
  assert.equal(requests.filter((u) => u.endsWith("/catalog")).length, 1);
  assert.equal(dom.status.hidden, true);
  assert.equal(dom.loading.hidden, true, "loaded: no spinner");
  assert.equal(dom.conn.textContent, "live");
  assert.equal(dom.connect.hidden, true, "the connect panel must disappear");
  assert.equal(dom.party.hidden, false);
  assert.ok(dom.party.textContent.includes("PIDGEY") && dom.party.textContent.includes("Quick Analysis"));
  assert.ok(dom.info.textContent.startsWith("Connected to mGBA, not RetroArch"), "what is connected: in Settings (the example is mGBA's, RetroArch is the default)");
  assert.equal(dom.game.textContent, snap.game.name, "ROM name under the connection chip");
  assert.equal(dom.rows.hidden, true, "no battle in the example");
  assert.equal(dom["screen-party"].className, "screen fill", "out of battle: the card fills the screen");
  assert.ok(iconRequests().includes(`http://127.0.0.1:8642/icon/${snap.party[0].speciesId}`), "icons requested");
  // the PC boxes: each fetched once (their hashes are new), the current one shown
  assert.equal(requests.filter((u) => /\/box\/\d+$/.test(u)).length, 14);
  assert.equal(dom.box.hidden, false);
  assert.equal(dom.box.children.length, 1, "one PC Pokemon in the example boxes");
  assert.equal(dom.box.children[0].className, "box-row");
  assert.ok(dom.box.textContent.includes("PIDGEY"));
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 43 }) });
  await settle();
  assert.equal(requests.filter((u) => u.endsWith("/catalog") || /\/box\/\d+$/.test(u)).length, 15,
    "the next snapshot: nothing fetched again");
});

test("beside an ally: their card next to yours, both opponents above, their moves against both of you", () => {
  const zero = { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 };
  const a = (side, slot, position) => ({ side, slot, position, hp: { current: 5, max: 9 }, stats: { atk: 1, def: 1, spe: 1, spa: 1, spd: 1 }, stages: zero });
  const [x, y] = snap.party, theirs = { ...y, slot: 1, pid: 777 };
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 42, opponent: { lastBattle: false, party: [{ ...x, slot: 1, pid: 555 }, { ...y, slot: 2, pid: 556 }] },
    battle: { kind: "trainer", double: true, pending: false, trainer: null, second: { trainer: null, firstSlot: 2 },
      active: [a("player", 1, 0), a("opponent", 1, 1), a("opponent", 2, 3)], ally: { trainer: null, party: [theirs], active: [a("player", 1, 2)] } } }) });
  const pids = (half) => half.children[0].children.filter((c) => c.getAttribute("data-field") != null).map((c) => c.getAttribute("data-pid"));
  const [foe, , own] = dom.battle.children, all = (half) => half.children[0].children.map((c) => c.getAttribute("data-pid"));
  assert.deepEqual([pids(foe), pids(own)], [["556", "555"], [String(x.pid), "777"]]);
  // two teams on a side: the two on the field in the middle, each one's bench on its side, the next in the party nearest
  assert.deepEqual(all(own), [...snap.party.slice(1).map((m) => String(m.pid)).reverse(), String(x.pid), "777"]);
  const bars = (half) => half.children.slice(1).map((d) => d.className);
  assert.deepEqual([bars(foe), bars(own)], [["drawer", "drawer right"], ["drawer", "drawer right"]], "a bar per team, one from each edge");
  const ally = own.children[0].children.at(-1);
  assert.ok(!/EXP|EVs|IVs|EV yield/.test(ally.textContent), "a trainer's: no EXP, IVs, EVs or yield");
  assert.equal(dom.rows.children[1].children[0].children.length, snap.party.length + 1, "its full card in your row, after yours");
  // an ally against one trainer: that side as in any double (its bar alone, the one on the field first)
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 42.2, opponent: { lastBattle: false, party: [{ ...x, slot: 1, pid: 555 }, { ...y, slot: 2, pid: 556 }] },
    battle: { kind: "trainer", double: true, pending: false, trainer: null, second: null,
      active: [a("player", 1, 0), a("opponent", 2, 1)], ally: { trainer: null, party: [theirs], active: [a("player", 1, 2)] } } }) });
  assert.deepEqual([all(foe), bars(foe), bars(own).length], [["556", "555"], ["drawer"], 2]);
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 42.5, battle: null }) });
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
  const [foe, own] = dom.rows.children; // as in the game: the opponent above, you below
  assert.deepEqual([foe.className, own.className], ["row foe", "row own"]);
  const ownSlides = own.children[0].children, foeSlides = foe.children[0].children;
  // each row has its own drawer: its Pokemon, the one on the field marked
  const drawerMons = (row) => row.children[1].children[0].children[1].children[1].children;
  const drawerTitle = (row) => row.children[1].children[0].children[1].children[0].textContent;
  assert.equal(drawerTitle(foe), "Wild Pokémon");
  assert.match(drawerMons(foe)[0].children[2].textContent, /^(\+\d (HP|Atk|Def|Spe|SpA|SpD))+$/, "the opponent's: its EV yield");
  assert.deepEqual(drawerMons(own).map((b) => b.className.includes("on-field")), snap.party.map((m) => m.slot === 1));
  assert.deepEqual(drawerMons(foe).map((b) => b.className), ["drawer-mon on-field current"], "the wild one: on the field, shown");
  assert.equal(ownSlides.length, snap.party.length, "the whole party, in party order");
  assert.deepEqual(ownSlides.map((s) => s.className), snap.party.map((m) => (m.slot === 1 ? "slide active" : "slide")),
    "the Pokemon on the field are marked");
  assert.ok(ownSlides.every((s) => s.children[1]?.className === "row-hint up"), "an arrow up on every own card");
  assert.ok(foeSlides.every((s) => s.children[1]?.className === "row-hint down"), "an arrow down under every opponent card");
  // analysis: yours open, the opponent's closed (by default); separate states
  const an = (slides) => slides[0].findAll((e) => (e.className ?? "").startsWith("analysis"))[0];
  assert.equal(an(foeSlides).className, "analysis");
  assert.equal(an(foeSlides).attrs["data-group"], "wild");
  assert.equal(an(ownSlides).className, "analysis open");
  assert.equal(an(ownSlides).attrs["data-group"], "own");
  // opening the opponent's doesn't touch yours (and vice versa)
  an(foeSlides).children[0].listeners.click[0]();
  source.handlers.snapshot({ data: JSON.stringify({ ...battle, seq: 45 }) });
  const rowsNow = dom.rows.children;
  assert.equal(an(rowsNow[0].children[0].children).className, "analysis open", "opponent: open now");
  assert.equal(an(rowsNow[1].children[0].children).className, "analysis open", "yours: still open");
  an(rowsNow[1].children[0].children).children[0].listeners.click[0]();
  source.handlers.snapshot({ data: JSON.stringify({ ...battle, seq: 46 }) });
  assert.equal(an(dom.rows.children[1].children[0].children).className, "analysis", "yours: closed");
  assert.equal(an(dom.rows.children[0].children[0].children).className, "analysis open", "opponent: still open");
  an(dom.rows.children[1].children[0].children).children[0].listeners.click[0](); // back to open
  assert.deepEqual(foeSlides.map((s) => s.className), ["slide active"]);
  assert.ok(foeSlides[0].findAll((e) => e.className.startsWith("stage-row")).length > 0, "foe stage chart");
  // a fainted opponent: its full card keeps its colors (FNT says it), its icon in the bar is grey
  const ko = { ...battle, seq: 44, opponent: { lastBattle: false, party: [snap.party[1], { ...snap.party[0], slot: 1, hp: { current: 0, max: 35 } }] } };
  source.handlers.snapshot({ data: JSON.stringify(ko) });
  const koCard = dom.rows.children[0].children[0].children[1].children[0];
  assert.ok(!koCard.className.includes("fainted") && koCard.textContent.includes("FNT"));
  assert.equal(dom.rows.children[0].findAll((e) => e.className.includes("drawer-mon") && e.className.includes("fainted")).length, 1);
  assert.equal(dom.rows.children[1], own, "rows kept across snapshots");
});

test("Box screen: filters, then a row opens the card over the list; a swipe down closes it", () => {
  const own = dom.box.children[0].children[3].textContent; // PIDGEY's grade (the GUI's analysis)
  const rowsNow = () => dom.box.children.filter((c) => c.className === "box-row").length;
  // the species filter
  dom["box-search"].value = "rat";
  dom["box-search"].listeners.input[0]();
  assert.equal(rowsNow(), 0);
  assert.equal(dom.box.textContent, "No matches", "only the search: no button");
  assert.equal(dom["box-search-clear"].hidden, false, "text: the × shows");
  dom["box-search-clear"].listeners.click[0]();
  assert.equal(dom["box-search"].value, "");
  assert.equal(dom["box-search-clear"].hidden, true);
  assert.equal(rowsNow(), 1, "cleared: everything again");
  dom["box-search"].value = "pidg";
  dom["box-search"].listeners.input[0]();
  assert.equal(rowsNow(), 1);
  // the toolbar: Sort shows the current order; Filter its count (none yet)
  assert.equal(dom["box-sort"].textContent, "↓ PC order");
  assert.equal(dom["box-filter-count"].hidden, true);
  assert.equal(dom["box-active-line"].hidden, true, "no active filters: no line");
  // the Filter sheet: six collapsible sections, all closed (no active filter);
  // it is redrawn after every choice, so elements are looked up again
  dom["box-filter"].listeners.click[0]();
  assert.equal(dom.sheet.hidden, false);
  assert.equal(rowsNow(), 1, "just opened: no filter yet");
  const secs = () => dom["sheet-body"].children;
  const content = (i) => secs()[i].children[1].children[0].children[0]; // section > body > inner > content
  assert.deepEqual(secs().map((x) => x.children[0].textContent),
    ["Type▸", "Grade▸", "Nature▸", "Minimum IVs▸", "Hidden Power▸", "Items▸", "Box▸"]);
  assert.ok(secs().every((x) => x.className === "sheet-section collapsible"), "all closed");
  secs()[1].children[0].listeners.click[0](); // open Grade
  assert.equal(secs()[1].className, "sheet-section collapsible open");
  // grade: the operator, then the grid (S first); at least / at most: one
  // grade, a second tap unpicks it
  const ops = () => content(1).children[0], grid = () => content(1).children[1];
  const pick = (g) => grid().children.find((b) => b.textContent === g).listeners.click[0]();
  const lit = () => grid().children.filter((b) => b.className.includes(" on")).length;
  assert.deepEqual(ops().children.map((b) => b.textContent), ["At least", "Exactly", "At most"]);
  assert.equal(grid().children.length, 16);
  assert.equal(grid().children[0].textContent, "S", "S first");
  assert.equal(lit(), 0, "nothing picked");
  const gridBefore = grid();
  pick("S");
  assert.equal(grid(), gridBefore, "a pick updates the sheet in place (rebuilding it cost a frame on the phone)");
  assert.equal(rowsNow(), 0, "at least S");
  assert.equal(dom.box.textContent, "No matchesClear filters", "a filter: the message offers to clear the filters");
  assert.equal(dom["box-active"].children[0].textContent, "≥ S ×");
  assert.equal(dom["box-filter-count"].textContent, "1");
  assert.equal(secs()[1].children[0].textContent, "Grade1▸", "the section shows its count");
  assert.equal(secs()[1].className, "sheet-section collapsible open", "redrawn: still open");
  pick("E-");
  assert.equal(lit(), 1, "at least: one grade only");
  assert.equal(rowsNow(), 1, "at least E-");
  pick("E-");
  assert.equal(dom["box-active"].children.length, 0, "a second tap unpicks: no filter");
  ops().children[2].listeners.click[0](); // at most
  pick("S");
  assert.equal(rowsNow(), 1, "at most S");
  ops().children[1].listeners.click[0](); // exactly: starts empty, not from the grade picked before
  assert.equal(lit(), 0);
  assert.equal(ops().children[1].className, "seg-btn on", "exactly stays chosen with nothing picked");
  assert.equal(dom["box-active"].children.length, 0, "exactly nothing = no filter");
  pick("S");
  assert.equal(rowsNow(), 0, "exactly S");
  pick(own);
  assert.equal(rowsNow(), 1, "exactly S or its grade");
  assert.equal(dom["box-active"].children[0].textContent, `= S, ${own} ×`);
  // types: the 17 badges (not ???), any of them
  secs()[0].children[0].listeners.click[0]();
  const typePick = (name) => content(0).children.find((b) => b.textContent === name).listeners.click[0]();
  assert.equal(content(0).children.length, 17);
  typePick("Water");
  assert.equal(rowsNow(), 0, "PIDGEY is not WATER");
  typePick("Flying");
  assert.equal(rowsNow(), 1, "WATER or FLYING");
  assert.equal(dom["box-filter-count"].textContent, "3", "two types + the grade");
  // nature fit, a stat's IV, Hidden Power, box
  const mon = boxExampleMon();
  secs()[2].children[0].listeners.click[0]();
  assert.deepEqual(content(2).children.map((b) => b.textContent), ["best", "helps", "doesn't help"]);
  content(2).children.find((b) => b.textContent !== mon.fit).listeners.click[0]();
  assert.equal(rowsNow(), 0, "another nature fit");
  content(2).children.find((b) => b.textContent === mon.fit).listeners.click[0]();
  assert.equal(rowsNow(), 1, "or its own");
  // minimum IVs: a threshold per stat (0 = off); every set one must hold
  secs()[3].children[0].listeners.click[0]();
  const statRow = () => content(3).children[0], slider = () => content(3).children[1].children[0];
  const statBox = (i) => statRow().children[i];
  assert.deepEqual(statRow().children.map((b) => b.textContent), ["HP–", "Atk–", "Def–", "Spe–", "SpA–", "SpD–"], "all off");
  assert.equal(statBox(0).className, "seg-btn on", "HP picked first");
  statBox(3).listeners.click[0](); // pick Spe
  assert.equal(statBox(3).className, "seg-btn on");
  assert.equal(slider().value, "0");
  slider().value = String(mon.ivs.spe + 1);
  slider().listeners.input[0]();
  assert.equal(rowsNow(), 0, "Spe above its IV");
  assert.equal(statBox(3).children[1].textContent, `≥ ${mon.ivs.spe + 1}`, "the box shows its threshold live");
  slider().value = String(mon.ivs.spe);
  slider().listeners.input[0]();
  slider().listeners.change[0](); // released: the counts are updated
  assert.equal(rowsNow(), 1, "Spe at least its IV");
  assert.deepEqual(statBox(3).className.split(" ").sort(), ["on", "seg-btn", "set"], "set and picked");
  statBox(1).listeners.click[0](); // pick Atk: Spe stays set
  assert.equal(statBox(3).className, "seg-btn set", "set, not picked");
  assert.equal(statBox(1).className, "seg-btn on");
  slider().value = String(mon.ivs.atk);
  slider().listeners.input[0]();
  slider().listeners.change[0]();
  assert.equal(rowsNow(), 1, "Atk and Spe at least their IVs");
  assert.equal(secs()[3].children[0].textContent, "Minimum IVs2▸", "two stats set");
  assert.ok(dom["box-active"].textContent.includes(`Atk ≥ ${mon.ivs.atk} ×`) && dom["box-active"].textContent.includes(`Spe ≥ ${mon.ivs.spe} ×`));
  slider().value = "0"; // Atk back to 0: off
  slider().listeners.input[0]();
  slider().listeners.change[0]();
  assert.equal(statBox(1).children[1].textContent, "–");
  assert.ok(!dom["box-active"].textContent.includes("Atk ≥"));
  // the chip's × turns Spe off
  dom["box-active"].children.find((c) => c.textContent.startsWith("Spe ≥")).listeners.click[0]();
  assert.ok(!dom["box-active"].textContent.includes("Spe ≥"));
  secs()[4].children[0].listeners.click[0]();
  assert.equal(content(4).children.length, 16, "Hidden Power: 16 types");
  content(4).children.find((b) => b.textContent !== mon.hp).listeners.click[0]();
  assert.equal(rowsNow(), 0);
  content(4).children.find((b) => b.textContent === mon.hp).listeners.click[0]();
  assert.equal(rowsNow(), 1);
  // Items: one switch, "Holds an item" (the example's PC Pokemon hold nothing)
  secs()[5].children[0].listeners.click[0]();
  const holds = content(5).children[1];
  assert.equal(content(5).textContent, "Holds an item");
  holds.checked = true;
  holds.listeners.change[0]();
  assert.equal(rowsNow(), 0, "nobody holds an item");
  assert.ok(dom["box-active"].textContent.includes("Holds an item"), "a chip");
  holds.checked = false;
  holds.listeners.change[0]();
  assert.equal(rowsNow(), 1);
  secs()[6].children[0].listeners.click[0]();
  assert.equal(content(6).children.length, 14, "the 14 boxes"); // (Gen 3: no Hidden Ability section before it)
  assert.equal(content(6).children[0].textContent, "1", "default names (BOX 1…) are left out");
  assert.equal(content(6).className, "box-grid numbers");
  content(6).children[1].listeners.click[0]();
  assert.equal(rowsNow(), 0, "box 2 only");
  content(6).children[0].listeners.click[0]();
  assert.equal(rowsNow(), 1, "box 1 or 2");
  // the backdrop closes the sheet; reopened, the sections with filters are open
  dom.sheet.listeners.click[0]({ target: dom.sheet });
  assert.equal(dom.sheet.hidden, true);
  dom["box-filter"].listeners.click[0]();
  assert.equal(ops().children[1].className, "seg-btn on", "exactly, as left");
  assert.equal(lit(), 2);
  // a swipe down on the panel closes it (the content is at its top)
  const panel = dom["sheet-panel"];
  panel.clientHeight = 300;
  const onPanel = (type, y, ms) => panel.listeners[type][0]({ type, pointerId: 2, button: 0, clientX: 50, clientY: y, timeStamp: ms });
  onPanel("pointerdown", 100, 0); onPanel("pointermove", 130, 500); onPanel("pointerup", 130, 1000);
  assert.equal(dom.sheet.hidden, false, "30px slowly: springs back");
  dom["sheet-body"].scrollTop = 40; // scrolled content: a drag down scrolls it back first
  onPanel("pointerdown", 100, 0); onPanel("pointermove", 130, 500); onPanel("pointerup", 130, 1000);
  assert.equal(dom["sheet-body"].scrollTop, 10);
  assert.equal(dom.sheet.hidden, false);
  dom["sheet-body"].scrollTop = 0;
  onPanel("pointerdown", 100, 0); onPanel("pointermove", 250, 500); onPanel("pointerup", 250, 1000);
  assert.equal(dom.sheet.hidden, true, "150px: closed");
  // a chip's × removes one filter; Clear all removes every filter
  const chipsBefore = dom["box-active"].children.length;
  dom["box-active"].children[0].listeners.click[0]();
  assert.equal(dom["box-active"].children.length, chipsBefore - 1);
  dom["box-clear"].listeners.click[0]();
  assert.equal(dom["box-active-line"].hidden, true);
  assert.equal(rowsNow(), 1);
  // the Sort sheet: the orders (one choice) and the reverse switch, applied at once
  dom["box-sort"].listeners.click[0]();
  const sortSec = dom["sheet-body"].children[0];
  assert.equal(sortSec.children[0].textContent, "Order by");
  const orders = sortSec.children[1].children;
  assert.deepEqual(orders.map((b) => b.textContent), ["PC order", "Grade", "IV total", "Pokédex", "Level"]);
  dom["sheet-body"].children[0].children[1].children[1].listeners.click[0](); // Grade
  assert.equal(dom["box-sort"].textContent, "↓ Grade");
  dom["sheet-body"].children[0].children[2].listeners.click[0](); // Reverse order
  assert.equal(dom["box-sort"].textContent, "↑ Grade");
  assert.equal(dom["sheet-body"].children[0].children[2].className, "opt switch on");
  dom["sheet-body"].children[0].children[2].listeners.click[0]();
  dom["sheet-body"].children[0].children[1].children[0].listeners.click[0](); // back to PC order
  dom.sheet.listeners.click[0]({ target: dom.sheet });
  // open the card: the overlay shows it (no Pending, computed stats); × closes it
  dom.box.children[0].listeners.click[0]();
  assert.equal(dom.overlay.hidden, false);
  assert.equal(dom["overlay-track"].children.length, 1, "one Pokemon: no previous/next");
  assert.ok(dom["overlay-track"].textContent.includes("PIDGEY") && !dom["overlay-track"].textContent.includes("Pending"));
  const pcAnalysis = dom["overlay-track"].children[0].findAll((e) => (e.className ?? "").startsWith("analysis"))[0];
  assert.equal(pcAnalysis.className, "analysis open", "PC cards: Analysis open by default (own group)");
  assert.equal(pcAnalysis.attrs["data-group"], "pc");
  // a swipe down (pointer events): a short one springs back, a long one closes
  const ov = dom.overlay;
  const at = (type, y, ms, x = 100) => ov.listeners[type][0]({ type, pointerId: 1, button: 0, clientX: x, clientY: y, timeStamp: ms });
  ov.clientHeight = 600;
  at("pointerdown", 100, 0); at("pointermove", 150, 500); at("pointerup", 150, 1000);
  assert.equal(ov.hidden, false, "50px, slowly: springs back");
  assert.equal(dom["overlay-track"].style.transform, "", "only the card moved, and it is back");
  at("pointerdown", 100, 0); at("pointermove", 160, 40); at("pointerup", 160, 50);
  assert.equal(ov.hidden, true, "60px in 50ms: a flick closes it");
  dom.box.children[0].listeners.click[0]();
  at("pointerdown", 100, 0); at("pointermove", 400, 500, 110); at("pointerup", 400, 1000);
  assert.equal(ov.hidden, true, "300px down, slowly: past a quarter, closed");
  dom.box.children[0].listeners.click[0]();
  at("pointerdown", 100, 0); at("pointermove", 110, 100, 300); at("pointerup", 110, 200);
  assert.equal(ov.hidden, false, "a horizontal swipe is the carousel's");
  click("main");
  assert.equal(ov.hidden, true, "another screen: the card closes");
  click("box");
  assert.equal(rowsNow(), 1, "the list as it was");
  dom["box-search"].value = "";
  dom["box-search"].listeners.input[0]();
});

test("party carousel: the scrolling track is kept across snapshots (scroll position survives)", () => {
  assert.deepEqual(dom.party.children.map((c) => c.className), ["carousel", "drawer"], "no 'Party' title; the drawer");
  const track = dom.party.children[0];
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 77 }) });
  assert.equal(dom.party.children[0], track, "same element");
  assert.equal(dom.party.children.length, 2, "one drawer, kept");
  assert.ok(track.children.length >= 1 && track.children[0].className.startsWith("card"));
});

test("Settings: the drawer's side applies and is saved at once", async () => {
  dom["drawer-side"].value = "right";
  dom["drawer-side"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(JSON.parse(store["livelevels.settings"]).drawerSide, "right");
  dom["drawer-side"].value = "left";
  dom["drawer-side"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(JSON.parse(store["livelevels.settings"]).drawerSide, "left");
});

test("Settings: animations best (default) / normal apply and are saved at once", async () => {
  assert.equal(dom.animations.value, "best", "default: best");
  dom.animations.value = "normal";
  dom.animations.listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(JSON.parse(store["livelevels.settings"]).animations, "normal");
  dom.animations.value = "best";
  dom.animations.listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(JSON.parse(store["livelevels.settings"]).animations, "best");
});

test("Settings: the moves' category follows the game's generation; a choice is saved for that generation only", async () => {
  assert.equal(dom["category-row"].hidden, false);
  assert.equal(dom["category-gen"].textContent, "(Gen 3)");
  assert.equal(dom.category.checked, false, "Gen 3: off");
  for (const on of [true, false]) {
    dom.category.checked = on;
    dom.category.listeners.change[0]();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(JSON.parse(store["livelevels.settings"]).moveCategory, { 3: on });
    assert.equal(dom.category.checked, on);
  }
});

test("Settings: base stats and the default chart in battle apply and are saved at once", async () => {
  const cards = () => dom.party.children[0].children;
  const hasBase = () => cards()[0].findAll((e) => e.tag === "tr").some((r) => r.children[0].textContent === "Base");
  assert.equal(dom["base-stats"].checked, false, "default: off");
  assert.equal(hasBase(), false);
  dom["base-stats"].checked = true;
  dom["base-stats"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(hasBase(), true, "the cards get the Base row");
  assert.equal(JSON.parse(store["livelevels.settings"]).baseStats, true);
  dom["base-stats"].checked = false;
  dom["base-stats"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(hasBase(), false);
  // the Battle screen's chart (tests/battlenav.test.js): the Party screen's cards keep the IV radar
  assert.equal(dom["battle-chart"].value, "0", "default: the IVs");
  assert.deepEqual(dom["battle-chart"].children.map((o) => o.textContent), ["IVs", "EVs", "Damage Taken + EVs", "Damage Taken + IVs"], "the phone's layout");
  dom["battle-chart"].value = "2";
  dom["battle-chart"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(JSON.parse(store["livelevels.settings"]).battleChart, 2);
  assert.ok(!/evs-shown|mu-shown/.test(cards()[0].className), "not on the Party screen");
  dom["battle-chart"].value = "0";
  dom["battle-chart"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
});

test("party drawer: the tab opens a bar of the party's icons with their level, under your name; a tap scrolls the cards there and closes it", () => {
  const drawer = dom.party.children[1], track = dom.party.children[0];
  const [slideEl] = drawer.children, [closeTab, bar, tab] = slideEl.children;
  const [title, panel] = bar.children; // (panel: the list of Pokemon)
  assert.equal(drawer.className, "drawer", "closed");
  assert.equal(title.textContent, `Trainer: ${snap.save.playerName}`);
  assert.equal(panel.children[0].children[1].textContent, `Lv.${snap.party[0].level}`, "the level under the icon");
  assert.equal(panel.children[0].children.length, 2, "yours: no EV yield");
  assert.equal(panel.children.length, snap.party.length, "one icon per party Pokemon, in order");
  assert.equal(panel.children[0].className, "drawer-mon current", "the card shown has the border");
  tab.listeners.click[0]();
  assert.equal(drawer.className, "drawer open");
  assert.equal(tab.attrs["aria-expanded"], "true");
  panel.children[1].listeners.click[0]();
  assert.equal(track.scrollLeft, 100, "the cards scroll to the second Pokemon");
  assert.equal(panel.children[1].className, "drawer-mon current", "the border moves at once");
  assert.equal(panel.children[0].className, "drawer-mon");
  track.listeners.scroll[0](); // still on its way (the fake viewport jumped already: done)
  assert.equal(panel.children[1].className, "drawer-mon current");
  assert.equal(drawer.className, "drawer", "a pick closes it");
  tab.listeners.click[0]();
  // a tap elsewhere closes it (the page's pointerdown listener)
  drawer.contains = (x) => x === panel; // the fake DOM has no contains()
  pageListeners.pointerdown[0]({ target: panel });
  assert.equal(drawer.className, "drawer open", "a tap inside: still open");
  pageListeners.pointerdown[0]({ target: dom.party });
  assert.equal(drawer.className, "drawer", "a tap outside: closed");
  tab.listeners.click[0]();
  closeTab.listeners.click[0]();
  assert.equal(drawer.className, "drawer", "the tab at the bar's other end closes it");
  assert.deepEqual([tab.attrs["aria-expanded"], closeTab.attrs["aria-expanded"]], ["false", "false"]);
  track.scrollLeft = 0;
});

test("nav: switches screens; a new snapshot doesn't move away", () => {
  click("box");
  assert.deepEqual([dom["screen-box"].hidden, dom["screen-party"].hidden, dom["screen-settings"].hidden], [false, true, true]);
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 99 }) });
  assert.equal(dom["screen-box"].hidden, false, "still on Box");
  fromMenu("settings");
  assert.deepEqual([dom["screen-box"].hidden, dom["screen-party"].hidden, dom["screen-settings"].hidden], [true, true, false]);
  assert.deepEqual([...dom.nav.children].map((b) => b.attrs["aria-current"]), ["false", "false", "false"], "in the menu, not in the nav bar");
  assert.ok(dom["more-btn"].classList.contains("on"));
  click("main");
  assert.equal(dom["screen-party"].hidden, false);
});

test("no 'last battle' box: the opponent's row shows only during a battle", () => {
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 100, battle: null,
    opponent: { lastBattle: true, party: [snap.party[1]] } }) });
  assert.equal(dom.rows.hidden, true);
});

test("an empty party: a message in place of the Party screen, not on the PC", () => {
  const nav = (name) => dom.nav.children.find((b) => b.dataset.screen === name).listeners.click[0]();
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 101, battle: null, party: [] }) });
  assert.equal(dom.status.hidden, false);
  assert.equal(dom["status-title"].textContent, "No Pokémon yet");
  assert.equal(dom["status-text"].textContent, "Your party is empty.");
  nav("box");
  assert.equal(dom.status.hidden, true);
  nav("main");
  assert.equal(dom.status.hidden, false);
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 102, battle: null }) });
  assert.equal(dom.status.hidden, true);
});

test("Settings: each language by its own name", () => {
  assert.deepEqual(dom.lang.children.map((o) => [o.attrs?.value ?? o.value, o.textContent]), [["en", "English"], ["it", "Italiano"]]);
});

test("PC and Day Care: two pages of the PC button, by a sideways swipe", () => {
  const swipe = (id, dx, dy = 0) => {
    dom[id].listeners.pointerdown[0]({ clientX: 200, clientY: 300, timeStamp: 0, target: {} });
    dom[id].listeners.pointerup[0]({ clientX: 200 + dx, clientY: 300 + dy, timeStamp: 300, target: {} });
  };
  click("box");
  // a sideways touch: its moves are ours (no browser fling eating the next tap); a vertical one is not
  const touch = (dx, dy) => {
    let prevented = 0;
    dom["screen-box"].listeners.touchstart[0]({ touches: [{ clientX: 200, clientY: 300 }] });
    for (const k of [1, 2]) dom["screen-box"].listeners.touchmove[0]({ cancelable: true, touches: [{ clientX: 200 + dx * k, clientY: 300 + dy * k }],
      preventDefault: () => { prevented++; } });
    return prevented;
  };
  assert.equal(touch(-20, 2), 2, "sideways: prevented");
  assert.equal(touch(2, 20), 0, "vertical: the list scrolls");
  swipe("screen-box", -120);
  assert.equal(dom["screen-daycare"].hidden, false, "swipe left: the Day Care");
  assert.ok(dom["screen-daycare"].classList.contains("page-from-right"), "a swipe: it slides in");
  assert.equal(dom["view-title"].textContent, "Day Care");
  assert.equal(dom.nav.children[0].attrs["aria-current"], "page", "still the PC button's section");
  swipe("screen-daycare", -120);
  assert.equal(dom["screen-daycare"].hidden, false, "nothing further right");
  swipe("screen-daycare", 30, 200);
  assert.equal(dom["screen-daycare"].hidden, false, "a vertical drag: no change");
  swipe("screen-daycare", 120);
  assert.equal(dom["screen-box"].hidden, false, "swipe right: back to the PC");
  const dot = (page) => dom["page-dots"].children.find((b) => b.dataset.page === page);
  assert.equal(dom["page-dots"].hidden, false);
  assert.equal(dot("box").attrs["aria-current"], "true", "the PC's dot lit");
  dot("daycare").listeners.click[0]();
  assert.equal(dom["screen-daycare"].hidden, false, "a tap on a dot goes there");
  assert.equal(dot("daycare").attrs["aria-current"], "true");
  click("main");
  assert.equal(dom["page-dots"].hidden, true, "the dots only on the PC section");
  click("box");
  assert.equal(dom["screen-daycare"].hidden, false, "the PC button: back to the page shown last");
  assert.ok(!dom["screen-daycare"].classList.contains("page-from-right"), "no slide-in when coming from another screen");
  dot("box").listeners.click[0]();
  fromMenu("settings");
  click("box");
  assert.equal(dom["screen-box"].hidden, false, "…the PC when that was the last");
  click("main");
});

test("Day Care: a list per Day Care with Pokemon, steps short in the row; the card: exact steps and the fee, live", async () => {
  const left = snap.party[0];
  const dcMon = (steps) => ({ ...left, stats: undefined, hp: undefined, status: undefined, slot: 1, steps, levelLeft: left.level - 2 });
  const send = (daycare, seq) => source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq, battle: null, daycare }) });
  const text = (e) => [e.textContent ?? "", ...(e.children ?? []).map(text)].join("");
  send([{ place: "route5", mons: [dcMon(1234)] }], 201);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(dom.daycare.hidden, false);
  assert.equal(dom["daycare-empty"].hidden, true);
  const place = dom.daycare.children[0];
  assert.equal(place.children[0].textContent, "Route 5", "only the Day Care holding Pokemon, under its place");
  const row = place.children.find((c) => c.className === "box-row");
  assert.equal(row.children.at(-1).textContent, "1.2K", "the steps, short");
  click("box");
  dom["page-dots"].children.find((b) => b.dataset.page === "daycare").listeners.click[0]();
  row.listeners.click[0]();
  assert.equal(dom.overlay.hidden, false, "a tap opens the card");
  const card = () => text(dom["overlay-track"].children[0]);
  assert.ok(card().includes("Steps: 1,234") && card().includes("Cost: 300₽"), "exact steps; 100 + 100 per level gained");
  const bars = (e) => [...(e.className?.includes?.("gbar") ? [e] : []), ...(e.children ?? []).flatMap(bars)];
  const expBar = bars(dom["overlay-track"].children[0]).find((b) => b.className.includes("exp"));
  assert.equal(expBar?.attrs["data-key"], "d" + left.pid, "its EXP bar is animated (keyed) like the party's");
  send([{ place: "route5", mons: [dcMon(1300)] }], 202);
  assert.ok(card().includes("Steps: 1,300"), "the open card follows the steps");
  dom.overlay.hidden = true;
  send([], 203);
  assert.equal(dom.daycare.hidden, true);
  assert.equal(dom["daycare-empty"].hidden, false, "nobody: the message");
  click("main");
});

test("an egg waiting at Four Island: a row after its parents; a dot on the PC button until the Day Care page shows", async () => {
  const left = snap.party[0];
  const parent = (pid) => ({ ...left, pid, stats: undefined, hp: undefined, status: undefined, slot: 1, steps: 300, levelLeft: left.level });
  const send = (eggPid, seq) => source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq, battle: null,
    daycare: [{ place: "fourIsland", eggReady: eggPid != null, eggPid, mons: [parent(0x100), parent(0x1FF)] }] }) });
  const pcButton = () => dom.nav.children.find((b) => b.dataset.screen === "box");
  const settle = () => new Promise((r) => setTimeout(r, 5));
  click("box"); // (the PC button goes back to the page shown last: make it the PC)
  dom["page-dots"].children.find((b) => b.dataset.page === "box").listeners.click[0]();
  click("main");
  send(0x2345, 401);
  await settle();
  const rows = dom.daycare.children[0].children.filter((c) => c.className === "box-row");
  assert.equal(rows.length, 3, "the two parents and the egg");
  assert.equal(rows[2].children.at(-1).textContent, "", "the egg: no steps");
  assert.ok(pcButton().classList.contains("notify"), "the dot");
  assert.match(pcButton().attrs["aria-label"], /egg/i);
  click("box");
  assert.ok(pcButton().classList.contains("notify"), "the PC page: still there");
  dom["page-dots"].children.find((b) => b.dataset.page === "daycare").listeners.click[0]();
  await settle();
  assert.ok(!pcButton().classList.contains("notify"), "the Day Care page: gone");
  click("main");
  send(0x2345, 402);
  await settle();
  assert.ok(!pcButton().classList.contains("notify"), "the same egg: not again");
  send(0x6789, 403);
  await settle();
  assert.ok(pcButton().classList.contains("notify"), "a new egg: the dot again");
  send(null, 404);
  await settle();
  assert.ok(!pcButton().classList.contains("notify"), "collected: none");
});

test("PC/Day Care card: a slot per Pokemon, cards only around the one shown; a swipe draws the new far one alone", async () => {
  const left = snap.party[0];
  const mons = [0, 1, 2, 3, 4, 5, 6].map((k) => ({ ...left, pid: left.pid + k, stats: undefined, hp: undefined, status: undefined, slot: 1, steps: k, levelLeft: left.level }));
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, seq: 301, battle: null, daycare: [{ place: "route5", mons }] }) });
  await new Promise((r) => setTimeout(r, 0));
  click("box");
  dom["page-dots"].children.find((b) => b.dataset.page === "daycare").listeners.click[0]();
  dom.daycare.children[0].children.filter((c) => c.className === "box-row")[0].listeners.click[0]();
  const track = dom["overlay-track"];
  const kinds = () => track.children.map((c) => (c.className.includes("slot-ph") ? "-" : "card")).join(" ");
  assert.equal(kinds(), "card card card - - - -", "the first one and the next two");
  const second = track.children[1];
  const settle = (k) => { track.scrollLeft = 100 * k; track.listeners.scroll[0](); };
  settle(0.4);
  assert.equal(kinds(), "card card card - - - -", "less than half a card: nothing yet");
  settle(0.6);
  assert.equal(kinds(), "card card card card - - -", "past half: at once, even mid-swipe");
  assert.equal(track.children[1], second, "the card already drawn is kept");
  assert.equal(track.scrollLeft, 60, "nothing scrolls");
  settle(4); // (a fling past two)
  assert.equal(kinds(), "- - card card card card card");
  closeOverlayNow();
  click("main");
});
const closeOverlayNow = () => { dom.overlay.hidden = true; dom["overlay-track"].replaceChildren(); };

test("backend gone: retrying state", () => {
  source.readyState = 0;
  source.onerror();
  assert.equal(dom.conn.textContent, "unreachable");
  assert.equal(dom.party.hidden, false, "the last data stays on screen");
});

test("unsupported game and incompatible contract", async () => {
  // a game is viewed: it stays on screen (kept data, "Offline"), no notice
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, status: { state: "unsupported", message: "unsupported game AGB-BPEE" } }) });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(dom.status.hidden, true);
  assert.equal(dom.party.hidden, false, "the viewed game stays");
  assert.equal(dom.conn.textContent, "offline");
  source.handlers.snapshot({ data: JSON.stringify({ ...snap, v: 1 }) });
  assert.equal(dom.conn.textContent, "incompatible");
  assert.ok(dom.conn.title.startsWith("Incompatible backend (contract v1"), "the details in the title");
});

test("browser / desktop: the PC address shows the page's own host; another one is used, the default goes back to it", async () => {
  assert.equal(dom.host.value, "", "the default: this computer (the placeholder says it)");
  assert.equal(dom.host.placeholder, "This computer");
  assert.equal(dom["settings-scan"].hidden, true, "no QR scanner outside the app");
  const apply = async () => { dom["settings-form"].listeners.submit[0]({ preventDefault() {} }); await settle(); };
  dom.host.value = "192.168.1.20";
  await apply();
  assert.equal(source.url, "http://192.168.1.20:8642/events");
  assert.equal(JSON.parse(store["livelevels.settings"]).host, "192.168.1.20");
  source.onerror(); // (that attempt over: Apply works again)
  dom.host.value = "127.0.0.1"; // the default again: kept as "" (follows the page)
  await apply();
  assert.equal(source.url, "http://127.0.0.1:8642/events");
  assert.equal(JSON.parse(store["livelevels.settings"]).host, "");
});

