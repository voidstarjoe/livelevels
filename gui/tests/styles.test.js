// Touch gestures can't be simulated here: these checks guard the CSS rules
// they depend on. touch-action is decided by the nearest scroll container, so
// the scrolling elements inside the PC card overlay and the bottom sheet must
// leave vertical drags to the page's code (else the browser scrolls or pulls
// to refresh, and the card / sheet never follows the finger: seen on a phone).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../resources/styles.css", import.meta.url), "utf8");
const rule = (selector) => {
  const at = css.indexOf(selector + " {");
  assert.ok(at >= 0, `no rule for ${selector}`);
  return css.slice(at, css.indexOf("}", at));
};

test("swipe down on the PC card: the overlay and its sideways-scrolling track leave vertical drags to the code", () => {
  assert.match(rule(".overlay > .carousel, .overlay .card"), /touch-action: pan-x/);
  assert.match(rule(".overlay"), /touch-action: pan-x/);
});

test("swipe down on a bottom sheet: the panel and its scrolling body leave every drag to the code", () => {
  assert.match(rule(".sheet-panel"), /touch-action: none/);
  assert.match(rule("#sheet-body"), /touch-action: none/);
});

test("no pull-to-refresh while a card or a sheet is open", () => {
  assert.match(rule("html.modal, html.modal body"), /overscroll-behavior-y: none/);
});


test("the card's back (a scroll box): a sideways swipe on it still moves the cards; in the PC overlay vertical drags stay the code's", () => {
  assert.doesNotMatch(rule(".card > .card-back"), /overscroll-behavior/, "contain would keep the swipe from the carousel");
  assert.match(rule(".overlay .card-back"), /touch-action: pan-x/);
});

test("desktop: the PC and the Day Care are hidden behind a message (no host connected, no game...), their column's style doesn't bring them back", () => {
  const desk = readFileSync(new URL("../resources/desk.css", import.meta.url), "utf8");
  assert.match(desk, /html\.desk main:has\(> :is\(#connect, #guide, #nodata, #status\):not\(\[hidden\]\)\) > :is\(#screen-box, #screen-daycare, #screen-atlas\) \{ display: none; \}/);
});

test("a species' card scrolls by itself; only the strip with its bar is the code's (it closes the card)", () => {
  const atlas = readFileSync(new URL("../resources/atlas.css", import.meta.url), "utf8");
  assert.match(atlas, /\.grab \{[^}]*touch-action: none/);
  assert.match(atlas, /\.sp-body \{[^}]*overscroll-behavior-y: contain[^}]*touch-action: pan-x pan-y/);
});

// (its ".fill" once hit the Party screen's class of the same name and broke its layout)
test("the Atlas' styles touch only the Atlas: every rule names one of its elements", () => {
  const atlas = readFileSync(new URL("../resources/atlas.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const own = /#(screen-)?atlas|\.atlas|#sheet|\.(opt-list\.two|grade-grid\.three)|\[data-species\]/;
  for (const [, list] of atlas.matchAll(/(?:^|[{}])\s*([^{}@]+?)\s*\{/g)) {
    let depth = 0, one = "";
    for (const ch of list + ",") {
      depth += (ch === "(") - (ch === ")");
      if (ch !== "," || depth) { one += ch; continue; }
      assert.match(one, own, `"${one.trim()}" reaches the whole page`);
      one = "";
    }
  }
});

test("no content-visibility: on Android a tap on a text field reads the text around it, waking the skipped parts one by one (seconds)", () => {
  for (const f of ["styles.css", "atlas.css", "desk.css"]) {
    assert.doesNotMatch(readFileSync(new URL(`../resources/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), /content-visibility/, f);
  }
});
