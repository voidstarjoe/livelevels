// Icons from the backend: pixel decoding and the per-game cache.
import { test } from "node:test";
import assert from "node:assert/strict";
import { iconPixels, createIconStore } from "../resources/js/lib/icons.js";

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
  assert.deepEqual(urls, ["http://127.0.0.1:8642/icon/16", "http://127.0.0.1:8642/icon/16"], "another game: new request");
  store.clear();
  store.get("BPRE/frlgplus", 16);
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
  assert.equal(calls, 2, "retried");
});
