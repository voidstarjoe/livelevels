// Icons from the backend: pixel decoding and the per-game cache.
import { test } from "node:test";
import assert from "node:assert/strict";
import { iconPixels, iconBounds, centerOffset, createIconStore } from "../resources/js/lib/icons.js";
import { memoryStore } from "../resources/js/lib/store.js";

const palette = ["#000000", "#ff0000", "#00ff80", ...Array(13).fill("#ffffff")];

test("iconPixels: palette index 0 is transparent", () => {
  const rgba = iconPixels({ width: 2, height: 2, palette, pixels: "0120" });
  assert.deepEqual([...rgba], [0, 0, 0, 0, 255, 0, 0, 255, 0, 255, 128, 255, 0, 0, 0, 0]);
});

const icon = { width: 32, height: 32, palette, pixels: "1".repeat(1024) };
const tick = () => new Promise((r) => setTimeout(r, 0));

test("store: one request per game + species, then cached", async () => {
  const urls = [];
  let loads = 0;
  const store = createIconStore({ base: () => "http://127.0.0.1:8642", onLoad: () => loads++,
    fetchFn: async (u) => { urls.push(u); return { ok: true, json: async () => icon }; },
    toUrl: () => "data:fake" });
  assert.equal(store.get("BPRE/frlgplus", 16), null, "loading");
  assert.equal(store.get("BPRE/frlgplus", 16), null, "still loading: no second request");
  await tick();
  assert.equal(store.get("BPRE/frlgplus", 16), "data:fake");
  assert.equal(loads, 1);
  store.get("BPRE/other", 16);
  await tick();
  assert.deepEqual(urls, ["http://127.0.0.1:8642/icon/16", "http://127.0.0.1:8642/icon/16"], "another game: new request");
  store.clear();
  store.get("BPRE/frlgplus", 16);
  await tick();
  assert.equal(urls.length, 3, "clear() drops the cache");
});

test("store: failures are retried after a while", async () => {
  let now = 0, calls = 0;
  const store = createIconStore({ base: () => "x", now: () => now, retryMs: 1000,
    fetchFn: async () => { calls++; return { ok: false, status: 503 }; }, toUrl: () => "data:fake" });
  store.get("g", "egg");
  await tick();
  assert.equal(store.get("g", "egg"), null);
  assert.equal(calls, 1, "no retry right away");
  now = 1500;
  store.get("g", "egg");
  await tick();
  assert.equal(calls, 2, "retried");
});

test("store: icons kept in the persistent store are not fetched again", async () => {
  const kept = memoryStore();
  let calls = 0;
  const make = () => createIconStore({ base: () => "x", store: kept, toUrl: () => "data:fake",
    fetchFn: async () => { calls++; return { ok: true, json: async () => icon }; } });
  make().get("rom1", 16);
  await tick();
  assert.equal(calls, 1);
  assert.deepEqual(await kept.get("icon-rom1-16"), icon, "kept per ROM + species");
  const later = make(); // e.g. the next launch
  later.get("rom1", 16);
  await tick();
  assert.equal(later.get("rom1", 16), "data:fake");
  assert.equal(calls, 1, "from the store, no request");
});

test("centered variant: the drawn part moved to the middle of the frame (the game draws it at the bottom)", () => {
  // a 4x4 icon drawn in the bottom-left 2x2 corner
  const small = { width: 4, height: 4, palette: icon.palette, pixels: "0000" + "0000" + "1100" + "1100" };
  assert.deepEqual(iconBounds(small), { x0: 0, y0: 2, x1: 1, y1: 3 });
  assert.deepEqual(centerOffset(small), { dx: 1, dy: -1 });
  assert.equal(iconBounds({ width: 2, height: 1, palette: icon.palette, pixels: "00" }), null, "empty icon");
});

test("store: the centered variant is drawn from the same fetched icon", async () => {
  let calls = 0;
  const store = createIconStore({ base: () => "x", toUrl: (i, centered) => (centered ? "data:centered" : "data:plain"),
    fetchFn: async () => { calls++; return { ok: true, json: async () => icon }; } });
  store.get("g", 1, true);
  await tick();
  assert.equal(store.get("g", 1, true), "data:centered");
  assert.equal(store.get("g", 1), "data:plain");
  assert.equal(calls, 1, "one request for both");
});
