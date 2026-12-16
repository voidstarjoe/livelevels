// The game logic and the analysis checked against tests/fixtures/analysis-golden.json:
// results of the Lua text panes (verified in-game, then removed), frozen when
// the JS port reached parity with them on ~1200 cases over every species.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createI18n } from "../resources/js/lib/i18n.js";
import { calcStats, hiddenPower, ivTier, applyStage, STAT_KEYS } from "../resources/js/lib/mechanics.js";
import { analyze, finalForm, roleOf } from "../resources/js/lib/analysis.js";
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

test("shortCount: the Day Care's steps kept short, one decimal cut (never more than the real count)", () => {
  assert.deepEqual([0, 208, 999, 1000, 2399, 999950, 999999, 1000000, 12345678].map(shortCount),
    ["0", "208", "999", "1.0K", "2.3K", "999.9K", "999.9K", "1.0M", "12.3M"]);
});
