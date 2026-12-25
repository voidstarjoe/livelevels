// The game logic and the analysis checked against tests/fixtures/analysis-golden.json:
// stats, Hidden Power, tiers: results of the Lua text panes (verified in-game, then removed);
// the analysis lines: the per-species rules, frozen when the user approved them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createI18n } from "../resources/js/lib/i18n.js";
import { calcStats, hiddenPower, ivTier, applyStage, battleStat, STAT_KEYS } from "../resources/js/lib/mechanics.js";
import { analyze, finalForm, finalForms, roleOf, weightsOf, evPlan } from "../resources/js/lib/analysis.js";
import { analysisLines, analysisPlain, evYieldText, shortCount } from "../resources/js/lib/format.js";
import { abilityOf } from "../resources/js/lib/model.js";

const golden = JSON.parse(readFileSync(new URL("./fixtures/analysis-golden.json", import.meta.url)));
const en = JSON.parse(readFileSync(new URL("../resources/i18n/en.json", import.meta.url)));
const { t } = createI18n({ en }, "en");
const { catalog, rules } = golden;

for (const { mon, expected, note } of golden.cases) {
  const sp = catalog.species[String(mon.speciesId)];
  test(note ?? `${sp.name} #${mon.speciesId} nature ${mon.natureId} Lv.${mon.level}`, () => {
    const lines = analysisLines(analyze(mon, catalog, rules), t, catalog.types);
    assert.deepEqual(lines ? analysisPlain(lines) : [], expected.analysis);
    assert.deepEqual(calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level, mon.natureId, rules), expected.stats);
    if (expected.statsNext) {
      assert.deepEqual(calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level + 1, mon.natureId, rules), expected.statsNext);
    }
    const hp = hiddenPower(mon.ivs);
    assert.equal(catalog.types[hp.typeId], expected.hiddenPower.type);
    assert.equal(hp.power, expected.hiddenPower.power);
    assert.deepEqual(STAT_KEYS.map((k) => ivTier(mon.ivs[k])), expected.tiers);
    assert.equal(abilityOf(catalog, mon)?.name ?? null, expected.ability);
    assert.equal(evYieldText(sp.evYield, t), expected.evYield);
  });
}

test("stat stages", () => {
  for (const s of golden.stages) assert.equal(applyStage(s.stat, s.stage), s.expected, `stage ${s.stage} on ${s.stat}`);
});

test("evolution chains and roles of known species", () => {
  const name = (id) => catalog.species[String(id)].name;
  assert.equal(name(finalForm(catalog, 16).id), "PIDGEOT");
  assert.deepEqual(finalForm(catalog, 133), { id: 133, branched: true }); // Eevee
  assert.deepEqual(finalForm(catalog, 301), { id: 301, branched: true }); // Nincada: Ninjask or Shedinja
  const role = (id) => roleOf(catalog.species[String(id)], rules);
  assert.equal(role(9), "special");     // Blastoise
  assert.equal(role(18), "physical");   // Pidgeot
  assert.equal(role(113), "defensive"); // Chansey
  assert.equal(role(213), "defensive"); // Shuckle
});

test("weights from the species: speed by base Speed, bulk by how sturdy it is, the lower defense counting more", () => {
  const species = (hp, atk, def, spe, spa, spd, types = [0]) => ({ baseStats: { hp, atk, def, spe, spa, spd }, types });
  const w = (s) => weightsOf(s, catalog, rules).weights;
  const snorlax = w(species(160, 110, 65, 30, 65, 110)), jolteon = w(species(65, 65, 60, 130, 110, 95, [13]));
  const alakazam = w(species(55, 50, 45, 120, 135, 85, [14]));
  assert.equal(snorlax.spe, 0.2, "Snorlax (Spe 30): speed hardly matters");
  assert.equal(jolteon.spe, 3, "Jolteon (Spe 130): a lot");
  assert.ok(snorlax.def > snorlax.hp, "Snorlax: Def (65) counts more than its huge HP");
  const bulk = (x) => x.hp + x.def + x.spd;
  assert.ok(bulk(snorlax) > 5.5 && bulk(alakazam) < 3.5, "a sturdy species' defenses matter more than a frail one's");
  // no special move of 60+ power to learn: it attacks with Atk even with the better SpA
  const moves = { 1: { power: 80, type: 0 }, 2: { power: 40, type: 10 } };
  const odd = { ...species(70, 80, 70, 70, 120, 70), learnset: [[1, 1], [5, 2]], machines: [] };
  assert.equal(weightsOf(odd, { ...catalog, moves }, rules).role, "physical");
  assert.equal(weightsOf({ ...odd, learnset: [[1, 1], [5, 2], [9, 3]] }, { ...catalog, moves: { ...moves, 3: { power: 90, type: 10 } } }, rules).role, "special");
});

test("EV plan: the two stats that matter most get the full amount, the rest goes to the third", () => {
  const w = { hp: 1, atk: 3, def: 1, spe: 2, spa: 0, spd: 0.5 }, b = { hp: 50, atk: 50, def: 50, spe: 50, spa: 50, spd: 50 };
  assert.deepEqual(evPlan(w, b, rules), { plan: { hp: 6, atk: 252, def: 0, spe: 252, spa: 0, spd: 0 }, order: ["atk", "spe", "hp"] });
  assert.deepEqual(evPlan(w, b, { evCapStat: 255, evCapTotal: 510 }).order, ["atk", "spe"], "vanilla 255 x 2: nothing left");
  assert.deepEqual(evPlan({ ...w, def: 1 }, { ...b, def: 90 }, rules).order, ["atk", "spe", "def"], "a tie: the higher base stat");
});

test("verdict: the best possible one is S, the worst E-; a branched species is judged as its best evolution", () => {
  const all = (v) => ({ hp: v, atk: v, def: v, spe: v, spa: v, spd: v });
  const mon = (speciesId, ivs, natureId) => ({ speciesId, ivs: all(ivs), evs: all(0), natureId, abilitySlot: 0, level: 50 });
  assert.equal(analyze(mon(18, 31, 3), catalog, rules).verdict.tier, "S", "Pidgeot, 31s, Adamant");
  assert.equal(analyze(mon(18, 0, 15), catalog, rules).verdict.tier, "E-", "Pidgeot, 0s, Modest (+SpA -Atk)");
  const eevee = analyze(mon(133, 20, 15), catalog, rules);
  assert.ok(eevee.branched && eevee.others.length === finalForms(catalog, 133).length - 1, "the other evolutions listed");
  assert.ok(eevee.others.every((o) => "E- E E+ D- D D+ C- C C+ B- B B+ A- A A+ S".split(" ").indexOf(o.tier)
    <= "E- E E+ D- D D+ C- C C+ B- B B+ A- A A+ S".split(" ").indexOf(eevee.verdict.tier)), "the best first");
});

test("shortCount: the Day Care's steps kept short, one decimal cut (never more than the real count)", () => {
  assert.deepEqual([0, 208, 999, 1000, 2399, 999950, 999999, 1000000, 12345678].map(shortCount),
    ["0", "208", "999", "1.0K", "2.3K", "999.9K", "999.9K", "1.0M", "12.3M"]);
});

test("a stat on the field: the stage, and Spe quartered by paralysis (not with Quick Feet)", () => {
  const b = (status, spe) => ({ status, stats: { atk: 50, spe: 49 }, stages: { atk: 0, spe } });
  assert.deepEqual(battleStat(b(null, 0), "spe"), { value: 49, dir: "" });
  assert.deepEqual(battleStat(b("par", 0), "spe"), { value: 12, dir: "down" });
  assert.deepEqual(battleStat(b("par", 2), "spe"), { value: 24, dir: "down" }, "raised, still slower");
  assert.deepEqual(battleStat(b("par", 6), "spe"), { value: 49, dir: "" });
  assert.deepEqual(battleStat(b("par", 1), "spe", 95), { value: 73, dir: "up" }, "Quick Feet");
  assert.deepEqual(battleStat(b("brn", 0), "atk"), { value: 50, dir: "" }, "a burn doesn't touch the Atk");
});
