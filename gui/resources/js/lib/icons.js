// Pokemon icons served by the backend (`GET /icon/<id>`, docs/contract.md):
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

// Browser only: draws the icon on a canvas and returns a data URL (null without canvas).
export function canvasUrl(icon) {
  const canvas = document.createElement("canvas");
  const g = canvas.getContext?.("2d");
  if (!g) return null;
  canvas.width = icon.width;
  canvas.height = icon.height;
  g.putImageData(new ImageData(iconPixels(icon), icon.width, icon.height), 0, 0);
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
  return {
    get(game, id) {
      const key = `${game}/${id}`;
      const e = cache.get(key);
      if (e?.url) return e.url;
      if (e?.pending || (e && now() - e.failedAt < retryMs)) return null;
      cache.set(key, { pending: true });
      const storeKey = `icon-${game}-${id}`;
      Promise.resolve(store ? store.get(storeKey) : null)
        .then((kept) => kept ?? fetchFn(`${base()}/icon/${id}`)
          .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
          .then((icon) => { store?.put(storeKey, icon); return icon; }))
        .then((icon) => {
          const url = toUrl(icon);
          if (!url) throw new Error("cannot draw the icon");
          cache.set(key, { url });
          onLoad();
        })
        .catch(() => cache.set(key, { failedAt: now() }));
      return null;
    },
    clear() { cache.clear(); },
  };
}
