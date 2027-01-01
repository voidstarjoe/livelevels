import { judge, gradeOf, setForms, formKey } from "../resources/js/lib/judge.js";
// Smoke test of the DOM rendering (view.js) with a tiny fake DOM: the cards
// must contain the facts and the analysis computed by the lib modules.
import { damageStrip } from "../resources/js/view.js";
import { showCategory } from "../resources/js/lib/settings.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createI18n } from "../resources/js/lib/i18n.js";

import { installFakeDom } from "./fakedom.js";

installFakeDom();

const { monCard, natureStyle, battleCard, battleTile, boxRow, ivRadar, RADAR_AXES } = await import("../resources/js/view.js");
const { hiddenPower, isSpecialType } = await import("../resources/js/lib/mechanics.js");
import { snap } from "./example.js";
const en = JSON.parse(readFileSync(new URL("../resources/i18n/en.json", import.meta.url)));
const { t } = createI18n({ en }, "en");

test("party card: stats rows, EXP bar, facts, analysis", () => {
  const card = monCard(snap.party[0], "#1", { snap, t, own: true, battle: null, pokerusNote: false });
  const text = card.textContent;
  for (const want of ["PIDGEY", "Lv.13", "Docile", "Pending", "Next Lv.", "EXP", "220/351", "Hidden Power",
    "KEEN EYE", "Quick Analysis", "of PIDGEOT", "Train"]) {
    assert.ok(text.includes(want), `missing "${want}" in: ${text.slice(0, 300)}`);
  }
  assert.ok(!text.includes("EV yield on KO"), "own Pokemon: no EV yield line");
  assert.ok(!text.includes("to Lv.14"), "no 'to Lv.N' in the EXP bar");
  assert.ok(!text.includes("[object"), "no unrendered objects");
  // the radar labels carry their tier color class
  assert.ok(card.findAll((e) => (e.attrs.class ?? "").includes("tier-A")).length > 0, "tier classes");
});

test("Pending row: only the pending units, +N green / -N red, empty when none", () => {
  const mon = snap.party[0];
  const pendingRow = (m) => monCard(m, "#1", { snap, t, own: true, icons: () => null })
    .findAll((e) => e.tag === "tr").find((r) => r.children[0].textContent === "Pending");
  const cells = (r) => r.children.slice(1, 7).map((td) => [td.textContent, td.className]);
  assert.deepEqual(cells(pendingRow(mon)), Array(6).fill(["", "num"]), "up to date: empty cells");
  // 100 more Atk EVs move Atk up; a stored Spe 5 above the formula goes down by 5
  const r = cells(pendingRow({ ...mon, evs: { ...mon.evs, atk: mon.evs.atk + 100 }, stats: { ...mon.stats, spe: mon.stats.spe + 5 } }));
  assert.match(r[1][0], /^\+\d+$/);
  assert.equal(r[1][1], "num up");
  assert.deepEqual(r[3], ["-5", "num down"]);
  assert.deepEqual(r[0], ["", "num"]);
});

test("card header: icon, type badges, species, nickname, nature, level", () => {
  const asked = [];
  const icons = (id) => { asked.push(id); return "data:image/png;base64,AAAA"; };
  const mon = { ...snap.party[0], nickname: "BIRDY" };
  const card = monCard(mon, "#1", { snap, t, own: true, battle: null, pokerusNote: false, icons });
  const head = card.findAll((e) => e.tag === "header")[0];
  assert.ok(head, "header");
  const names = head.findAll((e) => e.className === "names")[0];
  const typeRow = names.findAll((e) => e.className === "types")[0];
  assert.ok(typeRow, "types under the name");
  const lvl = head.findAll((e) => e.className === "lvl-col")[0];
  assert.equal(lvl.textContent, "Lv.13Docile", "level with the nature under it");
  const adamant = monCard({ ...mon, natureId: 3 }, "#1", { snap, t, own: true, icons: () => null })
    .findAll((e) => e.className === "nature")[0];
  assert.equal(adamant.textContent, "Adamant (+Atk -SpA)", "nature on one line");
  assert.equal(adamant.children[0].tag, "strong", "name in bold, effect not");
  assert.deepEqual(asked, [mon.speciesId]);
  const img = head.findAll((e) => e.tag === "img")[0];
  assert.equal(img.attrs.src, "data:image/png;base64,AAAA");
  const types = typeRow.findAll((e) => e.className.startsWith("type "));
  assert.deepEqual(types.map((e) => e.className), ["type type-normal", "type type-flying"]);
  const text = head.textContent;
  for (const want of ["PIDGEY", "BIRDY", "Docile", "Lv.13"]) assert.ok(text.includes(want), `header: ${want} in ${text}`);
  assert.ok(!text.includes("#1"), "no slot number");
  // nickname equal to the species name: not repeated
  const plain = monCard(snap.party[0], "#1", { snap, t, own: true, icons }).findAll((e) => e.tag === "header")[0];
  assert.equal(plain.findAll((e) => e.className === "nick").length, 0);
  // eggs: egg icon; everything known shown (types too), not the game's placeholder nickname
  asked.length = 0;
  const egg = monCard({ ...snap.party[0], isEgg: true, nickname: "タマゴ" }, "#1", { snap, t, own: true, icons });
  assert.deepEqual(asked, ["egg"]);
  assert.equal(egg.findAll((e) => e.className.startsWith("type ")).length, 2);
  assert.equal(egg.findAll((e) => e.className === "nick").length, 0);
  // no icon yet: a placeholder keeps the layout
  const loading = monCard(snap.party[0], "#1", { snap, t, own: true, icons: () => null });
  assert.equal(loading.findAll((e) => e.tag === "img").length, 0);
  assert.equal(loading.findAll((e) => e.className === "icon").length, 1);
});

test("IV radar: vertices, labels with tiers, verdict, total", () => {
  const card = monCard(snap.party[0], "#1", { snap, t, own: true, icons: () => null });
  const radar = card.findAll((e) => e.tag === "svg")[0];
  assert.ok(radar && radar.ns === "http://www.w3.org/2000/svg", "an SVG");
  const labels = radar.findAll((e) => e.tag === "text" && e.attrs.class.startsWith("label"));
  const ivs = snap.party[0].ivs;
  assert.deepEqual(labels.map((l) => l.children.map((c) => c.textContent)),
    RADAR_AXES.map((k) => [{ hp: "HP", atk: "Atk", def: "Def", spe: "Spe", spd: "SpD", spa: "SpA" }[k], String(ivs[k]),
      labels[RADAR_AXES.indexOf(k)].children[2].textContent]));
  for (const l of labels) assert.match(l.attrs.class, /^label tier tier-/);
  const verdict = radar.findAll((e) => e.tag === "text" && e.attrs.class.startsWith("verdict"))[0];
  assert.ok(verdict && /^([<>]?\d+%)$/.test(verdict.textContent), "how many it beats, in the center");
  assert.ok(verdict.attrs.class.includes("tier-"), "verdict colored");
  const total = Object.values(ivs).reduce((a, b) => a + b, 0);
  assert.equal(card.findAll((e) => e.className === "iv-total").length, 0, "no IV line under the chart");
  // the table's first row: IV values in the tier colors, total "sum / max"
  const rows = card.findAll((e) => e.tag === "tr");
  const iv = rows[1];
  assert.equal(iv.children[0].textContent, "IV");
  assert.deepEqual(iv.children.slice(1, 7).map((td) => td.children[0].textContent), ["hp", "atk", "def", "spe", "spa", "spd"].map((k) => String(ivs[k])));
  assert.ok(iv.children.slice(1, 7).every((td) => /^num tier tier-/.test(td.className)), "tier colors");
  assert.equal(iv.children[7].children[0].textContent, `${total} / 186`);
  const ev = rows.find((r) => r.children[0].textContent === "EV");
  const evSum = Object.values(snap.party[0].evs).reduce((a, b) => a + b, 0);
  assert.equal(ev.children[7].textContent, `${evSum} / 510`, "a space on both sides of the slash");
});

test("IV radar geometry: 31 on the circle, 0 at the center, HP on top", () => {
  const r = ivRadar({ hp: 31, atk: 0, def: 31, spe: 0, spd: 31, spa: 0 }, { ivMax: 31, verdict: null });
  const poly = r.findAll((e) => e.tag === "polygon")[0];
  const pts = poly.attrs.points.split(" ").map((p) => p.split(",").map(Number));
  assert.deepEqual(pts[0], [0, -80], "HP at the top, on the circle");
  assert.deepEqual(pts[1].map(Math.abs), [0, 0], "Atk 0 at the center");
  assert.ok(Math.abs(Math.hypot(...pts[2]) - 80) < 0.2, "Def 31 on the circle");
  assert.ok(pts[2][0] > 0 && pts[2][1] > 0, "Def lower right");
  assert.ok(poly.attrs.class.includes("none"), "no verdict: neutral color");
  assert.equal(r.findAll((e) => e.attrs.class?.startsWith("verdict")).length, 0);
});

const foeBattle = (mon) => ({ side: "opponent", slot: mon.slot, hp: { current: 9, max: 22 },
  stats: { atk: 12, def: 10, spe: 15, spa: 8, spd: 9 }, stages: { atk: 0, def: -2, spe: 0, spa: 0, spd: 0, acc: 0, eva: 1 } });
const rowLabelsOf = (card) => card.findAll((e) => e.tag === "tr").map((r) => r.children[0].textContent);
const sectionsOf = (card) => card.children.map((c) => c.className || c.tag);

test("every card has the same five sections in the same order", () => {
  const mon = snap.party[1];
  const cards = [
    monCard(snap.party[0], "#1", { snap, t, own: true, icons: () => null }),
    monCard(mon, "#2", { snap, t, own: false, battle: foeBattle(mon), icons: () => null }),
    monCard(mon, "#2", { snap, t, own: false, battle: foeBattle(mon), trainer: true, icons: () => null }),
    monCard(mon, "#2", { snap, t, own: false, trainer: true, icons: () => null }),
  ];
  for (const c of cards) {
    assert.equal(c.children.length, 5);
    assert.equal(c.children[0].tag, "header");
    assert.equal(c.children[3].className, "facts");
  }
  assert.deepEqual(sectionsOf(cards[3]), ["card-head", "viz", "table-wrap", "facts", "slot-empty"],
    "trainer's Pokemon on the bench: the radar without values, no analysis, but the slots are kept");
});

test("opponent card, wild battle: radar + stage chart + analysis; table with IV and Stats", () => {
  const mon = snap.party[1];
  const card = monCard(mon, "#2", { snap, t, own: false, battle: foeBattle(mon), pokerusNote: true, icons: () => null });
  const text = card.textContent;
  assert.deepEqual(rowLabelsOf(card), ["", "IV", "Stats"], "no EV / Pending / Lv.N+1 (IV: the radar's row)");
  assert.equal(card.findAll((e) => e.className === "viz battle").length, 1, "compact radar next to the stage chart");
  assert.equal(card.findAll((e) => e.className.startsWith("stage-row")).length, 8, "5 stats + Acc + Eva + status");
  assert.ok(text.includes("Analysis"), "analysis");
  for (const want of ["EV yield on KO", "+1 Spe", "x2 if your Pokemon has Pokerus"]) {
    assert.ok(text.includes(want), `missing "${want}"`);
  }
  assert.equal(card.findAll((e) => e.className === "gbar hp").length, 1, "HP bar");
  assert.equal(card.findAll((e) => e.className === "gbar exp").length, 0, "no EXP bar");
});

test("opponent card, trainer battle: the damage radar (IVs unknown) above the stage chart, no analysis", () => {
  const mon = snap.party[1];
  const card = monCard(mon, "#2", { snap, t, own: false, battle: foeBattle(mon), trainer: true, icons: () => null });
  const svgs = card.findAll((e) => e.tag === "svg");
  assert.equal(svgs.length, 1, "one chart");
  assert.ok(svgs[0].attrs.class.includes("types-radar"), "the damage radar");
  assert.equal(svgs[0].findAll((e) => (e.attrs?.class ?? "").includes("tlabel")).length, 17, "a vertex per type ('???' left out)");
  assert.ok(card.textContent.includes("Damage taken"), "its caption");
  assert.equal(card.findAll((e) => e.className === "viz battle stacked").length, 1, "stacked over the stage chart");
  assert.equal(card.findAll((e) => e.className.startsWith("stage-row")).length, 8);
  assert.ok(!card.textContent.includes("Analysis"), "no analysis");
  assert.deepEqual(rowLabelsOf(card), ["", "Stats"]);
  // own Pokemon in a trainer battle keep everything
  const own = monCard(snap.party[0], "#1", { snap, t, own: true, trainer: true, icons: () => null });
  assert.ok(own.findAll((e) => e.tag === "svg").length === 1 && own.textContent.includes("Analysis"));
});

test("damage radar: each type's factor on the log scale (x0 center … x4 outer ring), dots where it isn't x1", async () => {
  const { typeRadar } = await import("../resources/js/view.js");
  // (the example catalog's chart is partial: the pairs this test needs)
  const catalog = { ...snap.catalog, typeChart: [[13, 4, 0], [11, 5, 2], [11, 4, 2], [12, 5, 2], [12, 4, 2], [0, 5, 0.5]] };
  // Rock/Ground (Geodude): Water and Grass x4, Normal x1/2, Electric x0
  const chart = typeRadar({ types: [5, 4] }, catalog);
  const names = catalog.types.filter((_, k) => k !== 9);
  const pts = chart.findAll((e) => e.tag === "polygon")[0].attrs.points.split(" ").map((p) => p.split(",").map(Number));
  const r = (name) => Math.hypot(...pts[names.indexOf(name)]);
  assert.equal(r("Electric"), 0, "immune: the center");
  assert.ok(Math.abs(r("Water") - 88) < 0.2 && Math.abs(r("Grass") - 88) < 0.2, "x4: the outer ring");
  assert.ok(Math.abs(r("Psychic") - 88 * 3 / 5) < 0.2, "x1: the solid ring");
  assert.ok(r("Normal") < r("Psychic"), "a resistance: inside it");
  assert.equal(chart.findAll((e) => (e.attrs?.class ?? "").startsWith("mu-dot")).length,
    names.filter((n) => r(n) !== 88 * 3 / 5 && Math.abs(r(n) - 88 * 3 / 5) > 0.2).length, "a dot per factor other than x1");
});

test("Box list row: icon, species, types, level, IV grade, box number; a button", () => {
  const mon = snap.party[0];
  let opened = 0;
  const row = boxRow({ mon, box: 2, slot: 5, name: "PIDGEY", types: [0, 2], grade: "B+", level: mon.level },
    { snap, icons: () => null }, () => opened++);
  assert.equal(row.tag, "button");
  assert.deepEqual(row.children.map((c) => c.className), ["icon", "br-main", "br-lv num", "br-iv", "br-box num"]);
  assert.equal(row.children[3].textContent, "B+");
  assert.equal(row.children[4].textContent, "3", "box number, 1-based, no slot");
  assert.equal(row.findAll((e) => e.className.startsWith("type ")).length, 2, "both type badges");
  row.listeners.click[0]();
  assert.equal(opened, 1);
});

test("PC Pokemon card: stats computed (the game computes them on withdrawal), no Pending, no HP bar", () => {
  const { stats, hp, status, sleepTurns, ...boxMon } = snap.party[0];
  const card = monCard(boxMon, "1", { snap, t, own: true, box: true, icons: () => null });
  const rows = card.findAll((e) => e.tag === "tr").map((r) => r.children[0].textContent);
  assert.deepEqual(rows, ["", "IV", "EV", "Stats", "Next Lv."]);
  const statsRow = card.findAll((e) => e.tag === "tr").find((r) => r.children[0].textContent === "Stats");
  assert.deepEqual(statsRow.children.slice(1, 7).map((c) => Number(c.textContent)), Object.values(stats),
    "the same stats the game stored (this Pokemon has nothing pending)");
  assert.equal(card.findAll((e) => e.className === "gbar hp").length, 0, "no HP bar");
  assert.equal(card.findAll((e) => e.className === "gbar exp").length, 1, "EXP bar");
});

test("base stats (a setting): a Base row after EV (opponents: before Stats), their total aside", () => {
  const mon = snap.party[0], base = snap.catalog.species[String(mon.speciesId)].baseStats;
  const rowsOf = (card) => card.findAll((e) => e.tag === "tr").map((r) => r.children[0].textContent);
  assert.ok(!rowsOf(monCard(mon, "#1", { snap, t, own: true, icons: () => null })).includes("Base"), "off by default");
  const own = monCard(mon, "#1", { snap, t, own: true, baseStats: true, icons: () => null });
  assert.deepEqual(rowsOf(own).slice(0, 5), ["", "IV", "EV", "Base", "Stats"]);
  const row = own.findAll((e) => e.tag === "tr").find((r) => r.children[0].textContent === "Base");
  assert.deepEqual(row.children.slice(1, 7).map((c) => Number(c.textContent)), Object.values(base));
  assert.equal(Number(row.children[7].textContent), Object.values(base).reduce((a, v) => a + v, 0), "the total");
  const foe = monCard(snap.party[1], "#2", { snap, t, own: false, baseStats: true, icons: () => null });
  assert.deepEqual(rowsOf(foe).slice(-2), ["Base", "Stats"]);
});

test("HP bar: in the header of every card with HP; on the field the battle's HP", () => {
  const mon = snap.party[0];
  const hpOf = (card) => card.findAll((e) => e.className === "gbar hp")[0];
  const party = hpOf(monCard(mon, "#1", { snap, t, own: true, icons: () => null }));
  assert.ok(party, "party card has the HP bar");
  assert.equal(party.className, "gbar hp");
  assert.equal(party.findAll((e) => e.className === "gbar-text")[0].textContent, `${mon.hp.current}/${mon.hp.max}`,
    "numbers inside the bar");
  const foe = hpOf(monCard(snap.party[1], "#2", { snap, t, own: false, icons: () => null }));
  assert.ok(foe && foe.textContent.includes("/"), "opponent cards show the numbers too");
  const battle = { side: "player", slot: 1, hp: { current: 5, max: mon.hp.max },
    stats: { atk: 20, def: 18, spe: 22, spa: 16, spd: 14 }, stages: { atk: 2, def: -1, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 } };
  const live = hpOf(monCard(mon, "#1", { snap, t, own: true, battle, icons: () => null }));
  assert.equal(live.findAll((e) => e.className === "gbar-text")[0].textContent, `5/${mon.hp.max}`, "battle HP");
  const egg = monCard({ ...mon, isEgg: true }, "#1", { snap, t, own: true, icons: () => null });
  assert.equal(hpOf(egg), undefined, "no HP bar for eggs");
  // EXP bar right under it, own Pokemon only
  const head = monCard(mon, "#1", { snap, t, own: true, icons: () => null }).findAll((e) => e.tag === "header")[0];
  assert.deepEqual(head.children.slice(-2).map((e) => e.className), ["gbar hp", "gbar exp"]);
  assert.equal(head.children.at(-1).findAll((e) => e.className === "gbar-text")[0].textContent, "220/351");
  const foeHead = monCard(snap.party[1], "#2", { snap, t, own: false, icons: () => null }).findAll((e) => e.tag === "header")[0];
  assert.equal(foeHead.findAll((e) => e.className === "gbar exp").length, 0, "no EXP bar for opponents");
});

test("stage chart on the field replaces the Stage/Battle rows", () => {
  const mon = snap.party[0];
  const battle = { side: "player", slot: 1, hp: { current: 30, max: 35 },
    stats: { atk: 20, def: 18, spe: 22, spa: 16, spd: 14 }, stages: { atk: 2, def: -1, spe: 0, spa: 0, spd: 0, acc: -1, eva: 0 } };
  const card = monCard(mon, "#1", { snap, t, own: true, battle, icons: () => null });
  const labels = card.findAll((e) => e.tag === "tr").map((r) => r.children[0].textContent);
  assert.ok(!labels.includes("Stage") && !labels.includes("Battle"), "no Stage/Battle rows");
  const rows = card.findAll((e) => e.className.startsWith("stage-row") && !e.className.includes("status-row"));
  const text = (r, cls) => r.findAll((e) => e.className.split(" ")[0] === cls)[0].textContent;
  assert.deepEqual(rows.map((r) => text(r, "stage-label")), ["Atk", "Def", "Spe", "SpA", "SpD", "Acc", "Eva"],
    "Acc/Eva always shown");
  assert.equal(rows[0].className, "stage-row up");
  assert.equal(text(rows[0], "stage-value"), "40");
  assert.equal(rows[0].findAll((e) => e.className === "stage-mult").length, 0, "no multiplier");
  const num = (r) => r.findAll((e) => e.className.startsWith?.("stage-num"))[0];
  assert.deepEqual([num(rows[0]).className, num(rows[0]).textContent, num(rows[0]).style.cssText], ["stage-num right", "+2", "--n: 2"],
    "a bar to +2, its number at the end");
  assert.deepEqual([rows[1].className, text(rows[1], "stage-value")], ["stage-row down", "12"]);
  assert.deepEqual([num(rows[1]).className, num(rows[1]).textContent], ["stage-num left", "−1"]);
  assert.equal(rows[3].className, "stage-row neutral", "SpA at 0: dimmed, no bar");
  assert.equal(rows[3].findAll((e) => e.className.startsWith?.("stage-fill")).length, 0);
  assert.equal(text(rows[2], "stage-value"), "22");
  assert.equal(text(rows[5], "stage-value"), "75%", "Acc -1 vs no rival: 75% hit chance");
  assert.equal(text(rows[6], "stage-value"), "100%");
  assert.equal(rows[5].className, "stage-row down");
  // with a rival on the field: Acc = my acc - its eva; Eva = its acc - my eva
  const rival = { stages: { acc: 1, eva: 1 } };
  const vs = monCard(mon, "#1", { snap, t, own: true, battle, rival, icons: () => null })
    .findAll((e) => e.className.startsWith("stage-row") && !e.className.includes("status-row"));
  assert.equal(text(vs[5], "stage-value"), "60%", "acc -1 vs eva +1 = stage -2");
  assert.equal(text(vs[6], "stage-value"), "100%", "rival acc +1 vs my eva 0: capped at 100");
  // the chart sits in the same block as the radar (next to it, or under it)
  const viz = card.findAll((e) => e.className === "viz battle")[0];
  assert.ok(viz.findAll((e) => e.tag === "svg")[0].attrs.class.includes("compact"), "compact radar in battle");
  assert.deepEqual(viz.children.map((e) => e.className), ["radar-wrap", "stages"]);
  assert.equal(monCard(mon, "#1", { snap, t, own: true, icons: () => null })
    .findAll((e) => e.className.startsWith("stage-row")).length, 0, "not in battle: no chart");
});

test("Quick Analysis: the grade, the two stats, what its nature and its worst IV cost", () => {
  const mon = snap.party[0], rows = (m, s = snap) => { const dl = monCard(m, "#1", { snap: s, t, own: true, icons: () => null }).findAll((e) => e.className === "an-inner")[0].children[0];
    return Object.fromEntries(dl.findAll((e) => e.tag === "dt").map((d) => [d.textContent, dl.children[dl.children.indexOf(d) + 1].textContent])); };
  const j = judge(mon, snap.catalog, snap.game), r = rows(mon);
  assert.deepEqual(Object.keys(r), ["Grade", "Train", "Nature", "IVs"]);
  assert.ok(r.Grade.startsWith(`${j.tier}, better than ${Math.round(100 * j.grade.beats)}% of PIDGEOT`), r.Grade);
  assert.ok(r.Nature.startsWith("Docile has no effect: with "), r.Nature);
  assert.match(r.IVs, /^\w+ \d+ holds it back the most: with 31 it would be better than >?\d+%\.$/);
  // the best nature, the worst one; a perfect specimen
  assert.ok(rows({ ...mon, natureId: j.grade.bestNature }).Nature.includes("is its best nature"));
  const worst = [...Array(25).keys()].sort((a, b) => judge({ ...mon, natureId: a }, snap.catalog, snap.game).grade.beats - judge({ ...mon, natureId: b }, snap.catalog, snap.game).grade.beats)[0];
  assert.ok(rows({ ...mon, natureId: worst }).Nature.includes("is detrimental"));
  const best = rows({ ...mon, natureId: j.grade.bestNature, ivs: { hp: 31, atk: 31, def: 31, spe: 31, spa: 31, spd: 31 } });
  assert.deepEqual([best.Grade, best.IVs], ["S, better than >99% of PIDGEOT", "No IV holds it back."]);
  // more than one final form: the best one, unless another was chosen for this very Pokemon (the button beside its name)
  const two = { ...snap, catalog: { ...snap.catalog, species: { ...snap.catalog.species, 16: { ...snap.catalog.species[16], evolutions: [{ method: 4, param: 18, target: 18 }, { method: 4, param: 18, target: 20 }] },
    20: { ...snap.catalog.species[18], name: "OTHER", baseStats: { hp: 60, atk: 40, def: 60, spe: 60, spa: 130, spd: 60 }, evolutions: [] } } } };
  const first = judge(mon, two.catalog, two.game), other = first.others[0], nameOf = (x) => two.catalog.species[x.final].name;
  assert.ok(first.grade.beats >= other.grade.beats && rows(mon, two).Grade.endsWith(`of ${nameOf(first)}`));
  const asked = [], pick = (ctx) => monCard(mon, "#1", { snap: two, t, own: true, icons: () => null, ...ctx }).findAll((e) => e.className === "form-pick")[0];
  assert.equal(pick({ onForm: (m) => asked.push(m) }).textContent, "▾");
  const title = monCard(mon, "#1", { snap: two, t, own: true, icons: () => null, onForm() {} }).findAll((e) => e.className === "an-header")[0];
  assert.deepEqual(title.findAll((e) => e.attrs?.["data-species"] != null).map((e) => [e.textContent, e.attrs["data-species"]]), [[nameOf(first), first.final]], "the name itself: to the Atlas");
  pick({ onForm: (m) => asked.push(m) }).listeners.click[0]({ stopPropagation() {}, preventDefault() {} });
  assert.deepEqual(asked, [mon]);
  setForms({ [formKey(mon)]: other.final });
  const now = judge(mon, two.catalog, two.game);
  assert.deepEqual([now.final, now.tier, now.others.map((x) => x.final)], [other.final, other.grade.letter, [first.final]]);
  assert.ok(rows(mon, two).Grade.endsWith(`of ${nameOf(other)}`));
  assert.equal(judge({ ...mon, pid: mon.pid + 1 }, two.catalog, two.game).final, first.final, "another one of the species: its own best");
  setForms({ [formKey(mon)]: 999 });
  assert.equal(judge(mon, two.catalog, two.game).final, first.final, "not one of its forms any more: the best");
  setForms(null);
});

test("the middle of the IV radar: 30% of its circle, whatever is written there", () => {
  const mon = snap.party[0], j = judge(mon, snap.catalog, snap.game), pct = `${Math.round(100 * j.grade.beats)}%`;
  const lines = (center, extra = {}) => monCard(mon, "#1", { snap, t, own: true, icons: () => null, center, ...extra }).findAll((e) => (e.attrs?.class ?? "").startsWith("verdict"))[0].children
    .map((e) => [e.textContent, parseFloat(e.attrs.style.match(/font-size:([\d.]+)px/)[1])]);
  assert.deepEqual([lines("percent"), lines("grade"), lines("both")].map((x) => x.map((y) => y[0])), [[pct], [j.tier], [j.tier, pct]]);
  assert.ok(Math.abs(lines("percent")[0][1] * 0.602 * pct.length - 48) < 0.5, "as wide as 30% of 160");
  const low = ivRadar(mon.ivs, { verdict: "D+", center: ["8%"] }).findAll((e) => e.tag === "tspan" && e.textContent === "8%")[0];
  assert.match(low.attrs.style, /font-size:26\.6px/, "one digit: as big as two");
  assert.ok(lines("both").every(([text, size]) => size * 0.602 * text.length <= 48.5));
});

test("a nature's color: red the worst, yellow a neutral one, purple the best; the Atlas' order", () => {
  const mon = snap.party[0], j = judge(mon, snap.catalog, snap.game), low = j.ranks.indexOf(-1), top = j.grade.bestNature;
  const color = (natureId) => monCard({ ...mon, natureId }, "#1", { snap, t, own: true, icons: () => null }).findAll((e) => e.className === "nature")[0].children[0].style.cssText;
  assert.deepEqual([low, 0, top].map(color), ["color:hsl(0 72% 60%)", "color:hsl(55 72% 60%)", "color:var(--ideal)"]);
  const egg = monCard({ ...mon, natureId: 0, ivs: null, evs: null, isEgg: true, waiting: true }, "#1", { snap, t, own: true, icons: () => null });
  assert.equal(egg.findAll((e) => e.className === "nature")[0].children[0].style.cssText, "color:hsl(55 72% 60%)", "an egg not collected yet: no IVs, but its nature is known");
  assert.equal(natureStyle(undefined), null, "no order among them (Unown): no color");
});

test("the back's Analysis: grade and bars in sections; a trainer's Pokemon has none", () => {
  const back = (ctx) => monCard(snap.party[0], "#1", { snap, t, own: true, icons: () => null, onFlip() {}, ...ctx }).findAll((e) => e.className === "card-back")[0];
  const own = back({}), folds = own.findAll((e) => (e.className ?? "").startsWith("back-fold"));
  assert.deepEqual(folds.map((f) => [f.attrs["data-fold"], f.className]), [["grade", "back-fold"], ["hits", "back-fold"]], "closed at first");
  assert.equal(folds[0].findAll((e) => e.tag === "tr").length, 4, "stats, IV, weight, with 31");
  const legend = (c) => c.findAll((e) => e.className === "muted legend")[0].textContent;
  assert.deepEqual([legend(own), legend(back({ own: false }))], ["nowfully trained", "fully trained"], "a wild one: no EVs known");
  // what they mean: a tap, in the popup
  const said = [], about = back({ onAbout: (title, lines) => said.push([title, lines.filter(Boolean).map((x) => x.textContent ?? x).join(" ")]) });
  for (const b of about.findAll((e) => (e.className ?? "").startsWith("about"))) b.listeners.click[0]();
  assert.deepEqual(said.map((x) => x[0]), ["Weight", "With 31", "Hits", "Resists"]);
  assert.match(said[2][1], /^How hard it hits at Lv\.100, as PIDGEOT, .*With the EVs it has now: harder than \d+%\. ?With 252 EVs in .*: harder than \d+%\. ?Measured with /);
  assert.ok(!said[3][1].includes("Measured") && !/\{\w+\}|undefined|qa\./.test(JSON.stringify(said)));
  assert.deepEqual(own.findAll((e) => e.attrs?.["data-species"] != null).map((e) => [e.textContent, e.attrs["data-species"]]), [["PIDGEOT", 18]], "its final form's name: a way to the Atlas");
  assert.equal(back({ own: false, trainer: true }).findAll((e) => (e.className ?? "").startsWith("back-fold")).length, 0);
  folds[0].children[0].listeners.click[0]();
  assert.equal(back({}).findAll((e) => e.attrs?.["data-fold"] === "grade")[0].className, "back-fold open", "open on every card drawn after");
  back({}).findAll((e) => e.attrs?.["data-fold"] === "grade")[0].children[0].listeners.click[0]();
});

test("status badge: under the icon and under the stage chart", () => {
  const mon = { ...snap.party[0], status: "psn" };
  const badges = (card) => card.findAll((e) => e.className.startsWith("status ")).map((e) => [e.className, e.textContent]);
  const head = (card) => card.findAll((e) => e.className === "icon-col")[0];
  const plainCard = monCard(mon, "#1", { snap, t, own: true, icons: () => null });
  assert.deepEqual(badges(head(plainCard)), [["status status-psn", "PSN"]], "under the icon");
  assert.deepEqual(badges(monCard({ ...mon, status: "tox" }, "#1", { snap, t, own: true, icons: () => null })), [["status status-psn", "PSN"]],
    "bad poison shows as PSN");
  assert.deepEqual(badges(monCard({ ...mon, status: null }, "#1", { snap, t, own: true, icons: () => null })), [], "healthy: none");
  assert.deepEqual(badges(monCard({ ...mon, status: null, hp: { current: 0, max: 35 } }, "#1", { snap, t, own: true, icons: () => null })),
    [["status status-fnt", "FNT"]], "fainted");
  // on the field the battle copy wins, and the badge is also under the chart
  const battle = { side: "player", slot: 1, hp: { current: 30, max: 35 }, status: "par", sleepTurns: 0,
    stats: { atk: 20, def: 18, spe: 22, spa: 16, spd: 14 }, stages: { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 } };
  const card = monCard(mon, "#1", { snap, t, own: true, battle, icons: () => null });
  assert.deepEqual(badges(head(card)), [["status status-par", "PAR"]]);
  const slot = card.findAll((e) => e.className === "status-slot")[0];
  assert.deepEqual(badges(slot), [["status status-par", "PAR"]], "under the chart, centered on the zero line");
  const cured = monCard(mon, "#1", { snap, t, own: true, battle: { ...battle, status: null }, icons: () => null });
  assert.deepEqual(badges(cured), [], "on the field the battle copy wins, also when it says healthy");
  const healthy = monCard({ ...mon, status: null }, "#1", { snap, t, own: true, battle: { ...battle, status: null }, icons: () => null });
  assert.equal(healthy.findAll((e) => e.className === "status-slot").length, 1, "the status row is kept (same chart height)");
});

test("shiny: a blinking star right after the name", () => {
  const star = (m) => monCard(m, "#1", { snap, t, own: true, icons: () => null }).findAll((e) => e.className === "shiny");
  const mon = snap.party[0];
  // TID 12345 / SID 54321; PID halves chosen so the XOR is 3 (< 8)
  const otId = (54321 << 16 | 12345) >>> 0;
  const hi = 0x1234, lo = (12345 ^ 54321 ^ hi ^ 3);
  const pid = ((hi << 16) | lo) >>> 0;
  const s = star({ ...mon, pid, otId });
  assert.equal(s.length, 1);
  assert.equal(s[0].textContent, "★");
  const names = monCard({ ...mon, pid, otId }, "#1", { snap, t, own: true, icons: () => null }).findAll((e) => e.className === "name")[0];
  assert.deepEqual(names.children.slice(1, 3).map((e) => e.className.split(" ")[0]), ["gender", "shiny"],
    "after the name and its gender sign");
  assert.equal(star({ ...mon, pid: (pid ^ 8) >>> 0, otId }).length, 0, "XOR 11: not shiny");
  assert.equal(star({ ...mon, pid, otId, isEgg: true }).length, 1, "eggs too: known from the start");
});

test("analysis: collapsible, closed unless the shared state is open; the header toggles it", () => {
  let toggled = 0;
  const mk = (open) => monCard(snap.party[0], "#1", { snap, t, own: true, icons: () => null,
    analysisOpen: open, onToggleAnalysis: () => toggled++ }).findAll((e) => e.className.startsWith("analysis"))[0];
  const closed = mk(false);
  assert.equal(closed.className, "analysis");
  const btn = closed.children[0];
  assert.equal(btn.tag, "button");
  assert.equal(btn.attrs["aria-expanded"], "false");
  assert.ok(btn.textContent === "▸Quick Analysis (as PIDGEOT)", "the chevron first: " + btn.textContent);
  assert.ok(closed.children[1].textContent.includes("Grade"), "the body is there (height animated by CSS)");
  btn.listeners.click[0]();
  assert.equal(toggled, 1);
  const open = mk(true);
  assert.equal(open.className, "analysis open");
  assert.equal(open.children[0].attrs["aria-expanded"], "true");
});

test("card tinted with its first type (eggs too); unknown species untinted", () => {
  const card = monCard(snap.party[0], "#1", { snap, t, own: true, icons: () => null });
  assert.equal(card.className, "card type-normal", "Pidgey: Normal/Flying -> Normal");
  assert.equal(monCard({ ...snap.party[0], isEgg: true }, "#1", { snap, t, own: true, icons: () => null }).className, "card type-normal");
  assert.equal(monCard({ ...snap.party[0], speciesId: 9999 }, "#1", { snap, t, own: true, icons: () => null }).className, "card");
});

test("header: National Dex number under the icon (status under it), gender right after the name", () => {
  const card = (m) => monCard(m, "#1", { snap, t, own: true, icons: () => null });
  const mon = { ...snap.party[0], status: "par" };
  const col = card(mon).findAll((e) => e.className === "icon-col")[0];
  assert.deepEqual(col.children.map((e) => e.className.split(" ")[0]), ["icon", "dex", "head-status"]);
  assert.equal(col.children[2].children[0].className, "status status-par");
  assert.equal(col.children[1].textContent, "#016", "Pidgey, as in the game");
  // healthy: the badge's room is still there (no jump when a status appears)
  const healthy = card({ ...mon, status: null }).findAll((e) => e.className === "head-status")[0];
  assert.equal(healthy.children.length, 0);
  const name = (m) => card(m).findAll((e) => e.className === "name")[0];
  // Pidgey's ratio is 127: low byte < 127 = female
  const female = name({ ...mon, pid: 0x12345600 }).children[1];
  assert.deepEqual([female.className, female.textContent], ["gender female", "♀"]);
  const male = name({ ...mon, pid: 0x123456ff }).children[1];
  assert.deepEqual([male.className, male.textContent], ["gender male", "♂"]);
  assert.equal(name({ ...mon, isEgg: true }).findAll((e) => e.className.startsWith("gender")).length, 1, "eggs too");
  assert.equal(card({ ...mon, isEgg: true }).findAll((e) => e.className === "dex").length, 1, "eggs too");
});

test("held item: 'Item: NAME' under the bars and the game's mark over the icon; nothing without one", () => {
  const mon = { ...snap.party[1], heldItemId: 13 };
  const isnap = { ...snap, catalog: { ...snap.catalog, items: { 13: "POTION" } } };
  const icons = (id) => (id === "item" ? "data:mark" : "data:mon");
  for (const own of [true, false]) {
    const head = monCard(mon, "#2", { snap: isnap, t, own, icons }).findAll((e) => e.tag === "header")[0];
    const line = head.children.at(-1);
    assert.equal(line.className, "nature held-item", "the header's last line");
    assert.equal(line.textContent, "Item: POTION");
    assert.equal(line.children[0].tag, "strong", "label styled like a nature's name");
    assert.equal(line.findAll((e) => e.className === "nature-eff")[0].textContent, "POTION", "item styled like its effect");
    const box = head.findAll((e) => e.className === "icon has-mark")[0];
    assert.deepEqual(box.children.map((c) => [c.className, c.attrs.src]), [["icon-img", "data:mon"], ["held-mark", "data:mark"]]);
  }
  const none = monCard({ ...mon, heldItemId: 0 }, "#2", { snap: isnap, t, own: false, icons });
  assert.equal(none.findAll((e) => e.className === "nature held-item").length, 0, "no item: no line");
  assert.equal(none.findAll((e) => e.className === "held-mark").length, 0, "no item: no mark");
  assert.equal(monCard({ ...mon, isEgg: true }, "#2", { snap: isnap, t, own: true, icons })
    .findAll((e) => e.className === "held-mark").length, 0, "eggs: none");
  // battle tile and PC row show the mark too; the tile the line as well
  const tile = battleTile(mon, { snap: isnap, t, own: false, battle: { side: "opponent", slot: 2, hp: mon.hp, stats: mon.stats,
    stages: { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 } }, icons });
  assert.equal(tile.findAll((e) => e.className === "held-mark").length, 1);
  assert.equal(tile.findAll((e) => e.className === "nature held-item")[0]?.textContent, "Item: POTION");
  // the mark still loading: the plain icon
  const loading = monCard(mon, "#2", { snap: isnap, t, own: true, icons: (id) => (id === "item" ? null : "data:mon") });
  assert.equal(loading.findAll((e) => e.className === "held-mark").length, 0);
});

test("own Pokemon: a tap cycles the IV radar, the EV histogram (highest value = tallest column), the damage radar; each with its caption", () => {
  const mon = { ...snap.party[0], evs: { hp: 0, atk: 10, def: 0, spe: 40, spa: 0, spd: 0 } };
  let taps = 0;
  const chart = (state, states = [0, 1, 2]) => ({ group: "party", state, states, onNext: () => taps++ });
  const card = monCard(mon, "#1", { snap, t, own: true, icons: () => null, chart: chart(0) });
  const wrap = card.findAll((e) => (e.className ?? "").startsWith("radar-wrap"))[0];
  assert.equal(wrap.className, "radar-wrap swap");
  assert.equal(card.attrs["data-chart"], "party");
  const svgClasses = wrap.children.filter((c) => c.tag === "svg").map((c) => c.attrs.class.split(" ").slice(0, 2).join(" "));
  assert.deepEqual(svgClasses, ["radar", "radar ev-hist", "radar types-radar"], "the three charts stacked");
  const hist = wrap.children.find((c) => (c.attrs?.class ?? "").includes("ev-hist"));
  const cols = hist.findAll((e) => (e.attrs?.class ?? "").startsWith("col"));
  assert.equal(cols.length, 2, "a column per stat above 0");
  const [atk, spe] = cols.map((c) => c.attrs.height);
  assert.ok(Math.abs(atk - spe / 4) < 0.1, "Atk 10, Spe 40: Spe the tallest, Atk a quarter of it");
  const totals = wrap.children.filter((c) => (c.className ?? "").startsWith("chart-total")).map((c) => c.textContent);
  const ivSum = Object.values(mon.ivs).reduce((a, v) => a + v, 0);
  assert.deepEqual(totals, [`${ivSum} / 186 IVs`, "50 / 510 EVs", "Damage taken"]);
  wrap.listeners.click[0]();
  assert.equal(taps, 1);
  const cls = (state) => monCard(mon, "#1", { snap, t, own: true, icons: () => null, chart: chart(state) }).className.split(" ");
  assert.ok(cls(1).includes("evs-shown") && !cls(1).includes("mu-shown"));
  assert.ok(cls(2).includes("mu-shown") && !cls(2).includes("evs-shown"));
  // a wild one: the IV radar and the damage radar only
  const wild = monCard(mon, "#1", { snap, t, own: false, icons: () => null, chart: { ...chart(0), group: "wild", states: [0, 2] } });
  const wildWrap = wild.findAll((e) => (e.className ?? "").startsWith("radar-wrap"))[0];
  assert.deepEqual(wildWrap.children.filter((c) => c.tag === "svg").map((c) => c.attrs.class.split(" ").slice(0, 2).join(" ")),
    ["radar", "radar types-radar"]);
  const foe = monCard(mon, "#1", { snap, t, own: false, icons: () => null });
  assert.equal(foe.findAll((e) => (e.className ?? "") === "radar-wrap").length, 1, "no swap where it isn't asked");
});

test("Battle screen, singles: four chart states; the strip shows the EVs, the IVs in states 1 and 3", () => {
  const mon = snap.party[0];
  const field = { side: "player", position: 0, slot: 1, hp: mon.hp, stats: mon.stats,
    stages: { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 }, status: null };
  const card = (state) => battleCard(mon, { snap, t, own: true, battle: field, icons: () => null,
    chart: { group: "battle", state, states: [0, 1, 2, 3], onNext() {} } }, () => {});
  assert.equal(card(0).findAll((e) => e.className === "strip-swap").length, 1, "the strip: EVs and IVs stacked");
  const classes = [0, 1, 2, 3].map((s) => card(s).className.split(" ").filter((c) => ["evs-shown", "mu-shown", "strip-ivs"].includes(c)));
  assert.deepEqual(classes, [[], ["evs-shown", "strip-ivs"], ["mu-shown"], ["mu-shown", "strip-ivs"]]);
});

test("no room for the radar: hidden, the IV row shows the tiers and the verdict (always rendered, shown by CSS)", () => {
  const mon = snap.party[0];
  const card = monCard(mon, "#1", { snap, t, own: true, icons: () => null, radarHidden: true });
  assert.ok(card.className.split(" ").includes("no-radar"));
  const iv = card.findAll((e) => e.tag === "tr").find((r) => r.children[0].textContent === "IV");
  const tiers = iv.findAll((e) => e.className.startsWith("iv-tier"));
  assert.equal(tiers.length, 7, "6 stats + the verdict");
  assert.equal(iv.children[1].children[0].textContent, String(mon.ivs.hp), "the value stays");
  assert.match(tiers[0].className, /^iv-tier tier tier-/);
  const verdict = card.findAll((e) => (e.attrs.class ?? "").startsWith("verdict"))[0].textContent;
  assert.equal(tiers[6].textContent, verdict, "the radar's verdict under the total");
  assert.ok(!monCard(mon, "#1", { snap, t, own: true, icons: () => null }).className.includes("no-radar"));
  // a trainer's Pokemon: the radar without values hides too; no IV row to fall back on
  const tr = monCard(snap.party[1], "#2", { snap, t, own: false, trainer: true, radarHidden: true, icons: () => null });
  assert.ok(tr.className.includes("no-radar"));
  assert.equal(tr.findAll((e) => (e.className ?? "").startsWith("iv-tier")).length, 0);
});

test("Battle screen tile: the essentials, a button that opens the card", () => {
  const mon = snap.party[0];
  const field = { side: "player", position: 0, slot: 1, hp: { current: 0, max: mon.hp.max }, stats: mon.stats,
    stages: { atk: 1, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 }, status: null };
  let opened = 0;
  const own = battleTile(mon, { snap, t, own: true, battle: field, icons: () => null }, () => opened++);
  assert.equal(own.attrs.role, "button", "acts as a button (a real one can't hold the turn arrow)");
  const text = own.textContent;
  for (const want of ["PIDGEY", "Lv.13", "220/351", `0/${mon.hp.max}`, "Atk", "FNT"]) {
    assert.ok(text.includes(want), `missing "${want}" in: ${text}`);
  }
  assert.ok(!text.includes("Docile"), "no nature in a tile (its stats already show it)");
  assert.ok(own.findAll((e) => e.className === "stages").length === 1, "stage chart");
  assert.ok(own.findAll((e) => e.className.startsWith("gbar ")).length === 2, "HP and EXP bars");
  assert.ok(!text.includes("EV "), "no EV yield on your own");
  const evSum = Object.values(mon.evs).reduce((a, v) => a + v, 0);
  const ivSum = Object.values(mon.ivs).reduce((a, v) => a + v, 0);
  assert.deepEqual(own.findAll((e) => e.className === "ev-caption muted").map((e) => e.textContent), [`${ivSum} / 186 IVs`, `${evSum} / 510 EVs`, "Damage taken"],
    "three small tables under the stages");
  const ownFoot = own.children.at(-1);
  assert.equal(ownFoot.className, "bt-yield", "your own: the footer with the ability");
  assert.deepEqual(ownFoot.children.map((c) => c.className), ["bt-ability"], "its name only");
  assert.ok(own.className.includes("fainted"));
  own.listeners.click[0]();
  assert.equal(opened, 1);
  // the opponent: EV yield, no EXP; IV verdict only if wild
  const foeField = { ...field, side: "opponent", hp: mon.hp };
  const wild = battleTile(mon, { snap, t, own: false, battle: foeField, icons: () => null });
  const foot = wild.children.at(-1);
  assert.equal(foot.className, "bt-yield", "a footer");
  assert.deepEqual(foot.children.map((c) => c.className), ["bt-ability", "bt-ev"], "the ability left, the EV yield right");
  assert.equal(foot.children[1].children[0].textContent, "EV yield", "labeled in a tile too");
  assert.ok(!wild.textContent.includes("220/351"), "no EXP");
  assert.equal(wild.findAll((e) => e.className === "bt-iv").length, 0, "no IV grade in a tile (the full card has it)");
});

test("Battle screen, singles: a stripped-down card (header, radar + stage chart, EV yield), a button", () => {
  const mon = snap.party[0];
  const field = { side: "player", position: 0, slot: 1, hp: mon.hp, stats: mon.stats,
    stages: { atk: 1, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 }, status: null };
  let opened = 0;
  const own = battleCard(mon, { snap, t, own: true, battle: field, icons: () => null }, () => opened++);
  assert.equal(own.attrs.role, "button", "acts as a button (a real one can't hold the turn arrow)");
  assert.equal(String(own.attrs.tabindex), "0");
  assert.ok(own.className.startsWith("card bcard"));
  assert.deepEqual(own.children.map((c) => c.className), ["card-head", "bc-body", "bt-yield"], "no table, no analysis");
  assert.deepEqual(own.children[1].children.map((c) => c.className), ["viz battle"], "no turn handler: no back");
  assert.deepEqual(own.children[2].children.map((c) => c.className), ["bt-ability"], "your own: the ability's name only");
  assert.ok(own.textContent.includes("220/351"), "the card's EXP bar");
  assert.equal(own.findAll((e) => e.className === "iv-fallback").length, 1, "the verdict, shown when the radar has no room");
  own.listeners.click[0]();
  assert.equal(opened, 1);
  const foe = battleCard(mon, { snap, t, own: false, trainer: true, battle: { ...field, side: "opponent" },
    foeOf: { kind: "trainer", trainer: null }, icons: () => null });
  assert.deepEqual(foe.children.map((c) => c.className), ["card-head", "bc-body", "bt-yield"], "trainer: the radar without values; a footer");
  assert.deepEqual(foe.children[2].children.map((c) => c.className), ["bt-ability", "bt-ev"], "one line: the ability left, the EV yield right");
  const [abl, ev] = foe.children[2].children;
  assert.deepEqual(abl.children.map((c) => c.className), ["bt-label muted", ""], "a small label above the value");
  assert.equal(abl.children[0].textContent, "Ability");
  assert.equal(ev.children[0].textContent, "EV yield", "no 'on KO'");
  assert.ok(ev.children[1].textContent.startsWith("+"));
  assert.ok(battleCard(mon, { snap, t, own: true, battle: field, radarHidden: true }).className.includes("no-radar"));
  // its back: the moves only; the arrow in the footer's middle; tapping it turns, it doesn't open
  let flips = 0;
  const turnable = battleCard(mon, { snap, t, own: false, battle: { ...field, side: "opponent" }, icons: () => null,
    onFlip: () => flips++, flipGroup: "battle" }, () => opened++);
  assert.equal(turnable.attrs["data-flip"], "battle");
  const back = turnable.children[1].children[1];
  assert.equal(back.className, "bc-back");
  assert.deepEqual(back.children.map((c) => c.className), ["moves"], "only the moves table");
  const foot = turnable.children[2].children;
  assert.deepEqual(foot.map((c) => c.className), ["bt-ability", "flip-btn", "bt-ev"], "ability | arrow | EV yield");
  foot[1].listeners.click[0]();
  turnable.listeners.click[0]({ target: { closest: (sel) => (sel.split(", ").includes(".flip-btn") ? foot[1] : null) } });
  assert.deepEqual([flips, opened], [1, 1], "the arrow turns the card; the card doesn't open");
  const ownTurnable = battleCard(mon, { snap, t, own: true, battle: field, icons: () => null, onFlip() {}, flipped: true });
  assert.ok(ownTurnable.className.includes("flipped"));
  assert.deepEqual(ownTurnable.children[2].children.map((c) => c.className), ["bt-ability", "flip-btn", ""],
    "your own (no EV yield): an empty cell keeps the arrow in the middle");
});

test("a Pokemon failing the checksum: the game's '?' icon (species 0) and a message in the card", () => {
  const asked = [];
  const card = monCard({ slot: 2, invalid: true }, "#2", { snap, t, own: true, icons: (id) => { asked.push(id); return "q.png"; } });
  assert.ok(card.className.includes("invalid"));
  assert.deepEqual(asked, [0]);
  const text = (e) => [e.textContent ?? "", ...(e.children ?? []).map(text)].join(" ");
  assert.ok(text(card).includes("Unreadable data"));
});

test("card back: moves (type, category by type, power, accuracy, PP colored like the game) and origin; the flip button", () => {
  const mon = snap.party[0]; // PIDGEY: Tackle, Sand-Attack, Gust 33/35, Quick Attack
  let flips = 0;
  const card = monCard(mon, "#1", { snap, t, own: true, icons: () => null, onFlip: () => flips++ });
  const back = card.findAll((e) => e.className === "card-back")[0];
  assert.ok(back, "the back is drawn with the card (turned by CSS)");
  assert.ok(!card.className.includes("flipped"), "front first");
  const rows = back.findAll((e) => e.className === "moves")[0].findAll((e) => e.tag === "tr").slice(1).map((r) => r.children.map((c) => c.textContent));
  assert.deepEqual(rows, [
    ["Normal", "TACKLE", "Atk", "35", "95", "35/35"],
    ["Ground", "SAND-ATTACK", "", "", "100", "15/15"],
    ["Flying", "GUST", "Atk", "40", "100", "33/35"],
    ["Normal", "QUICK ATTACK", "Atk", "40", "100", "30/30"]]);
  const text = back.textContent;
  for (const want of ["Moves", "Details", "RED", "ID ", "ROUTE 1, Lv. 3", "FireRed", "1,059,860 EXP to Lv.100",
    "Levels up faster than average until Lv.45, a bit slower after."])
    assert.ok(text.includes(want), want);
  assert.ok(text.indexOf("Details") < text.indexOf("Moves"), "Details first");
  // a kept catalog without the EXP totals: the name alone
  const noMax = monCard(mon, "#1", { snap: { ...snap, catalog: { ...snap.catalog, expMax: undefined } }, t, own: true,
    icons: () => null, onFlip() {} }).findAll((e) => e.className === "card-back")[0].textContent;
  assert.ok(noMax.includes("Medium Slow") && !noMax.includes("EXP to") && noMax.includes("until Lv.45"));
  assert.equal(card.attrs["data-flip"], undefined, "no group given");
  assert.equal(monCard(mon, "#1", { snap, t, own: true, icons: () => null, onFlip() {}, flipGroup: "pc" }).attrs["data-flip"], "pc",
    "its view's group (each view turns its own cards)");
  // PP: half, a quarter, none (FRLG's summary colors)
  const ppClass = (pp) => monCard({ ...mon, moves: [{ id: 33, pp, ppMax: 35 }] }, "#1", { snap, t, own: true, icons: () => null, onFlip() {} })
    .findAll((e) => (e.className ?? "").startsWith("num pp-") || e.className === "num")
    .find((e) => e.textContent === `${pp}/35`).className;
  assert.deepEqual([ppClass(35), ppClass(17), ppClass(8), ppClass(0)], ["num", "num pp-half", "num pp-low", "num pp-out"]);
  const ppAt = (pp, ppMax) => monCard({ ...mon, moves: [{ id: 33, pp, ppMax }] }, "#1", { snap, t, own: true, icons: () => null, onFlip() {} })
    .findAll((e) => e.textContent === `${pp}/${ppMax}` && e.tag === "td")[0].className;
  assert.deepEqual([ppAt(10, 40), ppAt(20, 40), ppAt(21, 40)], ["num pp-low", "num pp-half", "num"], "a quarter, a half: included");
  // Hidden Power: its type and power from the IVs (the ROM says Normal, 1)
  const hpCat = { ...snap.catalog, moves: { ...snap.catalog.moves, 237: { name: "HIDDEN POWER", type: 0, power: 1, accuracy: 100, pp: 15 } } };
  const hpRow = monCard({ ...mon, moves: [{ id: 237, pp: 15, ppMax: 15 }] }, "#1", { snap: { ...snap, catalog: hpCat }, t, own: true,
    icons: () => null, onFlip() {} }).findAll((e) => e.className === "moves")[0].findAll((e) => e.tag === "tr")[1];
  const hp = hiddenPower(mon.ivs);
  assert.deepEqual(hpRow.children.slice(0, 4).map((c) => c.textContent),
    [snap.catalog.types[hp.typeId], "HIDDEN POWER", isSpecialType(hp.typeId, snap.game.rules) ? "SpA" : "Atk", String(hp.power)]);
  // hatched: the place it hatched
  // the day it was met, on its own line in the place's cell (only where the game stores it)
  const dates = (o) => monCard({ ...mon, origin: { ...mon.origin, ...o } }, "#1", { snap, t, own: true, icons: () => null, onFlip() {} })
    .findAll((e) => e.className.includes("met-date"));
  assert.equal(dates({}).length, 0);
  assert.equal(dates({ metDate: null }).length, 0);
  assert.equal(dates({ metDate: "2026-12-04" })[0].textContent, "4 Dec 2026");
  const hatched = monCard({ ...mon, origin: { ...mon.origin, metLevel: 0 } }, "#1", { snap, t, own: true, icons: () => null, onFlip() {} });
  assert.ok(hatched.textContent.includes("ROUTE 1, hatched"));
  // the flip button: the shared state's toggle; a card drawn while flipped shows its back
  const btn = card.findAll((e) => e.className === "flip-btn")[0];
  btn.listeners.click[0]();
  assert.equal(flips, 1);
  assert.ok(monCard(mon, "#1", { snap, t, own: true, icons: () => null, onFlip() {}, flipped: true }).className.includes("flipped"));
  assert.equal(monCard(mon, "#1", { snap, t, own: true, icons: () => null }).findAll((e) => e.className === "card-back").length, 0,
    "no flip handler: no back (e.g. a card nobody can turn)");
});

test("Details by owner: friendship (with what it means), a wild one's Growth only, a trainer's none; Return / Frustration's power", () => {
  const mon = { ...snap.party[0], friendship: 200 }; // PIDGEY
  const back = (m, ctx = {}, s = snap) => monCard(m, "#1", { snap: s, t, own: true, icons: () => null, onFlip() {}, ...ctx })
    .findAll((e) => e.className === "card-back")[0].textContent;
  assert.ok(back(mon).includes("Friendship200 / 255"), "the number");
  assert.ok(!back(mon).includes("Evolves"), "no friendship evolution: the number alone");
  const foe = back(mon, { own: false }).split("Moves")[0];
  for (const gone of ["OT", "Met", "Ball", "Game", "Friendship"]) assert.ok(!foe.includes(gone), `an opponent: no ${gone}`);
  assert.ok(foe.includes("Details") && foe.includes("Growth"), "a wild one: Growth");
  const trainers = back(mon, { own: false, trainer: true });
  assert.ok(!trainers.includes("Details") && !trainers.includes("Growth") && trainers.includes("Moves"), "a trainer's: the moves alone");
  // a friendship evolution (method 1), then "day"/"night" ones (2, 3) as the game means them
  const evo = (evolutions, timeEvolutions) => ({ ...snap, game: { ...snap.game, rules: { ...snap.game.rules, timeEvolutions } },
    catalog: { ...snap.catalog, species: { ...snap.catalog.species, 16: { ...snap.catalog.species[16], evolutions } } } });
  assert.ok(back(mon, {}, evo([{ method: 1, param: 0, target: 17 }], null)).includes("Evolves on level up from 220: 20 to go"));
  assert.ok(back({ ...mon, friendship: 230 }, {}, evo([{ method: 1, param: 0, target: 17 }], null)).includes("Evolves at its next level up"));
  const eevee = [{ method: 2, param: 0, target: 17 }, { method: 3, param: 0, target: 18 }];
  assert.ok(back({ ...mon, friendship: 230 }, {}, evo(eevee, "location"))
    .includes("Evolves at its next level up: PIDGEOTTO outdoors, PIDGEOT indoors"));
  assert.ok(!back(mon, {}, evo(eevee, "none")).includes("Evolves"), "no clock: those never happen");
  // an egg: no friendship (that byte is its cycles), not met yet
  const egg = back({ ...mon, isEgg: true, friendship: 5 });
  assert.ok(!egg.includes("Friendship") && egg.includes("Not hatched yet"));
  // Return: 10 x 200 / 25 = 80; Frustration: 10 x 55 / 25 = 22
  const cat = { ...snap.catalog, moves: { ...snap.catalog.moves, 216: { name: "RETURN", type: 0, power: 1, accuracy: 100, pp: 20 },
    218: { name: "FRUSTRATION", type: 0, power: 1, accuracy: 100, pp: 20 } } };
  const rows = monCard({ ...mon, moves: [{ id: 216, pp: 20, ppMax: 20 }, { id: 218, pp: 20, ppMax: 20 }] }, "#1",
    { snap: { ...snap, catalog: cat }, t, own: true, icons: () => null, onFlip() {} })
    .findAll((e) => e.className === "moves")[0].findAll((e) => e.tag === "tr").slice(1);
  assert.deepEqual(rows.map((r) => r.children[3].textContent), ["80", "22"]);
});

test("egg card: everything known, the hatch bar in place of the EXP bar; the waiting egg: IVs unknown", () => {
  const egg = { ...snap.party[0], isEgg: true, friendship: 10 }; // PIDGEY egg: 15 cycles
  const s = { ...snap, eggSteps: 55 };
  const card = monCard(egg, "#1", { snap: s, t, own: true, icons: () => null, onFlip() {} });
  const bars = card.findAll((e) => e.tag === "header")[0].findAll((e) => (e.className ?? "").startsWith("gbar "));
  assert.deepEqual(bars.map((b) => b.className), ["gbar hatch"], "no HP bar, no EXP bar: the hatch bar");
  assert.equal(bars[0].findAll((e) => e.className === "gbar-text")[0].textContent, `${(200 + 10 * 256).toLocaleString("en-US")} steps`);
  const rows = card.findAll((e) => e.tag === "th").map((e) => e.textContent);
  assert.ok(rows.includes("IV") && !rows.includes("EV") && !rows.includes("Pending"), "IVs, no EVs (all 0) and no Pending");
  assert.ok(card.findAll((e) => e.className.startsWith?.("analysis")).length === 1, "the analysis too");
  // waiting at the Day Care: one side (no turn), Details (with the steps and the ability) then the moves; no charts
  const waiting = { ...egg, ivs: null, waiting: true, stats: undefined, hp: undefined };
  const w = monCard(waiting, "", { snap: s, t, own: true, box: true, icons: () => null, onFlip() {} });
  assert.equal(w.findAll((e) => e.className === "flip-btn").length, 0, "nothing to turn");
  assert.equal(w.findAll((e) => (e.className ?? "").startsWith("radar-wrap")).length, 0, "no chart");
  assert.equal(w.findAll((e) => (e.className ?? "").startsWith("gbar ")).length, 0, "no bar: the steps are in the Details");
  const text = w.textContent;
  assert.ok(!text.includes("Hidden Power"));
  for (const want of ["Details", "Not hatched yet", `Hatch~${(255 - 55 + 10 * 256).toLocaleString("en-US")} steps once collected`,
    "Ability", "Moves", "(if collected now)"]) assert.ok(text.includes(want), want);
  assert.ok(text.indexOf("Details") < text.indexOf("Moves"));
});

test("card back on the field (singles): STAB x type chart against the rival", () => {
  const [mon, rivalMon] = snap.party; // PIDGEY (Normal/Flying) vs RATTATA (Normal)
  const battle = { side: "player", slot: mon.slot, moves: mon.moves, hp: mon.hp, stats: mon.stats,
    stages: { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 } };
  const rival = { ...battle, slot: rivalMon.slot };
  const chart = [[0, 5, 0.5], [2, 6, 2], [0, 7, 0]];
  const s2 = { ...snap, catalog: { ...snap.catalog, typeChart: chart } };
  const card = monCard(mon, "#1", { snap: s2, t, own: true, battle, rival, icons: () => null, onFlip() {} });
  const last = (r) => r.children.at(-1);
  const body = card.findAll((e) => e.className === "moves")[0].findAll((e) => e.tag === "tr");
  assert.equal(last(body[0]).className, "num vs", "the column, headed by the rival's icon (singles too)");
  assert.deepEqual(body.slice(1).map((r) => [last(r).textContent, last(r).className]),
    [["1.5", "num factor tier tier-Bm"], ["", ""], ["1.5", "num factor tier tier-Bm"], ["1.5", "num factor tier tier-Bm"]], "STAB on Normal and Flying moves, Sand-Attack: no damage");
  // against a Ghost: Normal moves x0 (the chart), Flying x1.5
  const ghost = { ...s2, party: [mon, { ...rivalMon, speciesId: 16 }],
    catalog: { ...s2.catalog, species: { ...s2.catalog.species, 16: { ...s2.catalog.species[16], types: [7] } } } };
  const vsGhost = monCard({ ...mon, speciesId: 19 }, "#1", { snap: ghost, t, own: true, battle, rival, icons: () => null, onFlip() {} })
    .findAll((e) => e.className === "moves")[0].findAll((e) => e.tag === "tr").slice(1).map((r) => last(r).textContent);
  assert.equal(vsGhost[0], "0");
  // Vine Whip (Grass, STAB) on a Grass/Poison: 1.5 x 1/2 x 1/2 = 3/8
  const grassy = { ...s2, party: [mon, { ...rivalMon, speciesId: 16 }], catalog: { ...s2.catalog,
    typeChart: [[12, 12, 0.5], [12, 3, 0.5]],
    moves: { ...s2.catalog.moves, 22: { name: "VINE WHIP", type: 12, power: 35, accuracy: 100, pp: 10 } },
    species: { ...s2.catalog.species, 16: { ...s2.catalog.species[16], types: [12, 3] } } } };
  const vine = monCard({ ...mon, speciesId: 16 }, "#1", { snap: grassy, t, own: true,
    battle: { ...battle, moves: [{ id: 22, pp: 10, ppMax: 10 }] }, rival, icons: () => null, onFlip() {} })
    .findAll((e) => e.className === "moves")[0].findAll((e) => e.tag === "tr")[1];
  assert.deepEqual([last(vine).textContent, last(vine).className], [".375", "num factor tier tier-Dm"]);
  // the field's moves (gBattleMons) over the party's: e.g. after Mimic
  const mimic = monCard(mon, "#1", { snap: s2, t, own: true, battle: { ...battle, moves: [{ id: 39, pp: 5, ppMax: 5 }] }, rival,
    icons: () => null, onFlip() {} }).findAll((e) => e.className === "move-name").map((e) => e.textContent);
  assert.deepEqual(mimic, ["TAIL WHIP"]);
  // doubles: one column per Pokemon of the other side on the field, its icon on top, in the order given
  const two = [{ side: "player", slot: rivalMon.slot }, { side: "player", slot: mon.slot }];
  const dbl = monCard(mon, "#1", { snap: s2, t, own: true, battle, targets: two, icons: (id, centered) => `icon-${id}-${centered}`, onFlip() {} })
    .findAll((e) => e.className === "moves")[0].findAll((e) => e.tag === "tr");
  assert.deepEqual(dbl[0].findAll((e) => e.tag === "img").map((i) => i.attrs.src), [`icon-${rivalMon.speciesId}-true`, `icon-${mon.speciesId}-true`]);
  assert.deepEqual(dbl[1].children.slice(-2).map((c) => c.textContent), ["1.5", "1.5"], "Tackle: STAB on both");
  assert.equal(dbl[2].children.length, 8, "Sand-Attack: two empty cells");
  // out of battle: no such column
  const plain = monCard(mon, "#1", { snap: s2, t, own: true, icons: () => null, onFlip() {} });
  assert.equal(plain.findAll((e) => e.className === "moves")[0].findAll((e) => e.tag === "tr")[0].children.length, 6);
});

test("Battle screen tile (doubles): its back = the moves behind the stage chart; the arrow in its corner turns it, the tile doesn't open", () => {
  const mon = snap.party[0];
  const field = { side: "player", position: 0, slot: 1, hp: mon.hp, stats: mon.stats,
    stages: { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 }, status: null };
  let flips = 0, opened = 0;
  const tile = battleTile(mon, { snap, t, own: true, battle: field, icons: () => null, onFlip: () => flips++,
    flipGroup: "b-player1", flipped: true }, () => opened++);
  assert.ok(tile.className.includes("flipped"));
  assert.equal(tile.attrs["data-flip"], "b-player1");
  const turn = tile.findAll((e) => e.className === "bt-turn")[0];
  assert.deepEqual(turn.children.map((c) => c.className), ["bt-front", "bt-back"]);
  assert.deepEqual(turn.children[0].children.map((c) => c.className), ["gbar exp", "stages"],
    "your own: the EXP bar turns away with the stage chart (the header keeps name, level and HP)");
  assert.equal(tile.findAll((e) => e.className === "bt-bars")[0].children.length, 1, "only the HP bar stays");
  const holding = battleTile({ ...mon, heldItemId: 13 }, { snap, t, own: true, battle: field, icons: () => null, onFlip() {} }).findAll((e) => e.className === "bt-front")[0];
  assert.deepEqual(holding.children.map((c) => c.className), ["gbar exp", "nature held-item", "stages"], "the item under the EXP bar, turning away with it");
  const table = turn.children[1].children[0];
  assert.equal(table.className, "moves compact");
  // per move: its name, the labels, the values (one table: the columns line up)
  const trs = table.findAll((e) => e.tag === "tr");
  assert.deepEqual(trs.slice(0, 3).map((r) => r.className), ["mv-name", "mv-labels", "mv-values"]);
  assert.equal(trs.length, 3 * mon.moves.length);
  assert.ok(trs[0].textContent.includes("TACKLE"));
  assert.deepEqual(trs[1].children.map((c) => c.textContent), ["Cat", "Pow", "Acc", "PP"]);
  assert.deepEqual(trs[2].children.map((c) => c.textContent), ["Atk", "35", "95", "35/35"]);
  const arrow = tile.children.at(-1).children[1];
  assert.equal(arrow.className, "flip-btn", "in the middle of the footer, as in singles");
  arrow.listeners.click[0]();
  tile.listeners.click[0]({ target: { closest: (sel) => (sel === ".flip-btn" ? arrow : null) } });
  assert.deepEqual([flips, opened], [1, 0]);
  assert.equal(battleTile(mon, { snap, t, own: true, battle: field, icons: () => null }).findAll((e) => e.className === "bt-turn").length, 0,
    "no turn handler: no back");
});

test("card header: the form's name after the species', its icon; nothing for a species with one form", () => {
  const mon = snap.party[0], asked = [];
  const card = (m, forms) => {
    const id = String(m.speciesId), sp = { ...snap.catalog.species[id], ...(forms ? { forms } : {}) };
    return monCard(m, "#1", { snap: { ...snap, catalog: { ...snap.catalog, species: { ...snap.catalog.species, [id]: sp } } }, t, own: true,
      icons: (n) => { asked.push(n); return null; } });
  };
  const forms = (c) => c.findAll((e) => e.className === "form").map((e) => e.textContent);
  assert.deepEqual(forms(card({ ...mon, form: 1, icon: "16-1" }, ["A Form", "B Form"])), ["B Form"]);
  assert.ok(asked.includes("16-1"));
  assert.deepEqual(forms(card(mon)), []);
  assert.equal(card(mon).findAll((e) => e.className === "with-form").length, 0);
});

test("the moves' category: shown from Gen 4 on, the user's choice per generation wins; without it no Cat column", () => {
  assert.deepEqual([3, 4, 5, undefined].map((g) => showCategory({ moveCategory: {} }, g)), [false, true, true, false]);
  assert.equal(showCategory({}, 5), true, "settings saved before the choice existed");
  assert.deepEqual([3, 4, 5].map((g) => showCategory({ moveCategory: { 3: true, 5: false } }, g)), [true, true, false]);
  const heads = (category) => monCard(snap.party[0], "#1", { snap, t, own: true, category, icons: () => null, onFlip() {} })
    .findAll((e) => e.className === "moves")[0].findAll((e) => e.tag === "tr").map((r) => r.children.length);
  assert.ok(heads(true).every((n, i) => n === heads(false)[i] + 1), "a column less in every row");
});

test("doubles tile: two wild Pokemon show their overall grade; yours and a trainer's don't", () => {
  const grade = (own, trainer, center) => battleTile(snap.party[0], { snap, t, own, trainer, center, icons: () => null }, () => {})
    .findAll((e) => /\bbt-grade\b/.test(e.className ?? "")).map((e) => e.textContent);
  const tier = gradeOf(snap.party[0], snap.catalog, snap.game);
  assert.deepEqual([grade(false, false, "grade"), grade(false, true), grade(true, false)], [[tier], [], []]);
  assert.match(grade(false, false)[0], /^\d+%$/, "how many it beats, unless the setting says the grade");
});

test("the damage taken as a small table: weaknesses worst first, resistances with the immunities first, x1 left out", () => {
  const cat = { types: ["NORMAL", "FIRE", "WATER", "GROUND", "GHOST"], typeChart: [[1, 2, 2], [2, 2, 0.5], [3, 2, 2], [1, 3, 2], [4, 2, 0], [0, 2, 0.5], [0, 3, 0.5]] };
  const e = damageStrip({ types: [2, 3] }, cat, t);
  const rows = e.findAll((x) => x.className === "mu-types").map((r) => r.children.map((c) => c.textContent));
  assert.deepEqual(rows, [["FIR×4", "GRO"], ["GHO×0", "NOR×¼", "WAT"]]);
});

test("doubles tile: a tap on the small table shows the next one, without opening the card; a trainer's has one only", () => {
  const mon = snap.party[0], stages = { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 };
  const field = { side: "player", position: 0, slot: 1, hp: mon.hp, stats: mon.stats, stages, status: null };
  const tile = (ctx, open) => battleTile(mon, { snap, t, battle: field, icons: () => null, ...ctx }, open);
  const stripOf = (x) => x.findAll((e) => (e.className ?? "").startsWith("tstrip"))[0];
  const seen = [];
  const own = stripOf(tile({ own: true, strip: { show: "ev", onNext: (k) => seen.push(k) } }));
  assert.equal(own.attrs["data-show"], "ev", "the Settings' choice first");
  let stopped = 0;
  for (let i = 0; i < 3; i++) own.listeners.click[0]({ stopPropagation: () => stopped++ });
  assert.deepEqual([seen, stopped], [["dmg", "iv", "ev"], 3]);
  const wild = stripOf(tile({ own: false, strip: { show: "ev", onNext() {} } }));
  assert.deepEqual(wild.children.map((e) => e.attrs["data-k"]), ["iv", "dmg"]);
  assert.equal(wild.attrs["data-show"], "iv", "a table it doesn't have: its first");
  const theirs = stripOf(tile({ own: false, trainer: true }));
  assert.deepEqual([theirs.className, theirs.children.map((e) => e.attrs["data-k"])], ["tstrip", ["dmg"]]);
});

test("doubles tile: an ally's item in the EXP bar's place; the item's line kept free when only the other one has it", () => {
  const stages = { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 };
  const tile = (heldItemId, ctx) => { const mon = { ...snap.party[0], heldItemId };
    return battleTile(mon, { snap, t, battle: { hp: mon.hp, stats: mon.stats, stages, status: null }, icons: () => null, onFlip() {}, ...ctx }); };
  const has = (x, cls) => x.findAll((e) => (e.className ?? "").split(" ").includes(cls)).length;
  const ally = { own: false, ally: true, trainer: true };
  assert.deepEqual(["exp-item", "no-exp", "held-item", "no-item"].map((c) => has(tile(13, ally), c)), [1, 0, 1, 0]);
  assert.deepEqual(["exp-item", "no-exp", "held-item", "no-item"].map((c) => has(tile(0, ally), c)), [0, 1, 0, 0], "no item: the bar's room alone");
  assert.deepEqual(["exp-item", "no-exp", "held-item", "no-item"].map((c) => has(tile(13, { ...ally, itemRoom: true }), c)), [0, 1, 1, 0], "yours has the line too: side by side");
  assert.deepEqual(["held-item", "no-item"].map((c) => has(tile(0, { own: true, itemRoom: true }), c)), [1, 1]);
});

test("a Hidden Ability is marked in the card and in the battle's footer, a normal one isn't", () => {
  const mon = snap.party[0], sp = snap.catalog.species[String(mon.speciesId)];
  const id = sp.abilities[0], hidden = { ...mon, abilitySlot: 2, abilityId: id };
  const tags = (node) => node.findAll((e) => e.className === "hidden-tag").map((e) => e.textContent);
  const card = (m) => monCard(m, "#1", { snap, t, own: true, battle: null, pokerusNote: false });
  assert.deepEqual(tags(card(hidden)), ["Hidden"]);
  assert.deepEqual(tags(card(mon)), []);
});
