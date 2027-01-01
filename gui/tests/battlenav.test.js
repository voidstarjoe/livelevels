// Battle navigation (main.js): the Battle screen and the Party screen's rows,
// with the fake DOM's fixed 100x100 scrolling viewport (the opponent's row on
// top, yours below, as in the game): rows.scrollTop 0 = the opponent's row,
// 100 = yours; in a row, slide i is at scrollLeft i * 100.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
// the page's own listeners (document.addEventListener), e.g. the drawers' outside tap
const pageListeners = {};
document.addEventListener = (ev, fn) => { (pageListeners[ev] ??= []).push(fn); };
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
// the middle button holds both icons (index.html)
const icon = (cls) => Object.assign(new FakeElement("svg"), { className: cls });
dom.nav.children[1].append(icon("ico-party"), icon("ico-battle"));
dom.overlay.hidden = dom.sheet.hidden = dom.scanner.hidden = dom.connect.hidden = true; // hidden in index.html
const navBtn = (name) => dom.nav.children.find((b) => b.dataset.screen === name);
const click = (name) => navBtn(name).listeners.click[0]();

globalThis.fetch = fakeFetch();
globalThis.localStorage = { getItem: () => null, setItem() {} };
let source;
globalThis.EventSource = class {
  static CLOSED = 2;
  constructor() { this.handlers = {}; source = this; }
  addEventListener(ev, fn) { this.handlers[ev] = fn; }
  close() {}
};
await import("../resources/js/main.js");
await new Promise((r) => setTimeout(r, 10));

const ex = rawSnap;
// a party of 4 (slots 1-4) and a trainer with 3 Pokemon (slots 1-3)
const mon = (slot) => ({ ...ex.party[slot % 2], slot, pid: ex.party[slot % 2].pid + slot * 25 }); // (each its own pid, same nature)
const party = [1, 2, 3, 4].map(mon);
const foes = [1, 2, 3].map(mon);
let seq = 1;
const field = (side, slot) => ({ side, position: side === "player" ? 0 : 1, slot, hp: { current: 10, max: 20 },
  stats: { atk: 10, def: 10, spe: 10, spa: 10, spd: 10 }, stages: { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 },
  status: null, sleepTurns: 0 });
function send({ battle = null } = {}) {
  source.handlers.snapshot({ data: JSON.stringify({ ...ex, seq: seq++, party,
    opponent: { lastBattle: !battle, party: foes }, battle }) });
}
const battle = (own, foe) => ({ kind: "trainer", trainer: { id: 414, classId: 84, className: "LEADER", name: "BROCK" }, double: false, pending: !own,
  active: own ? [field("player", own), field("opponent", foe)] : [] });
const rows = () => dom.rows;
// [your row's track, the opponent's] (on screen the opponent's row is above yours)
const tracks = () => ["own", "foe"].map((k) => rows().children.find((r) => r.className === "row " + k).children[0]);
const OWN = 100, FOE = 0; // rows.scrollTop of each row
const partyTrack = () => dom.party.children[0];

const shown = () => ["box", "party", "battle", "settings"].find((n) => !dom["screen-" + n].hidden);
const halves = () => dom.battle.children.filter((c) => c.className.startsWith("bhalf"));
const main = () => navBtn("main");
// the icon the middle button shows
const mainIcon = () => main().children.find((c) => c.attrs.hidden === undefined).className;
// a half's track: its side's whole party; the cards of the ones on the field are marked
const btrack = (half) => halves()[half].children[0];
const tile = (half, i) => btrack(half).children[i];
const fieldTile = (half) => btrack(half).children.find((c) => c.attrs["data-field"] != null);

source.onopen();

test("out of battle the middle button is the plain ball: Party", async () => {
  send();
  await new Promise((r) => setTimeout(r, 10)); // the ROM's catalog arrives
  assert.deepEqual([mainIcon(), main().className], ["ico-party", ""]);
  click("box");
  click("main");
  assert.equal(shown(), "party");
});

test("battle start on the Party screen: switches to Battle; your row keeps the card you were on", () => {
  partyTrack().scrollLeft = 200; // looking at your 3rd Pokemon
  send({ battle: battle(null) }); // battle flag set, field not known yet
  assert.equal(shown(), "battle");
  assert.equal(main().className, "lit");
  assert.equal(mainIcon(), "ico-party", "on Battle: the (lit) ball, to go to Party");
  assert.equal(btrack(0).children[0].children[0].className, "spinner", "waiting for the field: the spinner");
  assert.equal(tracks()[0].scrollLeft, 200, "your row starts on the same card");
  assert.equal(rows().scrollTop, OWN, "your row first (it is below the opponent's)");
  send({ battle: battle(1, 2) });
  assert.equal(shown(), "battle");
  assert.deepEqual(halves().map((h) => h.className), ["bhalf foe", "bhalf own"], "as in the game: the opponent above");
  assert.deepEqual([0, 1].map((h) => btrack(h).children.length), [foes.length, party.length], "a card per Pokemon of the side");
  assert.deepEqual([0, 1].map((h) => btrack(h).children.filter((c) => c.attrs["data-field"] != null).length), [1, 1], "one on the field each");
  assert.deepEqual([btrack(0).scrollLeft, btrack(1).scrollLeft], [100, 0], "each half starts on its Pokemon on the field (the opponent's slot 2, your slot 1)");
  assert.deepEqual(halves().map((h) => h.children.at(-1).className), ["drawer", "drawer"], "and each half its side's bar");
  assert.equal(dom.battle.children[1].className, "bdivider", "a divider between yours and the opponent's");
  assert.equal(rows().scrollTop, OWN, "the Party rows don't jump by themselves");
});

test("a tile opens the full card on the Party screen", () => {
  fieldTile(0).listeners.click[0](); // the opponent's (top half)
  assert.equal(shown(), "party");
  assert.equal(rows().scrollTop, FOE, "the opponent's row");
  assert.equal(tracks()[1].scrollLeft, 100, "on its slot 2 (slide 2)");
  assert.equal(mainIcon(), "ico-battle", "on Party: the swords, to go back to Battle");
  click("main");
  assert.equal(shown(), "battle");
  fieldTile(1).listeners.click[0](); // yours (bottom half)
  assert.deepEqual([shown(), rows().scrollTop, tracks()[0].scrollLeft], ["party", OWN, 0], "your slot 1");
  click("box");
  assert.equal(mainIcon(), "ico-battle", "from Box in a battle: to Battle");
  click("main");
  assert.equal(shown(), "battle");
});

test("Battle screen halves swipe through the party: the field marked by a dot; the bench with its stats and its moves' × against the field; where a half stays", () => {
  const has = (e, cls) => e.findAll((x) => (x.className ?? x.attrs?.class ?? "").split(" ").includes(cls)).length > 0;
  assert.ok(has(fieldTile(1), "field-dot") && !has(tile(1, 2), "field-dot"), "the dot: only on the field");
  assert.ok(has(tile(1, 2), "stages"), "a Pokemon on the bench: its stage chart (all at 0) and stats too");
  btrack(1).scrollLeft = 200; // you look at your slot 3, on the bench
  send({ battle: battle(1, 2) });
  assert.equal(btrack(1).scrollLeft, 200, "a new snapshot: it stays there");
  send({ battle: battle(2, 2) }); // you switch slot 1 for slot 2
  assert.equal(btrack(1).scrollLeft, 200, "a switch while you look at the bench: it stays there");
  btrack(1).scrollLeft = 100; // now on slot 2, on the field
  send({ battle: battle(4, 2) });
  assert.equal(btrack(1).scrollLeft, 300, "the one you looked at left the field: on the one coming in");
  send({ battle: battle(1, 2) });
  btrack(1).scrollLeft = 0;
});

test("Battle screen: a card's back stays on a swipe, one state per side; the VS turns red off the field and brings both halves back", async () => {
  const afterTurn = () => new Promise((r) => setTimeout(r, 550)); // (a redraw during the turn draws the side it turns from)
  const flipBtn = (c) => c.findAll((x) => (x.className ?? "").includes("flip-btn"))[0];
  const turned = (h) => btrack(h).children.map((c) => c.className.includes("flipped"));
  flipBtn(tile(1, 0)).listeners.click[0]({ target: { closest: () => true } });
  await afterTurn();
  send({ battle: battle(1, 2) });
  assert.deepEqual(turned(1), party.map(() => true), "your side: every card shows its back (a swipe keeps it)");
  assert.deepEqual(turned(0), foes.map(() => false), "the opponent's: its own state");
  flipBtn(tile(1, 0)).listeners.click[0]({ target: { closest: () => true } });
  await afterTurn();
  send({ battle: battle(1, 2) });
  assert.deepEqual(turned(1), party.map(() => false));
  const vs = dom.battle.children[1];
  assert.ok(!vs.className.includes("off"), "both halves on the field: a plain VS");
  btrack(1).scrollLeft = 200;
  btrack(1).listeners.scroll[0]();
  assert.ok(vs.className.includes("off"), "your half off its Pokemon on the field: red");
  btrack(0).scrollLeft = 0;
  btrack(0).listeners.scroll[0]();
  vs.listeners.click[0]();
  assert.deepEqual([btrack(0).scrollLeft, btrack(1).scrollLeft], [100, 0], "a tap: both back on the field");
  btrack(1).listeners.scroll[0]();
  assert.ok(!vs.className.includes("off"));
});

test("Settings: the default battle charts set where the Battle screen cards start (yours, a wild one)", async () => {
  const classes = (c) => c.className.split(" ").filter((x) => ["evs-shown", "mu-shown", "strip-ivs"].includes(x));
  dom["battle-chart"].value = "3";
  dom["battle-chart"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  send({ battle: battle(1, 2) });
  assert.deepEqual(classes(fieldTile(1)), ["mu-shown", "strip-ivs"], "damage taken + the IVs");
  assert.deepEqual(classes(fieldTile(0)), [], "the opponent's: the IV radar");
  dom["battle-chart"].value = "0";
  dom["battle-chart"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  send({ battle: battle(1, 2) });
  assert.deepEqual(classes(fieldTile(1)), []);
  // the wild one's: its own setting (IVs or damage taken); a trainer's has no chart to choose
  dom["wild-chart"].value = "2";
  dom["wild-chart"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  send({ battle: { ...battle(1, 2), kind: "wild" } });
  assert.deepEqual(classes(fieldTile(0)), ["mu-shown"], "the wild one: damage taken");
  assert.deepEqual(classes(fieldTile(1)), [], "yours keep theirs");
  dom["wild-chart"].value = "0";
  dom["wild-chart"].listeners.change[0]();
  await new Promise((r) => setTimeout(r, 0));
  send({ battle: battle(1, 2) });
});

test("Party screen in a battle: the bench's moves show their × against the other side's field too", () => {
  const card = tracks()[0].children[2]; // your slot 3, on the bench
  assert.ok(card.findAll((x) => x.tag === "th" && x.className === "num vs").length === 1, "the × column on its back (headed by the rival's icon)");
});

test("Party screen title in a battle: the row you look at (a trainer's: Opponent; a wild one: Wild Pokémon)", () => {
  const title = () => dom["view-title"].textContent;
  const scrollTo = (top) => { rows().scrollTop = top; rows().listeners.scroll[0](); };
  tile(1, 0).listeners.click[0](); // your row
  scrollTo(OWN);
  assert.equal(title(), "Your Party");
  scrollTo(FOE);
  assert.equal(title(), "Opponent");
  send({ battle: { ...battle(1, 2), kind: "wild" } });
  assert.equal(title(), "Wild Pokémon");
  scrollTo(OWN);
  assert.equal(title(), "Your Party");
  click("main");
  assert.equal(title(), "Battle");
  send({ battle: battle(1, 2) }); // (back to the trainer battle for the next tests)
});

test("Battle screen bars: the opposing trainer's name, the Pokemon with level and EV yield; a tap swipes the half to that one", () => {
  const bar = (half) => halves()[half].children.at(-1);
  const [, panel, tab] = bar(0).children[0].children, [title, list] = panel.children;
  assert.equal(title.textContent, "Trainer: LEADER BROCK");
  assert.equal(list.children.length, foes.length, "the opponent's whole party");
  assert.equal(list.children[0].children[1].textContent, `Lv.${foes[0].level}`);
  assert.ok(list.children[0].children[2], "its EV yield");
  assert.equal(list.children.filter((b) => b.className.includes("current")).length, 1, "the one shown is marked");
  tab.listeners.click[0]();
  assert.equal(bar(0).className, "drawer open");
  // both bars open together: a tap on the other's tab doesn't close this one; a tap outside closes both
  const ownTab = bar(1).children[0].children[2];
  for (const b of [bar(0), bar(1)]) b.contains = (x) => x === b || b.children[0].children.includes(x);
  pageListeners.pointerdown[0]({ target: ownTab });
  ownTab.listeners.click[0]();
  assert.deepEqual([bar(0).className, bar(1).className], ["drawer open", "drawer open"]);
  pageListeners.pointerdown[0]({ target: ownTab }); // the tab again: only its own bar closes
  ownTab.listeners.click[0]();
  assert.deepEqual([bar(0).className, bar(1).className], ["drawer open", "drawer"]);
  ownTab.listeners.click[0]();
  pageListeners.pointerdown[0]({ target: dom.battle });
  assert.deepEqual([bar(0).className, bar(1).className], ["drawer", "drawer"], "a tap outside: both closed");
  // ... and only that: its click is swallowed (the card under it doesn't open); the next one isn't
  const clickEvent = () => ({ stopped: false, stopPropagation() { this.stopped = true; }, preventDefault() {} });
  const first = clickEvent(), second = clickEvent();
  pageListeners.click[0](first);
  pageListeners.click[0](second);
  assert.deepEqual([first.stopped, second.stopped], [true, false]);
  pageListeners.pointerdown[0]({ target: dom.battle }); // nothing open: a tap is a tap
  const third = clickEvent();
  pageListeners.click[0](third);
  assert.equal(third.stopped, false);
  tab.listeners.click[0]();
  list.children[2].listeners.click[0]();
  const foeTrack = halves()[0].children[0];
  assert.equal(shown(), "battle", "still the Battle screen");
  assert.equal(bar(0).className, "drawer", "the pick closes the bar");
  const marked = () => list.children.map((b) => b.className.includes("current"));
  halves()[0].children[0].listeners.scroll[0]();
  assert.deepEqual(marked(), foes.map((_, i) => i === 2), "the bar marks the one the half shows");
  assert.equal(foeTrack.scrollLeft, 2 * foeTrack.clientWidth, "the opponent's half, on its 3rd Pokemon");
  foeTrack.children[2].listeners.click[0]();
  assert.equal(shown(), "party", "its card opens the Party screen");
  assert.deepEqual([rows().scrollTop, tracks()[1].scrollLeft], [FOE, 200], "the opponent's row, its 3rd Pokemon");
  const foeRowTitle = rows().children.find((r) => r.className === "row foe").children[1].children[0].children[1].children[0];
  assert.equal(foeRowTitle.textContent, "Trainer: LEADER BROCK", "the Party screen's bar keeps its own title");
  click("main");
  assert.equal(bar(0).className, "drawer", "closed again");
});

test("the opponent switches: the Party rows don't follow", () => {
  rows().scrollTop = FOE;
  tracks()[1].scrollLeft = 100;
  send({ battle: battle(1, 3) });
  assert.equal(tracks()[1].scrollLeft, 100);
});

test("the battle ends on the Battle screen: back to Party, on your Pokemon that was on the field", () => {
  partyTrack().scrollLeft = 300;
  send();
  assert.equal(shown(), "party");
  assert.equal(rows().hidden, true);
  assert.deepEqual([main().className, mainIcon()], ["", "ico-party"]);
  assert.equal(partyTrack().scrollLeft, 0, "slot 1 was on the field");
  assert.equal(halves().length, 0, "Battle screen emptied");
});

test("the battle ends on the Party screen, your row: the party shows the card you were on", () => {
  send({ battle: battle(2, 1) });
  click("main"); // from Battle to Party
  rows().scrollTop = OWN;
  tracks()[0].scrollLeft = 300;
  send();
  assert.equal(shown(), "party");
  assert.equal(partyTrack().scrollLeft, 300);
});

test("a battle starting and ending while on Box: no screen change, only the button lights up", () => {
  click("box");
  send({ battle: battle(2, 1) });
  assert.equal(shown(), "box");
  assert.equal(main().className, "lit");
  send();
  assert.equal(shown(), "box");
  assert.equal(main().className, "");
});

test("nobody of yours on the field (the Safari Zone): your name in your half, SAFARI ZONE between; then the card you were on", () => {
  send();
  click("main");
  if (shown() !== "party") click("main");
  partyTrack().scrollLeft = 200; // looking at your 3rd Pokemon
  const safari = { balls: 29, catch: 9, catchBase: 9, flee: 5, angry: 0, eating: 0 };
  const wild = { kind: "wild", trainer: null, double: false, pending: false, active: [field("opponent", 1)] };
  const has = (e, cls) => e.findAll((x) => (x.className ?? "").split?.(" ").includes(cls)).length > 0;
  send({ battle: { ...wild, pending: true, active: [] } });
  assert.ok(has(btrack(1), "spinner"), "starting: the spinner, as ever");
  send({ battle: { ...wild, safari } });
  assert.equal(shown(), "battle");
  assert.ok(!has(dom.battle, "spinner"), "nothing to wait for");
  assert.ok(fieldTile(0), "the wild one on the field");
  assert.equal(btrack(1).children[0].className, "nobody");
  assert.equal(btrack(1).textContent, ex.save.playerName);
  assert.deepEqual(halves().map((h) => h.children.length), [2, 1], "no party bar in the empty half");
  assert.equal(dom.battle.children[1].textContent, "SAFARI ZONE");
  assert.deepEqual(tracks().map((t) => has(t, "safari")), [false, true], "the odds on the wild one's card only");
  assert.ok(has(fieldTile(0), "safari") && !has(fieldTile(0), "stage-row"), "and on its Battle card, in place of the stages");
  send({ battle: wild }); // (the old man's lesson)
  assert.equal(dom.battle.children[1].textContent, "VS");
  assert.ok(has(btrack(1), "nobody") && !has(tracks()[1], "safari"));
  send();
  assert.equal(shown(), "party");
  assert.equal(partyTrack().scrollLeft, 200, "the card you were on before the battle");
});
