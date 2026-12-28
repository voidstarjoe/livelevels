// The desktop app's window at the first start (a fake Neutralino)
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstWindow, sizeFirstWindow } from "../resources/js/lib/window.js";

test("half the screen wide, all its height; never so narrow as to get the phone's layout", () => {
  assert.deepEqual(firstWindow({ availWidth: 1920, availHeight: 1080 }), { width: 960, height: 1040, x: 480, y: 0 });
  assert.deepEqual(firstWindow({ availWidth: 2560, availHeight: 1560, availLeft: 0, availTop: 40 }), { width: 1280, height: 1520, x: 640, y: 40 });
  assert.equal(firstWindow({ availWidth: 1366, availHeight: 768 }).width, 910);
  assert.equal(firstWindow({ availWidth: 800, availHeight: 600 }).width, 800);
});

const fake = (stored) => { const calls = []; return { calls, storage: { getKeys: async () => Object.keys(stored), setData: async (k, v) => { stored[k] = v; } },
  window: { setSize: async (o) => { calls.push(["size", o.width, o.height]); }, move: async (x, y) => { calls.push(["move", x, y]); } } }; };
const screen = { availWidth: 1920, availHeight: 1080 };

test("only at the first start; the next ones and an older version's window are left alone", async () => {
  const stored = {}, first = fake(stored);
  assert.equal(await sizeFirstWindow(first, { screen, innerWidth: 960, devicePixelRatio: 2 }), true);
  assert.deepEqual(first.calls, [["size", 960, 1040], ["move", 480, 0]]);
  const again = fake(stored);
  assert.equal(await sizeFirstWindow(again, { screen, innerWidth: 960 }), false);
  assert.deepEqual(again.calls, []);
});

test("a scaled screen whose sizes are in real pixels: asked again, scaled", async () => {
  const neu = fake({});
  await sizeFirstWindow(neu, { screen, innerWidth: 640, devicePixelRatio: 1.5 });
  assert.deepEqual(neu.calls.slice(2), [["size", 1440, 1560], ["move", 720, 0]]);
});
