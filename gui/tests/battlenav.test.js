// Battle navigation on the Party screen (main.js), with the fake DOM's fixed
// 100x100 scrolling viewport: rows.scrollTop 0 = your row, 100 = the
// opponent's; in a row, slide i is at scrollLeft i * 100.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeDom, FakeElement } from "./fakedom.js";

const IDS = ["conn", "info", "game", "settings-form", "port", "lang", "status", "hint", "party", "rows",
  "box", "nav", "screen-box", "screen-party", "screen-settings"];
const dom = installFakeDom(IDS);
for (const name of ["box", "party", "settings"]) {
  const b = new FakeElement("button");
  b.dataset.screen = name;
  dom.nav.append(b);
}
const navBtn = (name) => dom.nav.children.find((b) => b.dataset.screen === name);
const click = (name) => navBtn(name).listeners.click[0]();

globalThis.fetch = async (url) => {
  if (url.startsWith("http")) return { ok: false, status: 404 };
  const body = readFileSync(new URL("../resources" + url, import.meta.url), "utf8");
  return { json: async () => JSON.parse(body) };
};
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

const ex = JSON.parse(readFileSync(new URL("../../docs/examples/snapshot-v1.json", import.meta.url)));
// a party of 4 (slots 1-4) and a trainer with 3 Pokemon (slots 1-3)
const mon = (slot) => ({ ...ex.party[slot % 2], slot });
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
const battle = (own, foe) => ({ kind: "trainer", double: false, pending: !own,
  active: own ? [field("player", own), field("opponent", foe)] : [] });
const rows = () => dom.rows;
const tracks = () => rows().children.map((r) => r.children[0]);
const partyTrack = () => dom.party.children[0];

source.onopen();

test("battle start on the Party screen: your row keeps the card you were on, then the view jumps to the opponent on the field", () => {
  send();
  partyTrack().scrollLeft = 200; // looking at your 3rd Pokemon
  send({ battle: battle(null) }); // battle flag set, field not known yet
  assert.equal(rows().hidden, false);
  assert.equal(tracks()[0].scrollLeft, 200, "your row starts on the same card");
  assert.equal(rows().scrollTop, 0, "no jump while the field is unknown");
  send({ battle: battle(1, 2) });
  assert.equal(rows().scrollTop, 100, "jumped to the opponent's row");
  assert.equal(tracks()[1].scrollLeft, 100, "on its Pokemon on the field (slot 2 = slide 2)");
  assert.equal(navBtn("party").className, "lit", "the ball lights up");
});

test("the opponent switches: following the new one only if you were watching the one that left", () => {
  send({ battle: battle(1, 3) });
  assert.equal(tracks()[1].scrollLeft, 200, "followed slot 3");
  tracks()[1].scrollLeft = 0; // now looking at another one
  send({ battle: battle(1, 2) });
  assert.equal(tracks()[1].scrollLeft, 0, "not watching the one that left: stays");
});

test("the Party button in battle: to the nearest Pokemon on the field in the current row", () => {
  click("party");
  assert.equal(tracks()[1].scrollLeft, 100, "opponent's row: to its Pokemon on the field");
  click("party");
  assert.equal(tracks()[1].scrollLeft, 100, "already there: nothing");
  rows().scrollTop = 0;
  tracks()[0].scrollLeft = 300;
  click("party");
  assert.equal(tracks()[0].scrollLeft, 0, "your row: to your Pokemon on the field (slot 1)");
});

test("the battle ends on the opponent's row: the party shows your Pokemon that was on the field", () => {
  rows().scrollTop = 100;
  tracks()[0].scrollLeft = 300;
  send();
  assert.equal(rows().hidden, true);
  assert.equal(navBtn("party").className, "", "the ball goes back to normal");
  assert.equal(partyTrack().scrollLeft, 0, "slot 1 was on the field");
});

test("a battle starting while on Box: no screen change; the first visit to Party lands on the opponent", () => {
  click("box");
  send({ battle: battle(2, 1) });
  assert.equal(dom["screen-box"].hidden, false, "still on Box");
  rows().scrollTop = 0;
  click("party");
  assert.equal(rows().scrollTop, 100, "first visit: the opponent's row");
  assert.equal(tracks()[1].scrollLeft, 0, "its Pokemon on the field (slot 1)");
  rows().scrollTop = 0;
  click("box");
  click("party");
  assert.equal(rows().scrollTop, 0, "later visits: no jump");
  send(); // end
});
