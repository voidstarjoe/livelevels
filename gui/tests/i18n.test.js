import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createI18n, DEFAULT_LANG, LANGUAGES } from "../resources/js/lib/i18n.js";

const load = (lang) => JSON.parse(readFileSync(new URL(`../resources/i18n/${lang}.json`, import.meta.url)));
const dicts = Object.fromEntries(LANGUAGES.map((l) => [l, load(l)]));

test("placeholders and fallback", () => {
  const { t } = createI18n({ en: { a: "Box {n}", b: "only en" }, it: { a: "Box {n} it" } }, "it");
  assert.equal(t("a", { n: 3 }), "Box 3 it");
  assert.equal(t("b"), "only en");          // missing in it -> en
  assert.equal(t("nope"), "nope");          // missing everywhere -> key
  assert.equal(t("a"), "Box {n} it");       // missing param left as is
});

test("unknown language falls back to the default", () => {
  assert.equal(createI18n(dicts, "xx").lang, DEFAULT_LANG);
});

test("every translation key exists in the default language", () => {
  for (const lang of LANGUAGES) {
    for (const key of Object.keys(dicts[lang])) {
      assert.ok(key in dicts[DEFAULT_LANG], `${lang}: unknown key ${key}`);
    }
  }
});

test("every key used by the page exists in the default language", () => {
  const files = ["../resources/index.html", "../resources/js/main.js", "../resources/js/atlas.js", "../resources/js/view.js",
    "../resources/js/lib/format.js"];
  const used = new Set();
  for (const f of files) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    for (const m of src.matchAll(/data-i18n(?:-title|-label|-placeholder)?="([\w.-]+)"/g)) used.add(m[1]);
    // t("prefix." + x) prefixes are skipped: those keys are listed below
    for (const m of src.matchAll(/\bt\("([\w.-]+)"/g)) if (!m[1].endsWith(".")) used.add(m[1]);
  }
  // keys built at runtime: "conn." + state, "status." + state, "side." + side, "battle." + kind
  for (const st of ["no-game", "unsupported", "error", "replay"]) for (const p of ["title", "text"]) used.add(`status.${st}.${p}`);
  for (const k of ["conn.connecting", "conn.open", "conn.retrying", "conn.closed", "side.player", "side.opponent", "battle.wild", "battle.trainer",
    // format.js / view.js: "verdict." + v, "imp." + n, "role." + r, "cat." + c, "an.hp." + u
    "verdict.ideal", "verdict.good", "verdict.neutral", "verdict.poor", "verdict.harmful",
    "fit.best", "fit.helps", "fit.no",
    "imp.0", "imp.1", "imp.2", "imp.3", "role.physical", "role.special", "role.mixed", "role.defensive",
    "cat.physical", "cat.special", "an.hp.defensive", "an.hp.strong", "an.hp.decent", "an.hp.weak",
    // main.js: "box.sort." + key, "box.op." + op
    "box.sort.position", "box.sort.grade", "box.sort.ivTotal", "box.sort.dex", "box.sort.level",
    "box.op.gte", "box.op.eq", "box.op.lte"]) used.add(k);
  for (const key of used) assert.ok(key in dicts[DEFAULT_LANG], `missing en key: ${key}`);
  assert.ok(used.size > 20);
});

test("every text of the cards' analysis is in every language, with the same places to fill", () => {
  const places = (s) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join();
  for (const lang of LANGUAGES) for (const k of Object.keys(dicts.en).filter((x) => x.startsWith("qa."))) assert.equal(places(dicts[lang][k] ?? ""), places(dicts.en[k]), `${lang}: ${k}`);
});

test("every text of the Atlas is in every language, with the same places to fill", () => {
  const src = readFileSync(new URL("../resources/js/atlas.js", import.meta.url), "utf8"), keys = Object.keys(dicts.en).filter((k) => k.startsWith("atlas."));
  for (const lang of LANGUAGES) for (const k of keys) {
    assert.ok(k in dicts[lang], `${lang}: ${k}`);
    const places = (s) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join();
    assert.equal(places(dicts[lang][k]), places(dicts.en[k]), `${lang}: ${k}`);
  }
  // the ways to evolve named in the code (built keys: "atlas.evo." + kind)
  const table = src.slice(src.indexOf("const EVOLUTION"), src.indexOf("const PIC"));
  for (const [, kind] of table.matchAll(/"(\w+)"/g)) assert.ok(`atlas.evo.${kind}` in dicts.en, kind);
});

test("color marks [[kind:text]] are well formed in every language", () => {
  for (const lang of LANGUAGES) {
    for (const [key, text] of Object.entries(dicts[lang])) {
      const opened = (text.match(/\[\[/g) ?? []).length;
      const valid = (text.match(/\[\[(best|good|warn|bad):[^\]]*\]\]/g) ?? []).length;
      assert.equal(opened, valid, `${lang} ${key}: malformed mark in "${text}"`);
    }
  }
});

test("Settings → About shows the GUI's version (gui/package.json)", async () => {
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(new URL("../resources/index.html", import.meta.url), "utf8");
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.ok(html.includes(`els</span> ${version}</p>`), `index.html About: livelevels ${version}`);
});
