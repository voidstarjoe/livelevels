// Pokemon icons served by the backend (`GET /icon/<id>`, docs/dev/README.md):
// fetched once per game + species, turned into an image URL, kept in memory.
// They come from the user's ROM: the app never ships game graphics.

// Backend icon -> RGBA bytes (palette index 0 = transparent).
export function iconPixels(icon) {
  const n = icon.width * icon.height;
  const rgba = new Uint8ClampedArray(n * 4);
  const colors = icon.palette.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  for (let p = 0; p < n; p++) {
    const idx = parseInt(icon.pixels[p], 16);
    if (!idx) continue;
    rgba.set([...colors[idx], 255], p * 4);
  }
  return rgba;
}

// The drawn part of an icon: { x0, y0, x1, y1 } (inclusive) of its non-
// transparent pixels, or null if it is empty. The game draws its menu icons
// at the bottom of the 32x32 frame (they bounce in the party menu).
export function iconBounds(icon) {
  let x0 = icon.width, y0 = icon.height, x1 = -1, y1 = -1;
  for (let p = 0; p < icon.width * icon.height; p++) {
    if (icon.pixels[p] === "0") continue;
    const x = p % icon.width, y = Math.floor(p / icon.width);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}
// Offset that moves the drawn part to the middle of the frame.
export function centerOffset(icon) {
  const b = iconBounds(icon);
  if (!b) return { dx: 0, dy: 0 };
  return { dx: Math.floor((icon.width - (b.x1 - b.x0 + 1)) / 2) - b.x0,
    dy: Math.floor((icon.height - (b.y1 - b.y0 + 1)) / 2) - b.y0 };
}

// Browser only: draws the icon on a canvas and returns a data URL (null
// without canvas). centered: the drawn part in the middle of the frame (lists).
export function canvasUrl(icon, centered = false) {
  const canvas = document.createElement("canvas");
  const g = canvas.getContext?.("2d");
  if (!g) return null;
  canvas.width = icon.width;
  canvas.height = icon.height;
  const { dx, dy } = centered ? centerOffset(icon) : { dx: 0, dy: 0 };
  g.putImageData(new ImageData(iconPixels(icon), icon.width, icon.height), dx, dy);
  return canvas.toDataURL();
}

// base(): backend URL, e.g. "http://127.0.0.1:8642". onLoad(): an icon arrived (re-render).
// get(game, id) returns the image URL, or null while it loads (or after a
// failure, retried after retryMs). game: the ROM's id (icons come from it).
// store (lib/store.js, optional): icons are kept there too (key icon-<game>-<id>),
// so they are fetched once per ROM.
export function createIconStore({ base, onLoad = () => {}, fetchFn = (u) => fetch(u), toUrl = canvasUrl,
  retryMs = 10000, now = () => Date.now(), store = null }) {
  const cache = new Map();
  const storeKey = (game, id) => `icon-${game}-${id}`;
  // the icon's data: the kept ones, else the backend's (kept then)
  const find = async (game, id) => {
    const kept = store ? await store.get(storeKey(game, id)) : null;
    if (kept) return kept;
    const res = await fetchFn(`${base()}/icon/${id}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const icon = await res.json();
    store?.put(storeKey(game, id), icon);
    return icon;
  };
  const drawn = (key, icon) => {
    const url = toUrl(icon, false);
    if (!url) throw new Error("cannot draw the icon");
    const e = { icon, url };
    cache.set(key, e);
    return e;
  };
  return {
    // For long lists (the Atlas): no onLoad, so nothing is redrawn for each icon.
    // kept(): the centered variant's URL if it is here already; load(): a promise of { centered }.
    kept(game, id) {
      const e = cache.get(`${game}/${id}`);
      return e?.icon ? (e.centered ??= toUrl(e.icon, true)) : null;
    },
    async load(game, id) {
      const key = `${game}/${id}`, e = cache.get(key)?.icon ? cache.get(key) : drawn(key, await find(game, id));
      e.centered ??= toUrl(e.icon, true);
      return e;
    },
    // Keeps every icon of a list in the store, one request at a time while going() holds; true when
    // all of them are there (remembered: the next time nothing is read).
    async keepAll(game, ids, going = () => true) {
      const done = `icons-${game}`;
      if (!store || await store.get(done)) return true;
      for (const id of ids) {
        if (!going()) return false;
        try { await find(game, id); } catch { return false; }
      }
      store.put(done, true);
      return true;
    },
    // centered: the variant with the drawn part in the middle (lists)
    get(game, id, centered = false) {
      const key = `${game}/${id}`;
      const e = cache.get(key);
      if (e?.icon) return centered ? (e.centered ??= toUrl(e.icon, true)) : e.url;
      if (e?.pending || (e && now() - e.failedAt < retryMs)) return null;
      cache.set(key, { pending: true });
      find(game, id).then((icon) => { drawn(key, icon); onLoad(); })
        .catch(() => cache.set(key, { failedAt: now() }));
      return null;
    },
    clear() { cache.clear(); },
  };
}
