// The contract v2 examples (docs/dev/examples): the snapshot as the backend sends
// it (raw), the catalog and a box; `snap` = snapshot + catalog, as the GUI
// renders it.
import { readFileSync } from "node:fs";

const read = (name) => JSON.parse(readFileSync(new URL(`../../docs/dev/examples/${name}`, import.meta.url)));
export const rawSnap = read("snapshot-v2.json");
export const catalog = read("catalog-v2.json");
export const boxExample = read("box-v2.json");
export const snap = { ...rawSnap, catalog };

// A fake backend for fetch(): /catalog, /box/<n> (box n of the example save,
// with the hash the snapshot lists), anything else 404. Local files (i18n)
// are read from gui/resources.
export function fakeFetch({ requests = [] } = {}) {
  return async (url) => {
    requests.push(url);
    const json = (body) => ({ ok: true, status: 200, json: async () => structuredClone(body) });
    if (url.startsWith("http")) {
      if (url.endsWith("/catalog")) return json(catalog);
      const box = url.match(/\/box\/(\d+)$/);
      if (box) {
        const n = Number(box[1]);
        return json(n === boxExample.index ? boxExample
          : { ...boxExample, index: n, name: `BOX ${n + 1}`, hash: rawSnap.boxes.hashes[n], mons: [] });
      }
      return { ok: false, status: 404 };
    }
    const body = readFileSync(new URL("../resources" + url, import.meta.url), "utf8");
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  };
}
