// DOM rendering of the data: one card per Pokemon (stats table, EXP bar,
// Hidden Power, ability, analysis, EV yield). Simple on purpose: page
// structure and visuals come later.
import { STAT_KEYS, STAT_LABELS, natureText, calcStats, hiddenPower, ivTier, applyStage,
  expProgress } from "./lib/mechanics.js";
import { analyze } from "./lib/analysis.js";
import { analysisLines, evYieldText } from "./lib/format.js";
import { abilityOf, speciesName } from "./lib/model.js";

export function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v; else if (k === "style") e.style.cssText = v; else e.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

const sum = (o) => STAT_KEYS.reduce((a, k) => a + (o[k] ?? 0), 0);
const tierClass = (tier) => "tier tier-" + tier.replace("+", "p").replace("-", "m");

function statRow(label, values, { extra = null, marks = null, cellClass = null } = {}) {
  return el("tr", {}, el("th", {}, label),
    STAT_KEYS.map((k) => el("td", { class: cellClass ? cellClass(k, values[k]) : "num" },
      values[k] ?? "", marks?.[k] ? el("span", { class: "mark" }, marks[k]) : null)),
    el("td", { class: "num muted" }, extra ?? ""));
}

// ctx: { snap, t, own: bool (party), battle: active entry or null, pokerusNote: bool }
export function monCard(mon, label, ctx) {
  const { snap, t } = ctx;
  const catalog = snap.catalog;
  if (mon.invalid) return el("article", { class: "card" }, el("h3", {}, `${label}: ${t("mon.invalid")}`));
  const sp = catalog.species[String(mon.speciesId)];
  const rules = snap.game?.rules;

  const tags = [mon.isEgg && t("tag.egg"), mon.pokerus?.daysLeft > 0 && t("tag.pokerus"),
    mon.pokerus?.strain > 0 && mon.pokerus?.daysLeft === 0 && t("tag.pokerusCured")].filter(Boolean);
  const title = el("h3", {}, `${label}: `, el("strong", {}, mon.nickname),
    mon.level != null ? ` Lv.${mon.level}` : "", " — ", natureText(mon.natureId),
    mon.nickname !== speciesName(snap, mon.speciesId) ? el("span", { class: "muted" }, ` (${speciesName(snap, mon.speciesId)})`) : null,
    tags.map((x) => el("span", { class: "tag" }, x)));

  // stats table
  const rows = [
    el("tr", {}, el("th", {}), STAT_KEYS.map((k) => el("th", { class: "num" }, STAT_LABELS[k])),
      el("th", { class: "num" }, t("row.total"))),
    statRow(t("row.iv"), mon.ivs, { extra: sum(mon.ivs) }),
    statRow(t("row.tier"), Object.fromEntries(STAT_KEYS.map((k) => [k, ivTier(mon.ivs[k])])),
      { cellClass: (k, v) => "num " + tierClass(v) }),
    statRow(t("row.ev"), mon.evs, { extra: `${sum(mon.evs)} /${rules?.evCapTotal ?? 510}` }),
  ];
  if (mon.stats) rows.push(statRow(t("row.stats"), mon.stats));
  const b = ctx.battle;
  if (b && sp) {
    const stage = { hp: "" }, eff = { hp: b.hp.current }, marks = {};
    for (const k of STAT_KEYS.slice(1)) {
      const st = b.stages[k] ?? 0;
      stage[k] = st === 0 ? "0" : (st > 0 ? "+" : "") + st;
      eff[k] = applyStage(b.stats[k], st);
      marks[k] = st > 0 ? "+" : st < 0 ? "-" : "";
    }
    const accEva = (b.stages.acc || b.stages.eva)
      ? `${t("acc")} ${b.stages.acc > 0 ? "+" : ""}${b.stages.acc}  ${t("eva")} ${b.stages.eva > 0 ? "+" : ""}${b.stages.eva}` : "";
    rows.push(statRow(t("row.stage"), stage, { extra: accEva }));
    rows.push(statRow(t("row.battle"), eff, { extra: t("note.battle"), marks }));
  }
  let expBlock = null;
  if (ctx.own && mon.stats && sp && !mon.isEgg) {
    const next = calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level, mon.natureId, rules);
    const marks = Object.fromEntries(STAT_KEYS.map((k) => [k, next[k] > mon.stats[k] ? "+" : next[k] < mon.stats[k] ? "-" : ""]));
    const changed = STAT_KEYS.some((k) => marks[k]);
    rows.push(statRow(t("row.next"), next, { marks, extra: changed ? t("note.changes") : t("note.upToDate") }));
    const maxLevel = rules?.maxLevel ?? 100;
    if (mon.level < maxLevel) {
      rows.push(statRow(t("row.nextLevel", { level: mon.level + 1 }),
        calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level + 1, mon.natureId, rules)));
    }
    const p = expProgress(mon.exp);
    expBlock = el("div", { class: "exp" }, el("span", { class: "label" }, t("fact.exp")),
      el("div", { class: "bar" }, el("div", { style: `width:${p ? (p.fraction * 100).toFixed(1) : 100}%` })),
      p ? `${Math.floor(p.fraction * 100)}%  ${t("fact.expCounter", { done: p.done, need: p.need, level: mon.level + 1 })}`
        : t("fact.expMax"));
  }

  const hp = hiddenPower(mon.ivs);
  const ability = abilityOf(catalog, mon);
  const facts = el("dl", { class: "facts" },
    el("dt", {}, t("fact.hiddenPower")), el("dd", {}, `${catalog.types[hp.typeId] ?? "#" + hp.typeId} ${hp.power}`),
    ability ? [el("dt", {}, t("fact.ability")), el("dd", {}, el("strong", {}, ability.name), ` — ${ability.description}`)] : null,
    !ctx.own && sp ? [el("dt", {}, t("fact.yield")), el("dd", {}, evYieldText(sp.evYield, t),
      ctx.pokerusNote && sum(sp.evYield) > 0 ? el("span", { class: "muted" }, ` (${t("fact.yieldPokerus")})`) : null)] : null);

  const lines = analysisLines(analyze(mon, catalog, rules), t, catalog.types);
  const analysis = lines ? el("div", { class: "analysis" },
    el("div", { class: "an-header" }, lines[0].text),
    el("dl", {}, lines.slice(1).map((l) => [el("dt", {}, l.label),
      el("dd", {}, l.tier ? [el("span", { class: tierClass(l.tier) }, l.tier), l.text.slice(l.tier.length)] : l.text)]))) : null;

  return el("article", { class: "card" }, title, el("table", { class: "stats" }, el("tbody", {}, rows)),
    expBlock, facts, analysis);
}

// compact table (PC box)
export function boxTable(snap, mons, t) {
  if (!mons?.length) return el("p", { class: "muted" }, t("empty"));
  const head = el("tr", {}, el("th", { class: "num" }, t("col.slot")), el("th", {}, t("col.name")),
    el("th", {}, t("col.species")), el("th", { class: "num" }, t("col.level")),
    STAT_KEYS.map((k) => el("th", { class: "num" }, STAT_LABELS[k])), el("th", { class: "num" }, t("col.ivTotal")),
    el("th", { class: "num" }, t("col.evTotal")), el("th", {}, t("fact.hiddenPower")));
  const rows = mons.map((m) => {
    if (m.invalid) return el("tr", {}, el("td", { class: "num" }, m.slot), el("td", { colspan: 12 }, t("mon.invalid")));
    const hp = hiddenPower(m.ivs);
    return el("tr", {}, el("td", { class: "num" }, m.slot), el("td", {}, m.nickname), el("td", {}, speciesName(snap, m.speciesId)),
      el("td", { class: "num" }, m.level ?? ""),
      STAT_KEYS.map((k) => el("td", { class: "num " + tierClass(ivTier(m.ivs[k])) }, m.ivs[k])),
      el("td", { class: "num" }, sum(m.ivs)), el("td", { class: "num" }, sum(m.evs)),
      el("td", {}, `${snap.catalog.types[hp.typeId]} ${hp.power}`));
  });
  return el("table", { class: "list" }, el("thead", {}, head), el("tbody", {}, rows));
}
