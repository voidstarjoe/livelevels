// HP/EXP bar moves (lib/bars.js): keyframes and durations.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { barAnimation, HP_COLORS } from "../resources/js/lib/bars.js";

const widths = (a) => a.frames.map((f) => f.width);
const offsets = (a) => a.frames.map((f) => +f.offset.toFixed(3));

test("no move: same value, unknown kind, bad numbers", () => {
  assert.equal(barAnimation("hp", 0.5, 0.5), null);
  assert.equal(barAnimation("xp", 0, 1), null);
  assert.equal(barAnimation("hp", NaN, 1), null);
});

test("HP: one straight move at the game's pace; the color changes at the game's thresholds", () => {
  const a = barAnimation("hp", 1, 0); // full → fainted
  assert.equal(a.duration, 1000, "a whole bar in 1 s");
  assert.deepEqual(widths(a), ["100.00%", "51.04%", "51.04%", "19.79%", "19.79%", "0.00%"]);
  assert.deepEqual(a.frames.map((f) => f.backgroundColor),
    [HP_COLORS.green, HP_COLORS.green, HP_COLORS.yellow, HP_COLORS.yellow, HP_COLORS.red, HP_COLORS.red]);
  assert.deepEqual(offsets(a), [0, 0.49, 0.49, 0.802, 0.802, 1], "sharp changes: two keyframes at one offset");
  const heal = barAnimation("hp", 5 / 48, 40 / 48); // red → green
  assert.deepEqual(heal.frames.map((f) => f.backgroundColor),
    [HP_COLORS.red, HP_COLORS.red, HP_COLORS.yellow, HP_COLORS.yellow, HP_COLORS.green, HP_COLORS.green]);
  const small = barAnimation("hp", 40 / 48, 38 / 48);
  assert.equal(small.frames.length, 2, "no threshold crossed");
  assert.equal(small.duration, 250, "short moves last at least 250 ms");
});

test("HP colors match styles.css", () => {
  const css = readFileSync(new URL("../resources/styles.css", import.meta.url), "utf8");
  for (const [name, color] of Object.entries(HP_COLORS)) assert.ok(css.includes(`.hp-${name} { background: ${color}; }`), name);
});

test("EXP: within a level, a straight move; level ups fill the bar and start again from 0", () => {
  const a = barAnimation("exp", 9.25, 9.75);
  assert.deepEqual(widths(a), ["25.00%", "75.00%"]);
  assert.equal(a.duration, 600);
  const up = barAnimation("exp", 9.5, 11.25); // two level ups
  assert.deepEqual(widths(up), ["50.00%", "100%", "0%", "100%", "0%", "25.00%"]);
  assert.deepEqual(offsets(up), [0, 0.286, 0.286, 0.857, 0.857, 1]);
  assert.equal(up.duration, 2100);
  const exact = barAnimation("exp", 9.5, 10); // ends exactly on a level up: full, then the bar shows 0
  assert.deepEqual(widths(exact), ["50.00%", "100%"]);
  assert.equal(barAnimation("exp", 5, 30).duration, 3000, "many levels: at most 3 s");
  assert.equal(barAnimation("exp", 10.5, 10.2), null, "downwards: no move (another game, a reset)");
});
