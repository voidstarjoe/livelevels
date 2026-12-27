// The backends' pairing QR codes (docs/dev/examples/: pair-qr.svg, checked equal to the
// Lua output by backends/mgba/tests/test_backend.lua, and pair-qr-retroarch.svg, to the Go
// output by backends/retroarch/internal/pair/pair_test.go) decode, with the scanner library
// the app uses, to the pairing link.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
function loadJsQR() {
  const src = readFileSync(new URL("gui/resources/js/vendor/jsQR.js", root), "utf8");
  const module = { exports: {} };
  new Function("module", "exports", src)(module, module.exports);
  return module.exports.default ?? module.exports;
}

// SVG path "M x y h n v1 h-n z" runs -> RGBA image, `scale` px per module
function rasterize(svg, scale = 4) {
  const size = Number(svg.match(/viewBox="0 0 (\d+) \d+"/)[1]);
  const w = size * scale;
  const data = new Uint8ClampedArray(w * w * 4).fill(255);
  for (const [, x, y, n] of svg.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
    for (let yy = y * scale; yy < (+y + 1) * scale; yy++) {
      for (let xx = x * scale; xx < (+x + +n) * scale; xx++) {
        const i = (yy * w + xx) * 4;
        data[i] = data[i + 1] = data[i + 2] = 0;
      }
    }
  }
  return { data, w };
}

for (const file of ["pair-qr.svg", "pair-qr-retroarch.svg"]) test(`${file} decodes to the pairing link`, () => {
  const jsQR = loadJsQR();
  const svg = readFileSync(new URL(`docs/dev/examples/${file}`, root), "utf8");
  const { data, w } = rasterize(svg);
  const code = jsQR(data, w, w);
  assert.ok(code, "QR found");
  assert.equal(code.data, "livelevels://connect?host=192.168.1.20&port=8642");
});
