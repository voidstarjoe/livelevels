// The game's mechanics checked against tests/fixtures/mechanics-golden.json: stats, Hidden Power, tiers,
// results of the first version's text panes, verified in the game.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createI18n } from "../resources/js/lib/i18n.js";
import { calcStats, hiddenPower, ivTier, applyStage, battleStat, STAT_KEYS } from "../resources/js/lib/mechanics.js";
import { evYieldText, shortCount } from "../resources/js/lib/format.js";
import { abilityOf } from "../resources/js/lib/model.js";

const golden = JSON.parse(readFileSync(new URL("./fixtures/mechanics-golden.json", import.meta.url)));
const en = JSON.parse(readFileSync(new URL("../resources/i18n/en.json", import.meta.url)));
const { t } = createI18n({ en }, "en");
const { catalog, rules } = golden;

for (const { mon, expected, note } of golden.cases) {
  const sp = catalog.species[String(mon.speciesId)];
  test(note ?? `${sp.name} #${mon.speciesId} nature ${mon.natureId} Lv.${mon.level}`, () => {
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
