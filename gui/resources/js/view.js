// DOM rendering of the data: one card per Pokemon (header with icon, types,
// names and nature; IV radar chart; stats table, EXP bar, Hidden Power,
// ability, analysis, EV yield). Mobile first: see styles.css.
import { safariOdds } from "./lib/safari.js";
import { STAT_KEYS, STAT_LABELS, NATURES, natureEffect, calcStats, hiddenPower, ivTier, battleStat,
  expProgress, hpBar, HP_BAR_PIXELS, hitChance, isShiny, genderOf, isSpecialMove, isHiddenPowerSpecial, typeFactor, ppState } from "./lib/mechanics.js";
import { judge, ranksOf, natureEffectOn } from "./lib/judge.js";
import { evYieldText, shortCount } from "./lib/format.js";
import { abilityOf, speciesName, iconName, formName, monOf } from "./lib/model.js";
import { hatchProgress } from "./lib/eggs.js";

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

const SVG_NS = "http://www.w3.org/2000/svg";
export function svg(tag, attrs = {}, ...children) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

const sum = (o) => STAT_KEYS.reduce((a, k) => a + (o[k] ?? 0), 0);
export const tierClass = (tier) => "tier tier-" + tier.replace("+", "p").replace("-", "m");

function statRow(label, values, { extra = null, marks = null, cellClass = null } = {}) {
  return el("tr", {}, el("th", {}, label),
    STAT_KEYS.map((k) => el("td", { class: cellClass ? cellClass(k, values[k]) : "num" },
      values[k] ?? "", marks?.[k] ? el("span", { class: "mark" }, marks[k]) : null)),
    el("td", { class: "num muted" }, extra ?? ""));
}

// Type badge, styled like the in-game ones (class type-<name>, see styles.css).
const typeSlug = (name) => String(name ?? "").toLowerCase().replace(/[^a-z]/g, "") || "unknown";
export function typeBadge(name) {
  return el("span", { class: `type type-${typeSlug(name)}` }, name ?? "?");
}

// Radar axes, clockwise from the top (the order of the later games' training charts).
export const RADAR_AXES = ["hp", "atk", "def", "spe", "spd", "spa"];

// IV radar chart: 0 at the center, ivMax on the circle, guide rings at the
// "poor" (10) and "good" (21) thresholds of the analysis. Each vertex has a
// label (stat, IV, tier) in the tier color; the overall verdict sits in the middle.
// compact: smaller chart (battle card, next to the stage chart) with bigger
// text relative to it, so it stays readable when scaled down.
// unknown: IVs not known (a trainer's Pokemon): the chart's frame with the
// stat names and a dash, uncolored, no polygon, no verdict.
// center: the lines written in the middle, in the verdict's color (verdictLines).
export function ivRadar(ivs, { ivMax = 31, verdict = null, compact = false, unknown = false, center = [verdict] } = {}) {
  const [R, LABEL, LINE, box] = compact ? [72, 101, 15, CHART_BOX.compact] : [80, 110, 12, CHART_BOX.normal];
  const at = (i, r) => {
    const a = (i * 60 - 90) * Math.PI / 180;
    return [Math.round(r * Math.cos(a) * 10) / 10, Math.round(r * Math.sin(a) * 10) / 10];
  };
  const ring = (iv, cls) => svg("circle", { class: cls, cx: 0, cy: 0, r: Math.round(iv / ivMax * R * 10) / 10 });
  const points = unknown ? null
    : RADAR_AXES.map((k, i) => at(i, Math.max(0, Math.min(ivMax, ivs[k])) / ivMax * R).join(",")).join(" ");
  return svg("svg", { class: "radar" + (compact ? " compact" : ""), viewBox: box, role: "img" },
    ring(ivMax, "grid"), ring(21, "grid ring"), ring(10, "grid ring"),
    RADAR_AXES.map((_, i) => { const [x, y] = at(i, R); return svg("line", { class: "grid", x1: 0, y1: 0, x2: x, y2: y }); }),
    unknown ? null : svg("polygon", { class: "poly " + (verdict ? tierClass(verdict) : "none"), points }),
    RADAR_AXES.map((k, i) => {
      const [x, y] = at(i, LABEL);
      const tier = unknown ? null : ivTier(ivs[k]);
      // unknown: two lines (name, dash), set half a line lower so they sit where the three would
      return svg("text", { class: "label " + (unknown ? "unknown" : tierClass(tier)), x, y: y - LINE + (unknown ? LINE / 2 : 0) },
        (unknown ? [STAT_LABELS[k], "–"] : [STAT_LABELS[k], ivs[k], tier]).map((line, j) => svg("tspan", { x, dy: j ? LINE : 0 }, line)));
    }),
    verdict && !unknown ? svg("text", { class: "verdict " + tierClass(verdict), x: 0, y: 0 }, centerLines(center, 2 * R * CENTER_SHARE)) : null);
}
// What is in the middle fills a square, this share of the circle's diameter: one line as wide as it (a
// letter: as if it had its + or -, so B and B+ are as big; 8% as 80%), or the grade and, small under it, the percentage.
const CENTER_SHARE = 0.3, CHAR = 0.602; // (the font's characters: that wide, for a size of 1)
function centerLines(lines, side) {
  const fit = (line) => side / (CHAR * Math.max(line.length, line.endsWith("%") ? 3 : 2));
  const line = (text, size, y) => svg("tspan", { x: 0, y: Math.round(10 * y) / 10, style: `font-size:${Math.round(10 * size) / 10}px` }, text);
  return lines.length === 1 ? line(lines[0], fit(lines[0]), 0)
    : [line(lines[0], 0.8 * side, -0.2 * side), line(lines[1], 0.36 * side, 0.36 * side)];
}
// the IV radar's and the EV histogram's box (the same: one takes the other's place)
const CHART_BOX = { compact: "-124 -126 248 252", normal: "-140 -134 280 268" };
// the totals under the charts and the Battle screen's strips: "sum / max IVs|EVs"
const ivTotal = (ivs, ivMax = 31) => `${STAT_KEYS.reduce((a, k) => a + (ivs?.[k] ?? 0), 0)} / ${ivMax * STAT_KEYS.length} IVs`;
const evTotal = (evs, capTotal = 510) => `${STAT_KEYS.reduce((a, k) => a + (evs?.[k] ?? 0), 0)} / ${capTotal} EVs`;

// EV histogram: the radar's alternative (a tap swaps them, main.js), drawn in the
// same box so it takes the radar's place exactly: a baseline, a column per stat
// (the highest value is the tallest column, the others in proportion; a column at
// the per-stat cap is drawn solid), the value above each column, the stat names
// under the baseline (the total is a caption under the chart, chartWrap).
export function evHistogram(evs, { capStat = 252, compact = false } = {}) {
  const [box, base, top, half, label] = compact
    ? [CHART_BOX.compact, 92, -96, 112, 110] : [CHART_BOX.normal, 104, -100, 128, 120];
  const slot = (2 * half) / STAT_KEYS.length, w = Math.round(slot * 0.56);
  const values = STAT_KEYS.map((k) => Math.max(0, evs?.[k] ?? 0));
  const most = Math.max(...values);
  return svg("svg", { class: "radar ev-hist" + (compact ? " compact" : ""), viewBox: box, role: "img" },
    STAT_KEYS.map((k, i) => {
      const v = values[i], x = Math.round((-half + slot * (i + 0.5)) * 10) / 10;
      const h = most ? Math.round(v / most * (base - top) * 10) / 10 : 0;
      return [h > 0 ? svg("rect", { class: "col" + (v >= capStat ? " full" : ""), x: x - w / 2, y: base - h, width: w, height: h, style: `--i:${i}` }) : null,
        svg("text", { class: "val" + (v > 0 ? "" : " zero"), x, y: base - h - 9, style: `--i:${i}` }, String(v)),
        svg("text", { class: "label", x, y: label }, STAT_LABELS[k])];
    }),
    svg("line", { class: "grid base", x1: -half, y1: base, x2: half, y2: base }));
}

// A bar styled like the game's HP/EXP bars: colored label, track, fill, and
// the numbers written inside the bar (white).
// key + pos (optional): which Pokemon's bar and where it stands, so main.js
// can animate the fill when the value changes (lib/bars.js)
function gameBar(kind, label, fraction, fillClass, text, key = null, pos = null) {
  return el("div", { class: `gbar ${kind}`, "data-key": key, "data-pos": key == null ? null : pos },
    el("span", { class: "gbar-label" }, label),
    el("div", { class: "gbar-track" },
      el("div", { class: `gbar-fill ${fillClass}`, style: `width:${(fraction * 100).toFixed(2)}%` }),
      el("span", { class: "gbar-text" }, text)));
}

// which Pokemon a bar belongs to (its side + pid): the same key in every view
// (card, battle tile), so a change animates wherever it shows; none in the PC
// (PC cards: none, nothing moves there; a Day Care's Pokemon: its EXP grows with the steps)
const barKey = (mon, ctx) => (mon.pid == null ? null : ctx.daycare ? `d${mon.pid}`
  : ctx.box ? null : `${ctx.own ? "o" : "f"}${mon.pid}`);

// HP bar like the game's: 48 pixels, green/yellow/red; "cur/max" inside.
export function hpBlock(hp, key = null) {
  const bar = hpBar(hp.current, hp.max);
  const pos = bar.pixels / HP_BAR_PIXELS;
  return gameBar("hp", "HP", pos, `hp-${bar.level}`, `${hp.current}/${hp.max}`, key, pos);
}

// EXP bar: progress within the level; "done/need" inside ("MAX" at the cap).
export function expBlock(exp, t, key = null, level = null) {
  const p = expProgress(exp);
  const fraction = p ? p.fraction : 1;
  return gameBar("exp", t("fact.exp"), fraction, "exp-fill",
    p ? `${p.done}/${p.need}` : t("fact.expMax"), level == null ? null : key, (level ?? 0) + (p ? fraction : 0));
}

// An egg's hatch bar in place of the EXP bar: the cycles gone out of the species' total,
// the steps left inside (in the party; in the PC the cycles wait).
export function hatchBlock(mon, snap, t) {
  const p = hatchProgress(mon, snap);
  return gameBar("hatch", t("hatch.label"), p.done, "hatch-fill",
    t("hatch.steps", { steps: p.steps.toLocaleString("en-US") }));
}

// Status badge like the game's (PSN, PAR, SLP, BRN, FRZ; FNT at 0 HP). Bad
// poison shows as PSN, as in Gen 3. null when healthy.
const STATUS_LABEL = { slp: "SLP", psn: "PSN", tox: "PSN", brn: "BRN", frz: "FRZ", par: "PAR" };
export function statusBadge(status, hp) {
  const label = hp?.current === 0 ? "FNT" : STATUS_LABEL[status];
  return label ? el("span", { class: `status status-${label.toLowerCase()}` }, label) : null;
}

// Stat stages of a Pokemon on the field: per stat a bar from the zero axis (one line through
// every row) toward its stage, -6 left to +6 right (red = down, green = up), the stage written at
// the bar's end (inside it at ±5 and ±6), and the stat as the turn uses it (battleStat: the stage,
// paralysis; green / red when above / below the plain stat); rows at 0 dimmed. Acc/Eva: the bar is this Pokemon's stage, the value a hit chance against the
// rival on the field (100%-accuracy move, at most 100%): Acc = this Pokemon hitting the
// rival, Eva = the rival hitting this Pokemon (rival stages 0 if unknown, e.g.
// doubles). Last row: the status badge, centered on the zero line. Every chart
// has the same rows, so two charts centered in the same grid row line up.
export function stageChart(b, t, rival = null, statusEl = null, abilityId = null) {
  const row = (label, stage, value, valueDir = stage > 0 ? "up" : stage < 0 ? "down" : "") => {
    const dir = stage === 0 ? " neutral" : stage > 0 ? " up" : " down";
    const side = stage > 0 ? " right" : " left", n = Math.abs(stage);
    const bar = stage === 0 ? [] : [
      el("span", { class: "stage-fill" + side, style: `--n: ${n}` }),
      el("span", { class: "stage-num" + side + (n >= 5 ? " inside" : ""), style: `--n: ${n}` }, `${stage > 0 ? "+" : "−"}${n}`)];
    return el("div", { class: "stage-row" + dir },
      el("span", { class: "stage-label" }, label),
      el("span", { class: "stage-track" }, bar),
      el("span", { class: "stage-value" + (valueDir ? ` ${valueDir}` : "") }, value ?? ""));
  };
  const acc = b.stages.acc ?? 0, eva = b.stages.eva ?? 0;
  const rAcc = rival?.stages.acc ?? 0, rEva = rival?.stages.eva ?? 0;
  return el("div", { class: "stages" },
    el("div", { class: "stage-list" },
      STAT_KEYS.slice(1).map((k) => { const s = battleStat(b, k, abilityId); return row(STAT_LABELS[k], b.stages[k] ?? 0, s.value, s.dir); }),
      row(t("acc"), acc, `${hitChance(acc, rEva)}%`),
      row(t("eva"), eva, `${hitChance(rAcc, eva)}%`)),
    el("div", { class: "stage-row status-row" }, el("span"), el("span", { class: "status-slot" }, statusEl), el("span")));
}

// A wild Pokemon of the Safari Zone: what each throw does (lib/safari.js), its state and the Balls
// left; in place of the stages, which nothing changes there. null: another battle, or not known.
export function safariPanel({ snap, t, onAbout }) {
  const s = snap.battle?.safari, odds = safariOdds(s);
  if (!odds) return null;
  const pct = (x) => Math.round(x * 100), best = Math.max(...Object.values(odds).map((o) => pct(o.all)));
  // an underlined text: a tap tells what it is (and only that: the card under it has its own)
  const about = (content, title, lines) => {
    const b = el("button", { type: "button", class: "about" }, el("span", { class: "tapme" }, content));
    b.addEventListener("click", (e) => { e.stopPropagation(); onAbout?.(title, lines); });
    return b;
  };
  const head = (key) => el("th", {}, about(t("safari." + key), t("safari." + key), [t(`safari.${key}.about`), t(key === "all" ? "safari.all.best" : "safari.throws.about")]));
  const [state, turns] = s.angry ? ["angry", s.angry] : s.eating ? ["eating", s.eating] : ["watching", 0];
  return el("div", { class: "stages safari" },
    el("div", { class: "safari-top" }, el("span", {}, t("safari.zone")), el("span", {}, el("b", {}, String(s.balls)), " ", t(s.balls === 1 ? "safari.ball" : "safari.balls"))),
    el("table", {}, el("tbody", {}, el("tr", {}, el("th", {}), ["catch", "flee", "all"].map(head)),
      ["ball", "rock", "bait"].map((k) => el("tr", { class: pct(odds[k].all) === best ? "best" : null }, el("th", {}, t("safari." + k)),
        ["catch", "flee", "all"].map((c) => el("td", {}, `${pct(odds[k][c])}%`)))))),
    el("div", { class: "safari-state" }, about(turns ? [el("b", {}, t("safari." + state)), " ", t(turns === 1 ? "safari.turn" : "safari.turns", { n: turns })] : t("safari.watching"),
      t("safari." + state), [t(`safari.${state}.about`), turns ? t("safari.turns.about") : null])));
}
// Nobody of yours on the field (the Safari Zone, the old man's lesson): your name in their place,
// and what the two halves are divided by
export const nobody = (snap) => el("div", { class: "nobody" }, el("span", { class: snap.save?.playerFemale ? "ot-f" : "ot-m" }, snap.save?.playerName ?? ""));
export const dividerText = (snap, t) => (snap.battle?.safari ? t("safari.zone").toUpperCase() : "VS");

// The room of an EXP bar where there is none (an ally's Pokemon beside yours)
export const expPlace = () => el("div", { class: "gbar exp no-exp", "aria-hidden": "true" });

// Under the HP/EXP bars: "Item: NAME" when the Pokemon holds one (the label
// styled like a nature's name, the item like its effect); nothing otherwise.
function itemLine(mon, snap, t) {
  if (!(mon.heldItemId > 0) || mon.isEgg) return null;
  const name = snap.catalog.items?.[String(mon.heldItemId)] ?? `#${mon.heldItemId}`;
  return el("div", { class: "nature held-item" }, el("strong", {}, t("item.label")), " ", el("span", { class: "nature-eff" }, name));
}

// A Pokemon's icon (a placeholder while it loads); holding an item, the
// game's held-item mark over its bottom right corner (mark: its image URL).
export function monIcon(url, mark = null) {
  const img = url ? el("img", { class: "icon", src: url, alt: "" }) : el("span", { class: "icon" });
  if (!mark) return img;
  if (url) img.className = "icon-img";
  return el("span", { class: "icon has-mark" }, url ? img : null, el("img", { class: "held-mark", src: mark, alt: "" }));
}
// In a battle, a Pokemon on the field: a small red dot at its icon's top left (as in the party bars)
const fieldDot = (icon, ctx) => (ctx.onField ? el("span", { class: "field-dot" }, icon) : icon);
const markOf = (mon, icons) => (mon.heldItemId > 0 && !mon.isEgg ? icons?.("item") ?? null : null);

// The chart a tap cycles through (ctx.chart = { group, state, states, onNext }: one state per view,
// kept in main.js). States: 0 the IV radar, 1 the EV histogram, 2 the damage radar, 3 the damage
// radar with the IVs in the Battle screen's strip. Own Pokemon: 0 → 1 → 2 (→ 3 on the Battle
// screen, singles: there the strip under the stage chart shows the EVs, the IVs in 1 and 3);
// wild ones: 0 → 2. The card carries the state as classes (swapped in place, so it animates).
export const chartClasses = (state) => ["", "evs-shown strip-ivs", "mu-shown", "mu-shown strip-ivs"][state] ?? "";
const chartOn = (mon, ctx) => !!ctx.chart && !mon.isEgg && !!mon.ivs;
const chartAttrs = (mon, ctx) => (chartOn(mon, ctx) ? { "data-chart": ctx.chart.group } : {});
const chartClass = (mon, ctx) => (chartOn(mon, ctx) && ctx.chart.state ? " " + chartClasses(ctx.chart.state) : "");
// The charts stacked in one place, each with its caption under it ("sum / max IVs", the
// histogram's "sum / max EVs", "Damage taken"; none when the IVs are unknown).
function chartWrap(mon, ctx, radarSvg, unknown = false) {
  const rules = ctx.snap.game?.rules, catalog = ctx.snap.catalog;
  const ivCap = unknown ? null : el("div", { class: "chart-total muted iv-total" }, ivTotal(mon.ivs, rules?.ivMax ?? 31));
  const plain = () => el("div", { class: "radar-wrap" }, radarSvg, ivCap);
  if (!chartOn(mon, ctx)) return plain();
  const { states } = ctx.chart;
  const hist = states.includes(1) && mon.evs ? evHistogram(mon.evs, { capStat: rules?.evCapStat ?? 252, compact: !!ctx.battle }) : null;
  const mu = states.includes(2) ? typeRadar(catalog.species[String(mon.speciesId)], catalog, { compact: !!ctx.battle }) : null;
  if (!hist && !mu) return plain();
  const w = el("div", { class: "radar-wrap swap", role: "button", tabindex: 0, "aria-label": ctx.t("chart.swap") }, radarSvg, hist, mu,
    ivCap, hist ? el("div", { class: "chart-total muted ev-total" }, evTotal(mon.evs, rules?.evCapTotal ?? 510)) : null,
    mu ? el("div", { class: "chart-total muted mu-total" }, ctx.t("matchups.title")) : null);
  w.addEventListener("click", () => ctx.chart.onNext());
  w.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ctx.chart.onNext(); } });
  return w;
}
// the damage radar in the chart's box, its title as the caption under it
const matchupWrap = (sp, catalog, t, compact) => {
  const chart = typeRadar(sp, catalog, { compact });
  return chart ? el("div", { class: "radar-wrap mu-wrap" }, chart, el("div", { class: "chart-total muted mu-cap" }, t("matchups.title"))) : null;
};

// A trainer's Pokemon (IVs unknown): in the radar's place a radar of the damage it takes, one
// vertex per attacking type (the game's order, "???" left out): the factor on a log scale, center
// x0, then rings x1/4, x1/2, x1 (solid), x2, x4; a vertex not x1 gets a dot colored like the
// moves' x column (green: good for you). Labels: the type's first three letters in its color.
const MATCHUP_STEPS = [0, 0.25, 0.5, 1, 2, 4];
// the dots' color: less damage taken = green, more = red, through yellow at ×1 (no dot there)
export const DAMAGE_TIERS = { 0: "A+", 0.25: "B+", 0.5: "C+", 2: "D-", 4: "E-" };
export function typeRadar(sp, catalog, { compact = false } = {}) {
  if (!sp || !catalog.typeChart) return null;
  // (its own box, tight around the labels: the caption under it sits at a fixed distance)
  const [R, LABEL, box] = compact ? [78, 98, "-120 -107 240 213"] : [88, 110, "-134 -119 268 237"];
  const types = catalog.types.map((name, id) => ({ id, name })).filter((x) => x.id !== 9);
  const n = types.length, step = (k) => (k / (MATCHUP_STEPS.length - 1)) * R;
  const at = (i, r) => {
    const a = (i * 360 / n - 90) * Math.PI / 180;
    return [Math.round(r * Math.cos(a) * 10) / 10, Math.round(r * Math.sin(a) * 10) / 10];
  };
  const factors = types.map((x) => typeFactor(catalog.typeChart, x.id, sp.types));
  const radius = (f) => step(Math.max(0, MATCHUP_STEPS.indexOf(f)));
  const points = factors.map((f, i) => at(i, radius(f)).join(",")).join(" ");
  const ring = (k) => svg("circle", { class: "grid" + (MATCHUP_STEPS[k] === 1 ? " one" : " ring"), cx: 0, cy: 0, r: step(k) });
  return svg("svg", { class: "radar types-radar" + (compact ? " compact" : ""), viewBox: box, role: "img" },
    [1, 2, 3, 4, 5].map(ring),
    types.map((_, i) => { const [x, y] = at(i, R); return svg("line", { class: "grid", x1: 0, y1: 0, x2: x, y2: y }); }),
    svg("polygon", { class: "poly mu", points }),
    factors.map((f, i) => {
      if (f === 1) return null;
      const [x, y] = at(i, radius(f));
      return svg("circle", { class: "mu-dot " + tierClass(DAMAGE_TIERS[f]), cx: x, cy: y, r: compact ? 3.5 : 3 });
    }),
    types.map((x, i) => {
      const [lx, ly] = at(i, LABEL);
      return svg("text", { class: `label tlabel type-${typeSlug(x.name)}`, x: lx, y: ly }, x.name.slice(0, 3).toUpperCase());
    }));
}

// ♂ / ♀ after the name, colored as in the game
const genderMark = (g) => (g ? el("span", { class: "gender " + g, title: g }, g === "male" ? "♂" : "♀") : null);

// Card header: icon with the National Dex number and the status under it | species name (nickname small, if different) with the
// type badges under it | level with the nature under it ("Name (+X -Y)"); then the HP bar and
// (own Pokemon) the EXP bar.
function cardHeader(mon, ctx) {
  const { snap, t } = ctx;
  const sp = snap.catalog.species[String(mon.speciesId)];
  const name = speciesName(snap, mon.speciesId);
  const url = ctx.icons?.(iconName(mon)) ?? null;
  const hp = ctx.battle?.hp ?? mon.hp ?? null; // on the field: the battle's live HP
  const tags = [mon.isEgg && t("tag.egg"), mon.pokerus?.daysLeft > 0 && t("tag.pokerus"),
    mon.pokerus?.strain > 0 && mon.pokerus?.daysLeft === 0 && t("tag.pokerusCured")].filter(Boolean);
  const eff = natureEffect(mon.natureId);
  const form = formName(snap.catalog, mon);
  const who = [el("strong", { "data-species": sp ? mon.speciesId : null }, name), genderMark(genderOf(mon.pid, sp?.genderRatio)),
    isShiny(mon.pid, mon.otId) ? el("span", { class: "shiny", title: "Shiny" }, "★") : null];
  return el("header", { class: "card-head" },
    el("div", { class: "icon-col" },
      fieldDot(monIcon(url, markOf(mon, ctx.icons)), ctx),
      sp?.nationalDex ? el("span", { class: "dex" }, "#" + String(sp.nationalDex).padStart(3, "0")) : null,
      // on the field the battle copy is the truth (null there = healthy); its room is
      // always kept, so a status appearing doesn't push the card's content down
      mon.isEgg ? null : el("span", { class: "head-status" }, statusBadge(ctx.battle ? ctx.battle.status : mon.status, hp))),
    el("div", { class: "names" },
      // (with a form: one line, where the form's name gives way)
      el("div", { class: "name" }, form ? el("span", { class: "with-form" }, who, el("span", { class: "form", title: form }, form)) : who,
        // (an egg's nickname is the game's placeholder, in Japanese)
        !mon.isEgg && mon.nickname && mon.nickname !== name ? el("span", { class: "nick" }, mon.nickname) : null,
        tags.map((x) => el("span", { class: "tag" }, x))),
      sp ? el("div", { class: "types" }, sp.types.map((id) => typeBadge(snap.catalog.types[id]))) : null),
    el("div", { class: "lvl-col" },
      mon.level != null ? el("div", { class: "level" }, `Lv.${mon.level}`) : null,
      el("div", { class: "nature" }, el("strong", { style: natureStyle(ranksOf(mon, snap.catalog, snap.game)?.[mon.natureId]) }, NATURES[mon.natureId]),
        eff ? [" ", el("span", { class: "nature-eff" }, `(+${STAT_LABELS[eff.up]} -${STAT_LABELS[eff.down]})`)] : null)),
    hp && !mon.isEgg ? hpBlock(hp, barKey(mon, ctx)) : null,
    ctx.own && mon.exp && !mon.isEgg ? expBlock(mon.exp, t, barKey(mon, ctx), mon.level) : null,
    mon.isEgg && !mon.waiting ? hatchBlock(mon, snap, t) : null,
    ctx.daycare && !mon.isEgg ? daycareLine(ctx.daycare, t) : null,
    itemLine(mon, snap, t));
}
// A Day Care's Pokemon: under the EXP bar, the steps walked (exact) on the left and the fee to
// take it back on the right (they change together with the bar)
function daycareLine({ steps, cost }, t) {
  return el("div", { class: "nature daycare-line" },
    el("span", {}, el("strong", {}, t("daycare.steps")), " ", el("span", { class: "nature-eff" }, steps.toLocaleString("en-US"))),
    cost != null ? el("span", {}, el("strong", {}, t("daycare.cost")), " ", el("span", { class: "nature-eff" }, `${cost.toLocaleString("en-US")}₽`)) : null);
}


// One card per Pokemon. Always the same five sections in the same order
// (header, charts, table, facts, analysis; an empty slot when a section is
// missing), so that cards side by side (CSS subgrid, see styles.css) show
// each section at the same height.
// ctx: { snap, t, own: bool (party), battle: active entry or null (on the field),
//        rival: the opposing active entry (singles; for the hit chances),
//        trainer: bool (opponent of a trainer battle), pokerusNote: bool,
//        icons: (id) => image URL or null, analysisGroup: "own"|"wild",
//        analysisOpen: bool (that group's state), onToggleAnalysis(),
//        radarHidden: bool (no room for the radar: tiers in the IV row instead) }
// Opponents: only the Stats row in the table; in trainer battles also no IV
// radar and no analysis (the stage chart stays).
export const CARD_SECTIONS = 5;
// The back of a card (the flip button turns it; the header stays): the moves
// and where the Pokemon comes from.
const HIDDEN_POWER = 237, RETURN = 216, FRUSTRATION = 218;
// growth rates by a species' growthRate (the game's order); their i18n key
export const GROWTH = ["Medium Fast", "Erratic", "Fluctuating", "Medium Slow", "Fast", "Slow"];
export const GROWTH_KEY = ["mediumFast", "erratic", "fluctuating", "mediumSlow", "fast", "slow"];
const GAMES = { 1: "Sapphire", 2: "Ruby", 3: "Emerald", 4: "FireRed", 5: "LeafGreen", 15: "Colosseum/XD",
  7: "HeartGold", 8: "SoulSilver", 10: "Diamond", 11: "Pearl", 12: "Platinum", 20: "White", 21: "Black" };
// met locations that aren't map sections (Gen 3)
const MET_SPECIAL = { 253: "met.giftEgg", 254: "met.trade", 255: "met.fateful" };
// the damage factor of a move on the field (STAB x type chart): 0, .25, .375, .5, .75,
// 1, 1.5, 2, 3, 4, 6 (the column's header says ×; no 0 before the point)
export const factorText = (f) => String(f).replace(/^0\./, ".");
// colored on the grades' scale: x0 red (E-) up to x4 green (A+), evenly; x6 purple (S, "ideal")
const FACTOR_TIERS = { 0: "E-", 0.25: "E+", 0.375: "D-", 0.5: "D+", 0.75: "C-", 1: "C+", 1.5: "B-", 2: "B+", 3: "A-", 4: "A+", 6: "S" };
function movesTable(mon, ctx, compact = false) {
  const { snap, t } = ctx;
  const catalog = snap.catalog, rules = snap.game?.rules;
  const sp = catalog.species[String(mon.speciesId)];
  const moves = ctx.battle?.moves ?? mon.moves ?? [];
  // on the field: STAB x the type chart against each Pokemon of the other side on the field
  // (doubles: one column each, headed by its icon, left to right as on the game's screen)
  const targets = (ctx.targets ?? (ctx.rival ? [ctx.rival] : [])).map((x) => {
    const m = monOf(snap, x);
    const types = m ? catalog.species[String(m.speciesId)]?.types : null;
    return types ? { mon: m, types } : null;
  }).filter(Boolean);
  const vs = catalog.typeChart ? targets : [];
  // (a column per Pokemon of the other side on the field, headed by its icon; singles too)
  const vsHead = () => vs.map((v) => el("th", { class: "num vs" }, el("img", { class: "vs-icon", alt: "", src: ctx.icons?.(iconName(v.mon), true) ?? "" })));
  const cats = ctx.category ?? true; // (a setting)
  const labels = () => [cats ? el("th", {}, t("move.cat")) : null, el("th", { class: "num" }, t("move.pow")),
    el("th", { class: "num" }, t("move.acc")), el("th", { class: "num" }, t("move.pp")), vsHead()];
  const rows = moves.map((m) => {
    const info = catalog.moves?.[String(m.id)];
    let type = info?.type, power = info?.power;
    if (m.id === HIDDEN_POWER && mon.ivs) { const hp = hiddenPower(mon.ivs); type = hp.typeId; power = hp.power; }
    // (their power comes from the friendship: 10 x friendship / 25, Frustration from 255 - it)
    if ((m.id === RETURN || m.id === FRUSTRATION) && mon.friendship != null && !mon.isEgg) {
      power = Math.floor(10 * (m.id === RETURN ? mon.friendship : 255 - mon.friendship) / 25);
    }
    const special = type == null || !power ? null : m.id === HIDDEN_POWER ? isHiddenPowerSpecial(type, rules) : isSpecialMove(info, rules);
    // (nothing where there is no value: status moves, moves that never miss)
    const cat = special == null ? "" : special ? "SpA" : "Atk";
    const pow = power == null ? "?" : power === 0 ? "" : power === 1 ? t("move.varies") : String(power);
    const acc = info == null ? "?" : info.accuracy === 0 ? "" : String(info.accuracy);
    const pp = ppState(m.pp, m.ppMax);
    const stab = sp?.types.includes(type) ? 1.5 : 1;
    const mult = vs.map((v) => {
      if (!power) return el("td", {});
      const f = typeFactor(catalog.typeChart, type, v.types) * stab;
      return el("td", { class: "num factor " + (FACTOR_TIERS[f] ? tierClass(FACTOR_TIERS[f]) : "") }, factorText(f));
    });
    const badge = type != null ? typeBadge(catalog.types[type]) : null, name = info?.name ?? `#${m.id}`;
    const values = [cats ? el("td", { class: "muted" }, cat) : null, el("td", { class: "num" }, pow), el("td", { class: "num" }, acc),
      el("td", { class: "num" + (pp ? " pp-" + pp : "") }, `${m.pp}/${m.ppMax ?? "?"}`), mult];
    // compact (a doubles tile): the move's name on a row of its own, then the labels, then the values
    return compact
      ? [el("tr", { class: "mv-name" }, el("td", { colspan: (cats ? 4 : 3) + vs.length }, badge, " ", el("span", { class: "move-name" }, name))),
        el("tr", { class: "mv-labels" }, labels()), el("tr", { class: "mv-values" }, values)]
      : el("tr", {}, el("td", {}, badge), el("td", { class: "move-name" }, name), values);
  });
  const head = compact ? null : el("tr", {}, el("th", {}), el("th", {}), labels());
  return el("table", { class: "moves" + (compact ? " compact" : "") }, el("tbody", {}, head, rows));
}
// the day it was met (Gen 4+: "2026-12-24"), on its own line under the place
function metDate(o, t) {
  const [y, m, d] = (o.metDate ?? "").split("-").map(Number);
  const month = t("date.months").split(" ")[m - 1];
  return month && d ? el("span", { class: "met-date muted" }, `${d} ${month} ${y}`) : null;
}
// The Details: OT, where it was met, its ball and game, its friendship (own Pokemon: the
// player's or received; an opponent's say nothing, the game makes them up: Growth only)
export function originList(mon, ctx) {
  const { snap, t } = ctx;
  const o = mon.origin;
  if (!o || !ctx.own) return el("dl", { class: "facts origin" }, growthRow(mon, ctx));
  const place = MET_SPECIAL[o.metLocation] ? t(MET_SPECIAL[o.metLocation])
    : snap.catalog.locations?.[String(o.metLocation)] ?? `#${o.metLocation}`;
  // (an egg: met where it hatches, not known yet)
  const met = mon.isEgg ? t("met.egg") : o.metLevel === 0 ? t("met.hatched", { place }) : t("met.at", { level: o.metLevel, place });
  const tid = String((mon.otId ?? 0) & 0xFFFF).padStart(5, "0");
  return el("dl", { class: "facts origin" },
    el("dt", {}, t("origin.ot")), el("dd", {}, el("span", { class: o.otFemale ? "ot-f" : "ot-m" }, o.otName),
      el("span", { class: "muted" }, `  ID ${tid}`)),
    el("dt", {}, t("origin.met")), el("dd", {}, met, metDate(o, t)),
    el("dt", {}, t("origin.ball")), el("dd", {}, snap.catalog.items?.[String(o.ball)] ?? `#${o.ball}`),
    o.game != null ? [el("dt", {}, t("origin.game")), el("dd", {}, GAMES[o.game] ?? `#${o.game}`)] : null,
    friendshipRow(mon, ctx),
    growthRow(mon, ctx));
}
// Friendship (not an egg's: that byte counts its cycles), and under it what it means when the
// species evolves by it (read from the evolution table: 1 friendship, 2 "day", 3 "night";
// what day and night are depends on the game: rules.timeEvolutions)
const FRIENDSHIP_EVOLVES = 220;
const EVO_FRIENDSHIP = { 1: null, 2: "day", 3: "night" };
function friendshipRow(mon, { snap, t }) {
  if (mon.isEgg || mon.friendship == null) return null;
  const f = mon.friendship;
  const time = snap.game?.rules?.timeEvolutions ?? null;
  const evos = (snap.catalog.species[String(mon.speciesId)]?.evolutions ?? [])
    .filter((e) => e.method in EVO_FRIENDSHIP && !(EVO_FRIENDSHIP[e.method] && (time === "none" || time == null)));
  let note = null;
  if (evos.length) {
    const when = (e) => (EVO_FRIENDSHIP[e.method] ? t(`friendship.${time}.${EVO_FRIENDSHIP[e.method]}`) : null);
    const targets = evos.some(when)
      ? evos.map((e, i) => [i ? ", " : "", nameLink(snap, e.target), when(e) ? ` ${when(e)}` : ""])
      : null;
    note = f >= FRIENDSHIP_EVOLVES
      ? richText(t, targets ? "friendship.readyTo" : "friendship.ready", { targets })
      : richText(t, targets ? "friendship.toGoTo" : "friendship.toGo", { targets }, { need: FRIENDSHIP_EVOLVES, left: FRIENDSHIP_EVOLVES - f });
  }
  return [el("dt", {}, t("origin.friendship")), el("dd", { class: "growth" }, `${f} / 255`,
    note ? el("span", { class: "muted" }, note) : null)];
}
// the species' growth rate; under it its total EXP at Lv.100 (a kept catalog may not
// have it) and what the rate means
export function growthRow(mon, { snap, t }) {
  const g = snap.catalog.species[String(mon.speciesId)]?.growthRate;
  if (GROWTH[g] == null) return null;
  const max = snap.catalog.expMax?.[g];
  return [el("dt", {}, t("origin.growth")), el("dd", { class: "growth" }, GROWTH[g],
    max != null ? el("span", { class: "muted" }, t("growth.toMax", { exp: max.toLocaleString("en-US") })) : null,
    el("span", { class: "muted" }, t(`growth.${GROWTH_KEY[g]}`)))];
}
// (a trainer's Pokemon: no Details, the moves alone; a wild one's keep its Growth)
function cardBack(mon, ctx, result) {
  const { t } = ctx;
  const details = !ctx.own && ctx.trainer ? null
    : [el("h4", { class: "back-title" }, t("back.details")), originList(mon, ctx)];
  return el("div", { class: "card-back" }, details,
    el("h4", { class: "back-title" }, t("back.moves")), movesTable(mon, ctx), result ? analysisBack(result, mon, ctx) : null);
}
// the round button at the card's bottom right that turns it
function flipButton(ctx) {
  const icon = svg("svg", { viewBox: "0 0 24 24", width: 18, height: 18, "aria-hidden": "true" },
    svg("path", { d: "M4 12a8 8 0 0 1 13.7-5.6L20 8.7M20 3.5v5.2h-5.2M20 12a8 8 0 0 1-13.7 5.6L4 15.3M4 20.5v-5.2h5.2",
      fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  const b = el("button", { type: "button", class: "flip-btn", "aria-label": ctx.t("card.flip"),
    "aria-pressed": String(!!ctx.flipped) }, icon);
  b.addEventListener("click", () => ctx.onFlip?.());
  return b;
}

// The egg waiting at a Day Care: one side only (nothing to turn), under the header its
// Details (OT, Met, Ball, Growth, the steps it needs to hatch, its ability) and the moves it
// would get; no charts (its IVs are decided when it is collected)
function waitingCard(mon, label, ctx) {
  const { snap, t } = ctx;
  const sp = snap.catalog.species[String(mon.speciesId)];
  const ability = abilityOf(snap.catalog, mon);
  const details = originList(mon, ctx);
  details.append(
    el("dt", {}, t("origin.hatch")), el("dd", {}, t("hatch.about", { steps: hatchProgress(mon, snap).steps.toLocaleString("en-US") })),
    ...(ability ? [el("dt", {}, t("fact.ability")), el("dd", {}, el("strong", {}, ability.name), hiddenTag(ability, t), ` — ${ability.description}`)] : []));
  const firstType = sp ? snap.catalog.types[sp.types[0]] : null;
  return el("article", { class: "card waiting-egg" + (firstType ? ` type-${typeSlug(firstType)}` : ""), "aria-label": label },
    cardHeader(mon, ctx),
    el("div", { class: "card-wait" },
      el("h4", { class: "back-title" }, t("back.details")), details,
      el("h4", { class: "back-title" }, t("back.moves"), el("span", { class: "muted back-note" }, `(${t("back.ifCollectedNow")})`)),
      movesTable(mon, ctx)));
}

// --- the analysis of a Pokemon (lib/judge.js) ---
// orange to green; 99 and 100: the "ideal" purple
const markColor = (v) => (Math.round(v) >= 99 ? "var(--ideal)" : `hsl(${Math.round(28 + 1.2 * v)} 72% 60%)`);
export const pctMark = (v, text = `${Math.round(v)}%`) => el("b", { class: "pct", style: `color:${markColor(v)}` }, text);
// how many of its species a specimen beats (0 to 1): never all of them, never none
export const shareText = (v) => (v >= 0.995 ? ">99%" : v < 0.005 ? "<1%" : `${Math.round(100 * v)}%`);
export const share = (v) => pctMark(100 * v, shareText(v));
// the overall verdict in short: that percentage, its letter, or both (a setting, ctx.center)
const verdictLines = (j, ctx) => (!j?.grade ? undefined : ctx.center === "grade" ? [j.tier]
  : ctx.center === "both" ? [j.tier, shareText(j.grade.beats)] : [shareText(j.grade.beats)]);
const verdictText = (j, ctx) => verdictLines(j, ctx)?.join(" ") ?? null;
// a nature by its place among the 25 (species.js natureRanks): red the worst, yellow as a neutral one, green, the best "ideal" purple
export function natureStyle(v) {
  return v == null ? null : `color:${v > 1 ? "var(--ideal)" : `hsl(${Math.round(v < 0 ? 55 * (1 + v) : 55 + 75 * v)} 72% 60%)`}`;
}
// a species' name in a text: a tap opens it in the Atlas (main.js)
export const nameLink = (snap, id) => el("span", { "data-species": id }, snap.catalog.species[String(id)]?.name ?? `#${id}`);
// a text with elements in its {places}
export const richText = (t, key, parts, params) => t(key, params).split(/\{(\w+)\}/).map((x, i) => (i % 2 ? parts[x] ?? `{${x}}` : x));
const bold = (text) => el("b", {}, text);
export const trainText = (j, and = " + ") => [j.first.map((k) => STAT_LABELS[k]).join("/"), j.second && STAT_LABELS[j.second]].filter(Boolean).join(and);

// (named: the nature's name as the page writes it)
export function natureLine(j, mon, t, named = bold(NATURES[mon.natureId])) {
  const g = j.grade, parts = { nature: named, best: bold(NATURES[g.bestNature]), neutral: share(g.neutral), top: share(g.withBest) };
  const effect = natureEffectOn(j, mon.natureId);
  return richText(t, "qa.nature." + (effect === "none" && natureEffect(mon.natureId) ? "little" : effect), parts);
}
export function ivLine(j, mon, t) {
  const [stat, beats] = Object.entries(j.grade.with31).sort((a, b) => b[1] - a[1])[0] ?? [];
  return !stat || beats - j.grade.beats < 0.01 ? t("qa.ivs.none")
    : richText(t, "qa.ivs.cost", { stat: bold(`${STAT_LABELS[stat]} ${mon.ivs[stat]}`), pct: share(beats) });
}
// the front: the grade, what to train, what its nature and its IVs do for the grade
function quickAnalysis(j, mon, { snap, t }) {
  const name = (x) => nameLink(snap, x.final), g = j.grade, letter = (x) => el("b", { class: tierClass(x.grade.letter) }, x.grade.letter);
  return el("dl", {}, [
    ["grade", g ? richText(t, "qa.gradeOf", { letter: letter(j), pct: share(g.beats), name: name(j) }) : t("qa.noGrade")],
    ["train", bold(trainText(j))],
    g ? ["nature", natureLine(j, mon, t)] : null, g ? ["ivs", ivLine(j, mon, t)] : null,
  ].filter(Boolean).map(([k, text]) => [el("dt", {}, t("qa.l." + k)), el("dd", { class: k === "train" ? "qa-train" : null }, text)]));
}
// the back: the whole of it, in sections closed at first (open or closed for every card alike)
const foldsOpen = new Set();
function fold(key, title, hint, content) {
  const open = foldsOpen.has(key), b = el("button", { type: "button", class: "an-header", "aria-expanded": String(open) },
    el("span", { class: "chev", "aria-hidden": "true" }, "▸"), el("span", {}, title), el("span", { class: "hint" }, hint));
  const box = el("div", { class: "back-fold" + (open ? " open" : ""), "data-fold": key }, b, el("div", { class: "an-body" }, el("div", { class: "an-inner" }, content)));
  b.addEventListener("click", () => {
    const on = !foldsOpen.delete(key);
    if (on) foldsOpen.add(key);
    for (const x of new Set([box, ...(document.querySelectorAll?.(`.back-fold[data-fold="${key}"]`) ?? [])])) {
      x.classList.toggle("open", on);
      x.children[0].setAttribute("aria-expanded", String(on));
    }
  });
  return box;
}
// The pieces of the whole analysis, for the card's back and the desktop's columns
// (ctx.onAbout(title, lines): the popup that explains what is tapped, main.js)
export function analysisPieces(j, { snap, t, onAbout }) {
  const name = snap.catalog.species[j.final].name, g = j.grade;
  // an underlined label: a tap tells what it is
  const about = (attrs, content, title, lines) => {
    const b = el("button", { type: "button", ...attrs }, content);
    b.addEventListener("click", () => onAbout?.(title, lines()));
    return b;
  };
  const tap = (text) => el("span", { class: "tapme" }, text);
  const label = (key) => about({ class: "about" }, tap(t(key)), t(key), () => [t(key + ".about", { name })]);
  const swatch = (then) => el("span", { class: "swatch" + (then ? " then" : ""), "aria-hidden": "true" });
  const meter = (key) => {
    const title = t(key === "hit" ? "atlas.hits" : "atlas.resists"), about1 = (when, v) => el("p", { class: "with-swatch" }, swatch(when === "then"),
      el("span", {}, richText(t, `qa.about.${key}.${when}`, { pct: pctMark(v[key]) }, { stats: trainText(j, t("atlas.and")) })));
    return about({ class: "about fold-meter" }, [tap(title), el("span", { class: "bar" }, el("i", { class: "then", style: `width:${j.trained[key]}%` }),
      j.now ? el("i", { style: `width:${j.now[key]}%` }) : null), pctMark(j.trained[key])], title, () => [t("qa.about." + key, { n: j.of, name }),
      j.now ? about1("now", j.now) : null, about1("then", j.trained), key === "hit" && j.move ? t("qa.about.move", { move: snap.catalog.moves[j.move.id].name }) : null]);
  };
  return { about, tap, trains: (k) => j.first.includes(k) || j.second === k,
    // the rows of a table by stat: [label, the cell of a stat]
    weights: [label("qa.weight"), (k) => (j.weights[k] ? `×${+j.weights[k].toFixed(1)}` : "–")],
    with31: g && [label("qa.with31"), (k) => (g.with31[k] != null ? share(g.with31[k]) : "–")],
    strength: () => [meter("hit"), meter("resist"),
      el("p", { class: "muted legend" }, j.now ? el("span", {}, swatch(false), t("qa.legend.now")) : null, el("span", {}, swatch(true), t("qa.legend.then")))] };
}
function analysisBack(j, mon, ctx) {
  const { snap, t } = ctx, g = j.grade, x = analysisPieces(j, ctx);
  const row = ([label, cell]) => el("tr", {}, el("th", {}, label), STAT_KEYS.map((k) => el("td", { class: "num" + (x.trains(k) ? " key" : "") }, cell(k))));
  return [el("h4", { class: "back-title" }, t("back.analysis")),
    g ? fold("grade", t("qa.l.grade"), el("b", { class: tierClass(g.letter) }, g.letter), [
      el("p", {}, richText(t, "qa.random", { count: pctMark(100 * g.beats, String(Math.min(99, Math.round(100 * g.beats)))), name: nameLink(snap, j.final) })),
      el("table", { class: "fold-table" }, el("tbody", {}, el("tr", {}, el("th", {}), STAT_KEYS.map((k) => el("th", { class: "num" }, STAT_LABELS[k]))),
        row([t("row.iv"), (k) => String(mon.ivs[k])]), row(x.weights), row(x.with31)))]) : null,
    fold("hits", t("qa.strength"), null, x.strength())];
}
// the final form it is judged as: its name opens it in the Atlas; where there are several, a button beside it
// opens the choice (ctx.onForm(mon)). short: the button without its word, where there is little room
export function finalName(j, mon, ctx, short = false) {
  const name = nameLink(ctx.snap, j.final);
  return !j.others.length || !ctx.onForm ? name : [name, formButton(ctx.t, (b) => ctx.onForm(mon, b), short)];
}
export function formButton(t, onPick, short = false) {
  const b = el("span", { class: "form-pick", role: "button", tabindex: 0, "aria-label": t("form.change"), title: t("form.change") }, short ? "▾" : `${t("form.change")} ▾`);
  const open = (e) => { e?.stopPropagation?.(); e?.preventDefault?.(); onPick(b); };
  b.addEventListener("click", open);
  b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") open(e); });
  return b;
}

export function monCard(mon, label, ctx) {
  const { snap, t } = ctx;
  const catalog = snap.catalog;
  // data that fails the game's checksum: the game's "?" icon and a title, in the card's frame
  if (mon.waiting) return waitingCard(mon, label, ctx);
  if (mon.invalid) return el("article", { class: "card invalid", "aria-label": label },
    el("div", { class: "invalid-body" }, monIcon(ctx.icons?.(0) ?? null), el("p", { class: "hint-title" }, t("mon.invalid"))));
  const sp = catalog.species[String(mon.speciesId)];
  const rules = snap.game?.rules;
  const foeOfTrainer = !ctx.own && ctx.trainer;
  // IVs unknown: a trainer's Pokemon, the egg waiting at a Day Care (decided when collected)
  const unknown = foeOfTrainer || !mon.ivs;
  const result = unknown ? null : judge(ctx.own ? mon : { ...mon, evs: null }, catalog, snap.game); // (a wild one's EVs: none yet)
  const empty = () => el("div", { class: "slot-empty" });

  // charts: IV radar; on the field a compact
  // radar with the stage chart at its right
  const ivMax = rules?.ivMax ?? 31;
  // (a trainer's Pokemon: IVs unknown, the chart without values)
  const radar = foeOfTrainer ? matchupWrap(sp, catalog, t, !!ctx.battle) : chartWrap(mon, ctx,
    ivRadar(mon.ivs, { ivMax, verdict: result?.tier ?? null, center: verdictLines(result, ctx), compact: !!ctx.battle, unknown }), unknown);
  const stages = ctx.battle
    ? (!ctx.own && !ctx.ally && safariPanel(ctx)) || stageChart(ctx.battle, t, ctx.rival ?? null, statusBadge(ctx.battle.status, ctx.battle.hp), abilityOf(snap.catalog, mon)?.id) : null;
  // (a trainer's Pokemon on the field: the damage radar above the stage chart, not beside it; an
  // ally's beside it, as on your cards: they share the row's heights)
  const viz = radar || stages
    ? el("div", { class: "viz" + (radar && stages ? " battle" + (foeOfTrainer && !ctx.ally ? " stacked" : "") : stages ? " stages-only" : "") }, radar, stages) : empty();

  // stats table: IV (wherever the radar is: own and wild Pokemon; values in
  // the tier colors, total "sum / max"), then own Pokemon EV / (Base) / Stats /
  // Pending / Next Lv., opponents (Base) / Stats only
  const rows = [
    el("tr", {}, el("th", {}), STAT_KEYS.map((k) => el("th", { class: "num" }, STAT_LABELS[k])),
      el("th", { class: "num" }, t("row.total"))),
  ];
  if (!unknown) {
    // the tiers (and the verdict under the total) are shown only when the
    // radar has no room (.card.no-radar, styles.css)
    const tierUnder = (tier, text = tier) => el("span", { class: "iv-tier " + tierClass(tier) }, text);
    const ivCells = Object.fromEntries(STAT_KEYS.map((k) => [k, [String(mon.ivs[k]), tierUnder(ivTier(mon.ivs[k]))]]));
    rows.push(statRow(t("row.iv"), ivCells, {
      extra: [`${sum(mon.ivs)} / ${6 * ivMax}`, result?.tier ? tierUnder(result.tier, verdictText(result, ctx)) : null],
      cellClass: (k) => "num " + tierClass(ivTier(mon.ivs[k])) }));
  }
  if (ctx.own && !mon.isEgg) {
    rows.push(statRow(t("row.ev"), Object.fromEntries(STAT_KEYS.map((k) => [k, mon.evs[k] > 0 ? mon.evs[k] : ""])),
      { extra: `${sum(mon.evs)} / ${rules?.evCapTotal ?? 510}` }));
  }
  // base stats (a setting, ctx.baseStats): where the EV row is (opponents: before Stats), their total aside
  if (ctx.baseStats && sp?.baseStats) rows.push(statRow(t("row.base"), sp.baseStats, { extra: String(sum(sp.baseStats)) }));
  // PC Pokemon (ctx.box): the game stores no stats there; it computes them when
  // the Pokemon is withdrawn, from these same values: shown computed
  const stats = mon.stats ?? (ctx.box && sp && mon.ivs && mon.level
    ? calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level, mon.natureId, rules) : null);
  if (stats) rows.push(statRow(t("row.stats"), stats));
  if (ctx.own && stats && sp && !mon.isEgg) {
    // Pending (party only: a PC Pokemon gets its stats recomputed when withdrawn)
    if (mon.stats) {
      const next = calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level, mon.natureId, rules);
      // only what the next recalculation adds: "+N" in green ("-N" in red: EV-lowering
      // berries), nothing where the stat doesn't change
      const delta = Object.fromEntries(STAT_KEYS.map((k) => {
        const d = next[k] - mon.stats[k];
        return [k, d > 0 ? `+${d}` : d < 0 ? `${d}` : ""];
      }));
      rows.push(statRow(t("row.pending"), delta, { cellClass: (k, v) =>
        "num" + (v.startsWith("+") ? " up" : v.startsWith("-") ? " down" : "") }));
    }
    const maxLevel = rules?.maxLevel ?? 100;
    if (mon.level < maxLevel) {
      rows.push(statRow(t("row.nextLevel", { level: mon.level + 1 }),
        calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level + 1, mon.natureId, rules)));
    }
  }
  const table = rows.length > 1
    ? el("div", { class: "table-wrap" }, el("table", { class: "stats" }, el("tbody", {}, rows))) : empty();

  const hp = unknown ? null : hiddenPower(mon.ivs); // (a trainer's: it would come from the IVs, not shown)
  const ability = abilityOf(catalog, mon);
  const facts = el("dl", { class: "facts" },
    hp ? [el("dt", {}, t("fact.hiddenPower")), el("dd", {}, `${catalog.types[hp.typeId] ?? "#" + hp.typeId} ${hp.power}`)] : null,
    ability ? [el("dt", {}, t("fact.ability")), el("dd", {}, el("strong", {}, ability.name), hiddenTag(ability, t), ` — ${ability.description}`)] : null,
    !ctx.own && !ctx.ally && sp ? [el("dt", {}, t("fact.yield")), el("dd", {}, evYieldText(sp.evYield, t),
      ctx.pokerusNote && sum(sp.evYield) > 0 ? el("span", { class: "muted" }, ` (${t("fact.yieldPokerus")})`) : null)] : null);

  // collapsible: the header line is the toggle (one shared state for every card of its group, see
  // main.js), the body opens with an animation
  const open = !!ctx.analysisOpen;
  const analysis = result ? el("div", { class: "analysis" + (open ? " open" : ""), "data-group": ctx.analysisGroup ?? null },
    el("button", { type: "button", class: "an-header", "aria-expanded": String(open) },
      el("span", { class: "chev", "aria-hidden": "true" }, "▸"), el("span", {}, richText(t, "qa.title", { name: finalName(result, mon, ctx, true) }))),
    el("div", { class: "an-body" }, el("div", { class: "an-inner" }, quickAnalysis(result, mon, ctx))))
    : empty();
  if (result) analysis.children[0].addEventListener("click", () => ctx.onToggleAnalysis?.());

  // first type as a class: the card's tint (styles.css)
  const firstType = sp ? catalog.types[sp.types[0]] : null;
  const typeClass = firstType ? ` type-${typeSlug(firstType)}` : "";
  // (a fainted Pokemon's full card keeps its colors, to be read easily: only the FNT badge says it;
  // the Battle screen's cards and the icons elsewhere go grey)
  const noRadar = radar && ctx.radarHidden ? " no-radar" : "";
  // the front's sections (children 2-5) turn away when the card is flipped (one shared state, main.js)
  const back = ctx.onFlip ? [cardBack(mon, ctx, result), flipButton(ctx)] : [];
  const flipped = ctx.onFlip && ctx.flipped ? " flipped" : "";
  return el("article", { class: "card" + typeClass + noRadar + flipped + chartClass(mon, ctx),
    "data-flip": ctx.onFlip ? ctx.flipGroup ?? null : null, ...chartAttrs(mon, ctx) }, cardHeader(mon, ctx), viz, table, facts, analysis, back);
}

// Battle screen, your Pokemon: its EVs under the stage chart, as a one-row table (stat names
// over the values, 0 muted) with "sum / max EVs" centered under it
export function evStrip(mon, rules) {
  if (!mon.evs) return null;
  return el("div", { class: "ev-strip" },
    el("table", {}, el("tr", {}, STAT_KEYS.map((k) => el("th", {}, STAT_LABELS[k]))),
      el("tr", {}, STAT_KEYS.map((k) => el("td", { class: mon.evs[k] > 0 ? null : "muted" }, String(mon.evs[k] ?? 0))))),
    el("div", { class: "ev-caption muted" }, evTotal(mon.evs, rules.evCapTotal ?? 510)));
}
// …and when the chart above shows the EVs (singles), the IVs in their place: the values
// in their tiers' colors, "IVs" under them
export function ivStrip(mon, rules) {
  if (!mon.ivs) return null;
  return el("div", { class: "ev-strip iv-strip" },
    el("table", {}, el("tr", {}, STAT_KEYS.map((k) => el("th", {}, STAT_LABELS[k]))),
      el("tr", {}, STAT_KEYS.map((k) => el("td", { class: tierClass(ivTier(mon.ivs[k])) }, String(mon.ivs[k]))))),
    el("div", { class: "ev-caption muted" }, ivTotal(mon.ivs, rules.ivMax ?? 31)));
}
// the damage taken as compact as those: only the types that don't do x1, the weaknesses (from the
// highest factor) over the resistances (from the lowest: immunities first); a factor other than x2 / x1/2
// beside the type, in the color of the radar's dots
export function damageStrip(sp, catalog, t) {
  if (!sp || !catalog.typeChart) return null;
  const all = catalog.types.map((name, id) => ({ id, name, f: typeFactor(catalog.typeChart, id, sp.types) })).filter((x) => x.id !== 9 && x.f !== 1);
  const mark = { 4: "×4", 0.25: "×¼", 0: "×0" };
  const row = (label, list) => [el("span", { class: "muted" }, t(label)), el("span", { class: "mu-types" }, list.length ? list.map((x) =>
    el("span", { class: `mu-type type-${typeSlug(x.name)}` }, el("b", {}, x.name.slice(0, 3).toUpperCase()), mark[x.f] ? el("small", { class: tierClass(DAMAGE_TIERS[x.f]) }, mark[x.f]) : null)) : "–")];
  return el("div", { class: "ev-strip mu-strip" },
    el("div", { class: "mu-rows" }, row("matchups.weak", all.filter((x) => x.f > 1).sort((a, b) => b.f - a.f)),
      row("matchups.resists", all.filter((x) => x.f < 1).sort((a, b) => a.f - b.f))),
    el("div", { class: "ev-caption muted" }, t("matchups.title")));
}
// Battle screen, doubles: under the stages of a tile one of those small tables, a tap for the next
// (ctx.strip: { show, onNext(kind) }): yours IVs, EVs, damage taken; a wild one's IVs, damage taken;
// a trainer's (an ally's too) damage taken
export function stripKinds(own, trainer) { return own ? ["iv", "ev", "dmg"] : trainer ? ["dmg"] : ["iv", "dmg"]; }
function tileStrip(mon, sp, ctx) {
  const rules = ctx.snap.game?.rules ?? {};
  const make = { iv: () => ivStrip(mon, rules), ev: () => evStrip(mon, rules), dmg: () => damageStrip(sp, ctx.snap.catalog, ctx.t) };
  const all = stripKinds(ctx.own, ctx.trainer).map((k) => ({ k, e: make[k]() })).filter((x) => x.e);
  if (!all.length) return null;
  for (const { k, e } of all) e.setAttribute("data-k", k);
  const show = all.some((x) => x.k === ctx.strip?.show) ? ctx.strip.show : all[0].k, can = all.length > 1;
  const box = el("div", { class: "tstrip" + (can ? " can" : ""), "data-show": show, ...(can ? { role: "button", tabindex: 0, "aria-label": ctx.t("desk.nextChart") } : {}) }, all.map((x) => x.e));
  if (can) {
    const next = (e) => {
      e?.stopPropagation?.(); // (the rest of the tile opens the card)
      const k = all[(all.findIndex((x) => x.k === box.getAttribute("data-show")) + 1) % all.length].k;
      box.setAttribute("data-show", k);
      ctx.strip?.onNext(k);
    };
    box.addEventListener("click", next);
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); next(e); } });
  }
  return box;
}
const withEvs = (stages, mon, ctx) => {
  if (!stages || !ctx.own) return stages;
  // the totals as captions ("sum / max EVs"; singles: lined up with the chart's)
  const rules = ctx.snap.game?.rules ?? {};
  const evs = evStrip(mon, rules);
  if (evs && ctx.chart?.states.includes(3)) stages.append(el("div", { class: "strip-swap" }, evs, ivStrip(mon, rules)));
  else if (evs) stages.append(evs);
  return stages;
};

// Battle screen, singles: a stripped-down card (same header, styles and
// sizes as monCard): header (with HP/EXP bars and the WILD/Trainer line),
// compact IV radar (not for a trainer's Pokemon) with the stage chart at its
// right, the opponent's EV yield. When the radar has no room (ctx.radarHidden,
// main.js) the IV verdict is written in its place. The card is a button:
// onOpen() shows the full card.
export function battleCard(mon, ctx, onOpen) {
  const { snap, t } = ctx;
  const catalog = snap.catalog;
  const sp = catalog.species[String(mon.speciesId)];
  const foeOfTrainer = !ctx.own && ctx.trainer;
  const result = foeOfTrainer ? null : judge(mon, catalog, snap.game), verdict = result?.tier ?? null;
  const radar = foeOfTrainer ? matchupWrap(sp, catalog, t, true) : chartWrap(mon, ctx,
    ivRadar(mon.ivs, { ivMax: snap.game?.rules?.ivMax ?? 31, verdict, center: verdictLines(result, ctx), compact: true, unknown: foeOfTrainer }), foeOfTrainer);
  const fallback = verdict ? el("div", { class: "iv-fallback" }, el("span", { class: "muted" }, "IV"),
    el("span", { class: tierClass(verdict) }, verdictText(result, ctx))) : null;
  const stages = (ctx.onField && !ctx.own && !ctx.ally && safariPanel(ctx)) || withEvs(ctx.battle ? stageChart(ctx.battle, t, ctx.rival ?? null, statusBadge(ctx.battle.status, ctx.battle.hp), abilityOf(snap.catalog, mon)?.id) : null, mon, ctx);
  const viz = el("div", { class: "viz" + (stages ? " battle" : "") }, radar, fallback, stages);
  // the back (ctx.onFlip: the Battle screen's own state): the moves only, behind the charts
  const flip = !!ctx.onFlip;
  const body = el("div", { class: "bc-body" }, viz, flip ? el("div", { class: "bc-back" }, movesTable(mon, ctx)) : null);
  // the footer: the ability's name (its description is on the full card), the opponent's EV
  // yield; the turn arrow in the middle
  const facts = tileFooter(mon, sp, ctx, flip ? flipButton(ctx) : null);
  const firstType = !mon.isEgg && sp ? catalog.types[sp.types[0]] : null;
  const hpNow = ctx.battle?.hp ?? mon.hp;
  // (a button-like element, not a <button>: the turn arrow inside is a real button)
  const b = el("div", { role: "button", tabindex: 0, class: "card bcard" + (firstType ? ` type-${typeSlug(firstType)}` : "")
    + (hpNow?.current === 0 ? " fainted" : "") + (radar && ctx.radarHidden ? " no-radar" : "") + (flip && ctx.flipped ? " flipped" : "") + chartClass(mon, ctx),
  "data-flip": flip ? ctx.flipGroup ?? null : null, ...chartAttrs(mon, ctx) },
  cardHeader(mon, ctx), body, facts);
  // (the turn arrow and the IV/EV chart have their own tap)
  b.addEventListener("click", (e) => { if (!e?.target?.closest?.(".flip-btn, .radar-wrap.swap")) onOpen?.(); });
  b.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target === b) { e.preventDefault(); onOpen?.(); }
  });
  return b;
}

// Battle screen, doubles: one compact tile per Pokemon on the field (the whole
// battle fits the screen). At the top the header: icon | name, gender, shiny |
// IV verdict in the top right corner (your Pokemon and a wild one) / nature, level; types (only when
// the tile is wide, styles.css); the HP and (yours) EXP bars; the opponent's
// WILD / Trainer line. Then the stage chart with the status (centered in the
// room left; at the right of the rest in a wide tile). The opponent's EV
// yield is a centered footer.
// The whole tile is a button: onOpen() shows the full card.
// ctx: { snap, t, own, battle: active entry, rival: opposing active entry or
//        null, trainer: bool (opponent of a trainer battle), pokerusNote, icons }
export function battleTile(mon, ctx, onOpen) {
  const { snap, t } = ctx;
  const catalog = snap.catalog;
  const sp = catalog.species[String(mon.speciesId)];
  const name = speciesName(snap, mon.speciesId);
  const url = ctx.icons?.(iconName(mon)) ?? null;
  const hp = ctx.battle?.hp ?? mon.hp ?? null;
  const firstType = sp ? catalog.types[sp.types[0]] : null;
  const flip = !!ctx.onFlip;
  const stages = ctx.battle ? stageChart(ctx.battle, t, ctx.rival ?? null, statusBadge(ctx.battle.status, ctx.battle.hp), abilityOf(snap.catalog, mon)?.id) : null;
  if (stages) stages.append(...[tileStrip(mon, sp, ctx)].filter(Boolean));
  const exp = hp && ctx.own && mon.exp ? expBlock(mon.exp, t, barKey(mon, ctx), mon.level)
    : ctx.ally ? expPlace() : null;
  const result = !ctx.own && !ctx.trainer && mon.ivs ? judge(mon, catalog, snap.game) : null, grade = result?.tier;
  // the held item's line: an ally's in the place of the EXP bar; when the other one on the field
  // has the line (ctx.itemRoom), its room is kept, so the two tiles stay lined up
  const item = itemLine(mon, snap, t), itemInExp = ctx.ally && item && !ctx.itemRoom;
  if (itemInExp) { exp.replaceChildren(item); exp.className = "gbar exp exp-item"; exp.removeAttribute("aria-hidden"); }
  const itemRow = itemInExp ? null : item ?? (ctx.itemRoom ? el("div", { class: "nature held-item no-item", "aria-hidden": "true" }, "\u00a0") : null);
  // the stage chart, with the EXP bar (your own) and the held item above it, and, behind them, the moves
  // (the tile's back, which needs their room): one area that turns; the header (name, level, HP) stays
  const turn = flip ? el("div", { class: "bt-turn" }, el("div", { class: "bt-front" }, exp, itemRow, stages),
    el("div", { class: "bt-back" }, movesTable(mon, ctx, true))) : stages;
  // (a button-like element, not a <button>: the turn arrow in its footer is a real button)
  const b = el("div", { role: "button", tabindex: 0, class: "btile" + (firstType ? ` type-${typeSlug(firstType)}` : "")
    + (hp?.current === 0 ? " fainted" : "") + (flip && ctx.flipped ? " flipped" : ""),
  "data-flip": flip ? ctx.flipGroup ?? null : null }, el("div", { class: "bt-body" }, el("div", { class: "bt-info" },
    el("div", { class: "bt-head" },
      fieldDot(monIcon(url, markOf(mon, ctx.icons)), ctx),
      el("div", { class: "name" }, el("strong", { "data-species": sp ? mon.speciesId : null }, name), genderMark(genderOf(mon.pid, sp?.genderRatio)),
        isShiny(mon.pid, mon.otId) ? el("span", { class: "shiny", title: "Shiny" }, "★") : null),
      // (no nature, no IV grade: in a battle the stats already say what they do; the full card has them.
      // Only two wild ones get their overall grade: which one to catch)
      grade ? el("strong", { class: "bt-grade " + tierClass(grade) + (ctx.center === "both" ? " both" : "") }, verdictText(result, ctx)) : null,
      mon.level != null ? el("div", { class: "level" }, `Lv.${mon.level}`) : el("span"),
      sp ? el("div", { class: "types" }, sp.types.map((id) => typeBadge(catalog.types[id]))) : null),
    hp ? el("div", { class: "bt-bars" }, hpBlock(hp, barKey(mon, ctx)), flip ? null : exp) : null,
    flip ? null : itemRow),
    turn),
    // the footer: ability | the turn arrow | the opponent's EV yield, as in singles
    tileFooter(mon, sp, ctx, flip ? flipButton(ctx) : null));
  b.addEventListener("click", (e) => { if (!e?.target?.closest?.(".flip-btn")) onOpen?.(); });
  b.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target === b) { e.preventDefault(); onOpen?.(); }
  });
  return b;
}

// "Hidden" beside a Hidden Ability: the game doesn't say it
export const hiddenTag = (ability, t) => (ability?.hidden ? [" ", el("span", { class: "hidden-tag" }, t("ability.hidden"))] : null);

// The footer of a Battle screen card or tile: the ability on the left, the
// opponent's EV yield on the right, each with a small label above its value
function tileFooter(mon, sp, ctx, flipBtn = null) {
  const { snap, t } = ctx;
  const ability = mon.isEgg ? null : abilityOf(snap.catalog, mon);
  const block = (cls, label, value) => el("span", { class: cls }, el("span", { class: "bt-label muted" }, label), el("span", {}, value));
  const yieldEl = !ctx.own && !ctx.ally && sp ? block("bt-ev", t("battle.yield"), [evYieldText(sp.evYield, t),
    ctx.pokerusNote && sum(sp.evYield) > 0 ? el("span", { class: "muted", title: t("fact.yieldPokerus") }, " (×2)") : null]) : null;
  if (!ability && !yieldEl && !flipBtn) return null;
  return el("div", { class: "bt-yield" },
    ability ? block("bt-ability", [t("fact.ability"), hiddenTag(ability, t)], el("strong", {}, ability.name)) : el("span"), flipBtn,
    yieldEl ?? (flipBtn ? el("span") : null));
}

// The one loading indicator of the app (every wait for data uses it): a
// spinning ring, centered in the area that will show the data.
export function spinner(label) {
  return el("div", { class: "loading-area" }, el("div", { class: "spinner", role: "status", "aria-label": label }));
}

// One row of the Box screen's list (lib/boxlist.js entry): icon | species
// (gender, shiny) with the type badges under it | level | IV grade | box
// number. A button: onOpen() shows the full card.
export function boxRow(e, { snap, icons }, onOpen) {
  const { mon } = e;
  const sp = snap.catalog.species[String(mon.speciesId)];
  const url = icons?.(iconName(mon)) ?? null;
  const b = el("button", { type: "button", class: "box-row" },
    monIcon(url, markOf(mon, icons)),
    el("span", { class: "br-main" },
      el("span", { class: "name" }, el("strong", { "data-species": sp ? mon.speciesId : null }, e.name),
        genderMark(genderOf(mon.pid, sp?.genderRatio)),
        isShiny(mon.pid, mon.otId) ? el("span", { class: "shiny", title: "Shiny" }, "★") : null),
      e.types.length ? el("span", { class: "types" }, e.types.map((id) => typeBadge(snap.catalog.types[id]))) : null),
    el("span", { class: "br-lv num" }, mon.level ?? ""),
    el("span", { class: "br-iv" }, e.grade ? el("span", { class: tierClass(e.grade) }, e.grade) : ""),
    // the last column: the box, or (Day Care) the steps walked, kept short
    el("span", { class: "br-box num" }, mon.waiting ? "" : e.steps != null ? shortCount(e.steps) : e.box + 1));
  b.addEventListener("click", () => onOpen?.());
  return b;
}
