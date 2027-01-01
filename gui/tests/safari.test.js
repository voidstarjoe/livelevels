// The Safari Zone: the odds of each throw (lib/safari.js), their panel in place of the stages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installFakeDom } from "./fakedom.js";
import { ballChance, fleeChance, safariOdds } from "../resources/js/lib/safari.js";
import { createI18n, LANGUAGES } from "../resources/js/lib/i18n.js";
installFakeDom([]);
const { safariPanel } = await import("../resources/js/view.js");

const pct = (o) => Object.values(o).map((x) => [x.catch, x.flee, x.all].map((v) => Math.round(v * 100)));
const RHYHORN = { balls: 29, catch: 9, catchBase: 9, flee: 5, angry: 0, eating: 0 }; // (its values in the game)

test("odds: a Rhyhorn calm, and after a rock", () => {
  assert.deepEqual(pct(safariOdds(RHYHORN)), [[23, 25, 55], [50, 50, 50], [11, 5, 35]]);
  assert.deepEqual(pct(safariOdds({ ...RHYHORN, catch: 18, angry: 6 })), [[50, 50, 67], [50, 50, 33], [23, 5, 36]]);
  assert.equal(safariOdds({ ...RHYHORN, balls: null }), null, "not read in this game");
  assert.equal(safariOdds(undefined), null);
});

test("odds: the same as playing the game's turns many times", () => {
  let seed = 7; // (the same numbers at every run)
  const random = () => { seed = (Math.imul(seed, 1103515245) + 24691) >>> 0; return (seed >>> 16) / 65536; };
  const play = (s, first) => {
    let { balls, catch: factor, angry, eating } = s;
    for (let act = first; ; act = "ball") {
      if (act === "ball" && balls === 0) return 0;
      const flees = random() < fleeChance(s.flee, angry, eating); // (chosen before the throw)
      if (act === "ball") { balls--; if (random() < ballChance(factor)) return 1; }
      if (act === "rock") { angry = Math.min(6, angry + 2 + Math.floor(random() * 5)); eating = 0; factor = Math.min(20, factor * 2); }
      if (act === "bait") { eating = Math.min(6, eating + 2 + Math.floor(random() * 5)); angry = 0; factor = factor >> 1 <= 2 ? 3 : factor >> 1; }
      if (flees) return 0;
      if (angry) { if (--angry === 0) factor = s.catchBase; } else if (eating) eating--;
    }
  };
  for (const s of [RHYHORN, { ...RHYHORN, catch: 18, angry: 3, balls: 4 }, { balls: 12, catch: 3, catchBase: 2, flee: 9, angry: 0, eating: 4 }]) {
    const odds = safariOdds(s), runs = 40000;
    for (const first of ["ball", "rock", "bait"]) {
      let caught = 0;
      for (let i = 0; i < runs; i++) caught += play(s, first);
      assert.ok(Math.abs(caught / runs - odds[first].all) < 0.012, `${JSON.stringify(s)} ${first}: ${caught / runs} ${odds[first].all}`);
    }
  }
});

const load = (l) => JSON.parse(readFileSync(new URL(`../resources/i18n/${l}.json`, import.meta.url)));
const dicts = Object.fromEntries(LANGUAGES.map((l) => [l, load(l)]));

test("panel: the three throws, the best one marked, the state, the headers explained; none where nothing is known", () => {
  const { t } = createI18n(dicts, "en"), said = [];
  const panel = (safari) => safariPanel({ snap: { battle: { safari } }, t, onAbout: (...a) => said.push(a) });
  const p = panel(RHYHORN), text = p.textContent;
  for (const x of ["Safari Zone", "29 Balls", "Ball23%25%55%", "Rock50%50%50%", "Bait11%5%35%", "Watching"]) assert.ok(text.includes(x), `${x}: ${text}`);
  assert.deepEqual(p.findAll((e) => e.className === "best").map((e) => e.textContent), ["Ball23%25%55%"]);
  for (const b of p.findAll((e) => e.className === "about")) b.listeners.click[0]({ stopPropagation() {} });
  assert.deepEqual(said.map(([title, lines]) => [title, lines.length]), [["Catch", 2], ["Flees", 2], ["Overall", 2], ["Watching", 2]]);
  assert.ok(panel({ ...RHYHORN, catch: 18, angry: 6 }).textContent.includes("Angry for 6 more turns"));
  assert.ok(panel({ ...RHYHORN, catch: 4, eating: 1 }).textContent.includes("Eating for 1 more turn"));
  assert.ok(panel({ ...RHYHORN, balls: 1 }).textContent.includes("1 Ball"));
  assert.equal(panel({ balls: null, catch: null, catchBase: null, flee: null, angry: null, eating: null }), null);
  assert.equal(panel(undefined), null);
});

test("its texts are in every language", () => {
  const keys = Object.keys(dicts.en).filter((k) => k.startsWith("safari."));
  assert.ok(keys.length > 10);
  for (const l of LANGUAGES) for (const k of keys) assert.ok(k in dicts[l], `${l}: ${k}`);
});
