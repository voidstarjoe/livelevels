#!/usr/bin/env node
// Renders livelevels debug logs as text, with the GUI's own logic (gui/resources/js/lib),
// to review what the GUI shows.
//   node tools/explain.mjs                    latest snapshot (livelevels-live.json)
//   node tools/explain.mjs --seen [N]         last N Pokemon of livelevels-seen.log (default 10)
//   node tools/explain.mjs FILE               a snapshot JSON file
// Options: --lang it (default en), --dir DIR (logs folder, default: the mGBA backend's, backends/mgba)
import { readFileSync, existsSync } from "node:fs";
import { createI18n } from "../gui/resources/js/lib/i18n.js";
import { STAT_KEYS, STAT_LABELS, NATURES, natureEffect, natureText, calcStats, hiddenPower, ivTier, applyStage, expProgress }
  from "../gui/resources/js/lib/mechanics.js";
import { judge, natureEffectOn } from "../gui/resources/js/lib/judge.js";
import { evYieldText } from "../gui/resources/js/lib/format.js";
import { abilityOf } from "../gui/resources/js/lib/model.js";

const root = new URL("..", import.meta.url);
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] ?? true : null; };
const lang = opt("--lang") ?? "en";
const dir = opt("--dir");
const logs = dir ? new URL(`file://${dir.startsWith("/") ? dir : process.cwd() + "/" + dir}/`)
  : new URL("backends/mgba/", root); // livelevels.lua writes its logs next to itself
const seen = args.includes("--seen") ? (args.splice(args.indexOf("--seen"), 1), Number(args.shift() ?? 10) || 10) : null;
const dicts = Object.fromEntries(["en", "it"].map((l) =>
  [l, JSON.parse(readFileSync(new URL(`gui/resources/i18n/${l}.json`, root)))]));
const { t } = createI18n(dicts, lang);

const pad = (s, n) => String(s).padStart(n);
const row = (label, values, extra = "") =>
  `  ${label.padEnd(7)}${STAT_KEYS.map((k) => pad(values[k] ?? "", 6)).join("")}${extra}`;

// the grade and its analysis, in the words of the app's cards
const share = (v) => (v >= 0.995 ? ">99%" : v < 0.005 ? "<1%" : `${Math.round(100 * v)}%`);
// (whole: the catalog with every species of the game, what one is compared with)
function analysis(mon, { whole: catalog, game, own }) {
  if (catalog?.species[mon.speciesId] == null) return [];
  const j = judge(own ? mon : { ...mon, evs: null }, catalog, game), S = catalog.species;
  if (!j) return [];
  const g = j.grade, line = (key, text) => `    ${t("qa.l." + key).padEnd(9)}${text}`;
  const out = [`  ${t("qa.title", { name: S[j.final].name })}`,
    line("grade", g ? t("qa.gradeOf", { letter: g.letter, pct: share(g.beats), name: S[j.final].name }) : t("qa.noGrade")),
    line("train", [j.first.map((k) => STAT_LABELS[k]).join("/"), j.second && STAT_LABELS[j.second]].filter(Boolean).join(" + "))];
  if (g) {
    const effect = natureEffectOn(j, mon.natureId), [stat, beats] = Object.entries(g.with31).sort((a, b) => b[1] - a[1])[0] ?? [];
    out.push(line("nature", t("qa.nature." + (effect === "none" && natureEffect(mon.natureId) ? "little" : effect),
      { nature: NATURES[mon.natureId], best: NATURES[g.bestNature], neutral: share(g.neutral), top: share(g.withBest) })));
    out.push(line("ivs", !stat || beats - g.beats < 0.01 ? t("qa.ivs.none") : t("qa.ivs.cost", { stat: `${STAT_LABELS[stat]} ${mon.ivs[stat]}`, pct: share(beats) })));
  }
  for (const [key, name] of [["hit", "atlas.hits"], ["resist", "atlas.resists"]]) {
    out.push(`    ${t(name).padEnd(9)}${j.now ? `${Math.round(j.now[key])}% ${t("qa.legend.now")}, ` : ""}${Math.round(j.trained[key])}% ${t("qa.legend.then")}`);
  }
  if (j.others.length) out.push(`    ${"".padEnd(9)}(${j.others.map((x) => `${S[x.final].name} ${x.grade?.letter ?? "-"}`).join(", ")})`);
  return out;
}

function card(mon, label, { catalog, whole = catalog, rules, game, own, battle = null }) {
  if (mon.invalid) return `${label}: ${t("mon.invalid")}`;
  const sp = catalog.species[String(mon.speciesId)];
  const out = [`${label}: ${mon.nickname}${mon.level != null ? " Lv." + mon.level : ""} — ${natureText(mon.natureId)}`];
  const sum = (o) => STAT_KEYS.reduce((a, k) => a + o[k], 0);
  out.push(`         ${STAT_KEYS.map((k) => pad(STAT_LABELS[k], 6)).join("")}   ${t("row.total")}`);
  out.push(row(t("row.iv"), mon.ivs, pad(sum(mon.ivs), 8)));
  out.push(row(t("row.tier"), Object.fromEntries(STAT_KEYS.map((k) => [k, ivTier(mon.ivs[k])]))));
  out.push(row(t("row.ev"), mon.evs, `${pad(sum(mon.evs), 8)} /${rules.evCapTotal}`));
  if (mon.stats) out.push(row(t("row.stats"), mon.stats));
  if (battle) {
    const stage = { hp: "" }, eff = { hp: battle.hp.current };
    for (const k of STAT_KEYS.slice(1)) {
      stage[k] = battle.stages[k] ? (battle.stages[k] > 0 ? "+" : "") + battle.stages[k] : "0";
      eff[k] = applyStage(battle.stats[k], battle.stages[k]);
    }
    out.push(row(t("row.stage"), stage), row(t("row.battle"), eff, `   (${t("note.battle")})`));
  }
  if (own && mon.stats && sp) {
    const next = calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level, mon.natureId, rules);
    const delta = Object.fromEntries(STAT_KEYS.map((k) => {
      const d = next[k] - mon.stats[k];
      return [k, d > 0 ? `+${d}` : d < 0 ? `${d}` : ""];
    }));
    out.push(row(t("row.pending"), delta));
    if (mon.level < rules.maxLevel) {
      out.push(row(t("row.nextLevel", { level: mon.level + 1 }),
        calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level + 1, mon.natureId, rules)));
    }
    const p = expProgress(mon.exp);
    out.push(`  ${t("fact.exp")}    ${p ? `${Math.floor(p.fraction * 100)}%  ${t("fact.expCounter",
      { done: p.done, need: p.need, level: mon.level + 1 })}` : t("fact.expMax")}`);
  }
  const hp = hiddenPower(mon.ivs);
  out.push(`  ${t("fact.hiddenPower")}: ${catalog.types[hp.typeId]} ${hp.power}`);
  const ab = abilityOf(catalog, mon);
  if (ab) out.push(`  ${t("fact.ability")}: ${ab.name}${ab.description ? " - " + ab.description : ""}`);
  out.push(...analysis(mon, { whole, game, own }));
  if (!own && sp) out.push(`  ${t("fact.yield")}: ${evYieldText(sp.evYield, t)}`);
  return out.join("\n");
}

function snapshot(snap) {
  if (snap.status?.state !== "ok") return `${snap.status?.state}: ${snap.status?.message ?? ""}`;
  const ctx = { catalog: snap.catalog, rules: snap.game.rules, game: snap.game };
  const out = [`${snap.time}  #${snap.seq}  ${snap.game.name} (${snap.game.profile})`];
  const active = snap.battle?.active ?? [];
  const find = (side, slot) => active.find((a) => a.side === side && a.slot === slot) ?? null;
  if (snap.battle) out.push(`\n=== ${t("section.battle")} (${snap.battle.kind}${snap.battle.pending ? ", " + t("battle.pending") : ""}) ===`);
  out.push(`\n=== ${t("section.party")} ===`);
  for (const m of snap.party) out.push("", card(m, "#" + m.slot, { ...ctx, own: true, battle: find("player", m.slot) }));
  if (snap.opponent?.party?.length) {
    out.push(`\n=== ${t(snap.opponent.lastBattle ? "section.lastBattle" : "section.opponent")} ===`);
    for (const m of snap.opponent.party) out.push("", card(m, "#" + m.slot, { ...ctx, own: false, battle: find("opponent", m.slot) }));
  }
  return out.join("\n");
}

if (seen) {
  const file = new URL("livelevels-seen.log", logs);
  const lines = readFileSync(file, "utf8").trim().split("\n").filter((l) => l.startsWith("{")).slice(-seen);
  // (an entry holds only its own species: the others are in the catalog beside the logs, if it is the same game's)
  const cat = new URL("livelevels-catalog.json", logs), full = existsSync(cat) ? JSON.parse(readFileSync(cat, "utf8")) : null;
  for (const l of lines) {
    const e = JSON.parse(l), id = e.mon.speciesId, mine = e.catalog.species[id];
    const whole = mine && full?.species[id]?.name === mine.name && JSON.stringify(full.species[id].types) === JSON.stringify(mine.types) ? full : null;
    console.log(`--- ${e.time}  ${e.side}`);
    console.log(card(e.mon, "#" + e.mon.slot, { catalog: e.catalog, whole, rules: e.rules, game: { rules: e.rules }, own: e.side === "party" }), "\n");
  }
} else {
  const file = args[0] ? new URL(args[0], `file://${process.cwd()}/`) : new URL("livelevels-live.json", logs);
  if (!existsSync(file)) { console.error(`not found: ${file.pathname} (is livelevels.lua running in mGBA?)`); process.exit(1); }
  const snap = JSON.parse(readFileSync(file, "utf8"));
  // contract v2: the catalog is not in the snapshot; livelevels.lua writes it next to the logs
  if (!snap.catalog) {
    const cat = new URL("livelevels-catalog.json", logs);
    if (!existsSync(cat)) { console.error(`not found: ${cat.pathname}`); process.exit(1); }
    snap.catalog = JSON.parse(readFileSync(cat, "utf8"));
  }
  console.log(snapshot(snap));
}
