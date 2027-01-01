// The Atlas: every species of the game, what it is worth and how to train it (lib/species.js does the
// analysis). A list (search, order, filters) and a card per species over it, as the PC's: up from the
// bottom, sideways to the next one, down to close (from its bar, or from anywhere when it is at its top).
// On the desktop a page: the list, and beside it the species picked in it (no card, nothing to close).
// main.js owns the screens, the bottom sheets and the back button: atlasSetup() gets what it needs of them.
import { el, svg, typeBadge, typeRadar, tierClass, hiddenTag, DAMAGE_TIERS, factorText, pctMark, natureStyle, richText, GROWTH, GROWTH_KEY } from "./view.js";
import { STAT_KEYS, STAT_LABELS, NATURES, natureEffect, typeFactor } from "./lib/mechanics.js";
import { speciesIndex, machineName, ABILITY_WARNINGS } from "./lib/species.js";

const $ = (id) => document.getElementById(id);
const ORDER = ["hp", "atk", "def", "spa", "spd", "spe"]; // (as the games' summary)
const SORTS = ["dex", "bst", ...STAT_KEYS, "hit", "resist"];
const EGG_GROUPS = ["", "Monster", "Water 1", "Bug", "Flying", "Field", "Fairy", "Grass", "Human-Like", "Water 3", "Mineral",
  "Amorphous", "Water 2", "Ditto", "Dragon", "Undiscovered"];
// how a species evolves: the games' method numbers, by generation
const EVOLUTION = {
  3: ["", "friendship", "friendshipDay", "friendshipNight", "level", "trade", "tradeItem", "item", "atkAbove", "atkEqual", "atkBelow",
    "born", "born", "level", "freePlace", "beauty", "item"],
  5: ["", "friendship", "friendshipDay", "friendshipNight", "level", "trade", "tradeItem", "tradeFor", "item", "atkAbove", "atkEqual", "atkBelow",
    "born", "born", "level", "freePlace", "beauty", "itemMale", "itemFemale", "holdDay", "holdNight", "move", "inParty", "levelMale", "levelFemale",
    "magnetic", "mossRock", "iceRock"],
};
const PIC = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.6" r="0.6"/>',
};
const pct = (v) => `${Math.round(v)}%`;
const num = (n) => n.toLocaleString("en-US");

let env = null; // from main.js
const view = { text: "", sort: "dex", reverse: false, types: [], profiles: [], finals: false };
let game = null, catalog = null, index = null, lang = null; // what is drawn
let rows = new Map(), list = [], scrollY = 0;
const t = (key, params) => env.t()(key, params);
// a text with elements in its {places}
const rich = (key, parts, params) => richText(t, key, parts, params);
const button = (cls, content, onClick, attrs = {}) => {
  const b = el("button", { type: "button", class: cls, ...attrs }, content);
  b.addEventListener("click", onClick);
  return b;
};
const S = (id) => catalog.species[id];
const nameOf = (id) => S(id).name;
const moveName = (id) => catalog.moves[id].name;
const badges = (id) => el("span", { class: "types" }, S(id).types.map((x) => typeBadge(catalog.types[x])));
const dexNo = (id) => "#" + String(S(id).nationalDex).padStart(3, "0");
const finalsOf = (id) => index.finalForms(id);
const isFinal = (id) => finalsOf(id)[0] === id;

// "Atk + HP"; two equal defenses that go together: "Def/SpD + Atk"
const pairParts = (p) => [p.first.map((k) => STAT_LABELS[k]), p.second ? [STAT_LABELS[p.second]] : null];
function pairText(p) {
  const [a, b] = pairParts(p);
  return b ? `${a.join("/")} + ${b[0]}` : a.join(" + ");
}
function pair(p) {
  const [a, b] = pairText(p).split(" + ");
  return el("span", { class: "pair" }, a, b ? [el("i", {}, " + "), b] : null);
}
const trains = (p, k) => p.first.includes(k) || p.second === k;

// --- icons ---------------------------------------------------------------------
// Drawn as they arrive, a few at a time, without redrawing anything else.
const waiting = [];
let loading = 0;
function picture(id) {
  const img = el("img", { class: "icon", alt: "" });
  const url = env.icons.kept(game, id);
  if (url) img.setAttribute("src", url); else { waiting.push([img, id, game]); pump(); }
  return img;
}
function pump() {
  while (loading < 6 && waiting.length) {
    const [img, id, from] = waiting.shift();
    if (from !== game) continue;
    loading++;
    env.icons.load(from, id).then((e) => img.setAttribute("src", e.centered), () => {}).finally(() => { loading--; pump(); });
  }
}

// --- the list ------------------------------------------------------------------
const best = (id, k) => Math.max(...finalsOf(id).map((f) => index.profile(f)[k]));
const valueOf = (id, k = view.sort) => (k === "dex" ? S(id).nationalDex : k === "bst" ? index.bst(id)
  : k === "hit" || k === "resist" ? best(id, k) : S(id).baseStats[k]);
const sortName = (k) => STAT_LABELS[k] ?? t("atlas.sort." + k);
function matches(id) {
  const q = view.text.trim().toUpperCase().replace(/^#/, "");
  if (q && !(nameOf(id).toUpperCase().includes(q) || (/^\d+$/.test(q) && dexNo(id).includes(q)))) return false;
  if (view.types.length && !S(id).types.some((x) => view.types.includes(x))) return false;
  if (view.profiles.length && !finalsOf(id).some((f) => view.profiles.includes(pairText(index.profile(f))))) return false;
  return !view.finals || isFinal(id);
}
function makeRow(id) {
  const value = el("span", { class: "val" }), all = finalsOf(id);
  const row = button("box-row atlas-row", [picture(id),
    el("span", { class: "br-main" }, el("span", { class: "name" }, el("strong", {}, nameOf(id)), el("span", { class: "no" }, dexNo(id))), badges(id)),
    el("span", { class: "side" }, value, isFinal(id) ? pair(index.profile(id))
      : el("span", { class: "to" }, "→ " + (all.length > 1 ? t("atlas.forms", { n: all.length }) : nameOf(all[0]))))], () => openSpecies(id));
  return { row, value };
}
// A phone takes long to lay out hundreds of rows: those in sight at once, the others a few at each
// frame (never content-visibility: a tap on a text field makes Android read the text around it, and the
// browser then wakes the sleeping rows one at a time, for seconds).
const AT_ONCE = 40, ROW_MIN = 48; // (px: no row is lower)
let filled = 0, growing = 0;
const inChunks = () => !env.isDesk() && typeof requestAnimationFrame !== "undefined";
const inSight = (y) => Math.ceil((y + 2 * (globalThis.innerHeight ?? 0)) / ROW_MIN);
function addRows(upTo) {
  const shown = view.sort === "dex" ? "bst" : view.sort, next = list.slice(filled, upTo);
  $("atlas-list").append(...next.map((id) => {
    if (!rows.has(id)) { rows.set(id, makeRow(id)); markRow(id); }
    const { row, value } = rows.get(id), v = valueOf(id, shown);
    value.replaceChildren(shown === "hit" || shown === "resist" ? pct(v) : String(v));
    return row;
  }));
  filled += next.length;
}
function growList() {
  if (growing || filled >= list.length) return;
  growing = requestAnimationFrame(() => {
    growing = 0;
    if (!env.onScreen()) return; // (atlasEnter goes on)
    addRows(filled + AT_ONCE);
    growList();
  });
}
// (the rows are made once and moved around: a choice in the sheet redraws none of them)
function fillList() {
  const dir = (view.sort === "dex" ? 1 : -1) * (view.reverse ? -1 : 1);
  list = index.ids.filter(matches).sort((a, b) => dir * (valueOf(a) - valueOf(b)) || isFinal(b) - isFinal(a) || S(a).nationalDex - S(b).nationalDex);
  const shown = view.sort === "dex" ? "bst" : view.sort;
  const y = env.onScreen() ? globalThis.scrollY ?? 0 : scrollY;
  filled = 0;
  $("atlas-list").replaceChildren();
  addRows(inChunks() ? inSight(y) : list.length);
  if (inChunks()) growList();
  $("atlas-none").hidden = !!list.length;
  $("atlas-head").hidden = !list.length;
  $("atlas-col").textContent = sortName(shown); // (the value on the rows' right)
  $("atlas-sort").textContent = `${view.reverse ? "↑" : "↓"} ${sortName(view.sort)}`;
  $("atlas-search-clear").hidden = !view.text;
  const chip = (content, off) => button("filter-chip", [content, " ×"], () => { off(); fillList(); }, { "aria-label": t("box.removeFilter") });
  const without = (key, x) => () => { view[key] = view[key].filter((y) => y !== x); };
  const chips = [...view.types.map((x) => chip(typeBadge(catalog.types[x]), without("types", x))),
    ...view.profiles.map((x) => chip(x, without("profiles", x))),
    ...(view.finals ? [chip(t("atlas.finals"), () => { view.finals = false; })] : [])];
  $("atlas-active").replaceChildren(...chips);
  $("atlas-active-line").hidden = !chips.length;
  $("atlas-filter-count").hidden = !chips.length;
  $("atlas-filter-count").textContent = String(chips.length);
}
const toTop = () => { if (env.isDesk()) $("atlas-list").scrollTop = 0; else globalThis.scrollTo?.(0, 0); };
// main.js, after every render while the Atlas shows: draws only what changed
export function renderAtlas(snap) {
  const other = snap.catalog !== catalog || env.lang() !== lang;
  if (other) readGame(snap);
  if (!env.isDesk()) return;
  addRows(list.length); // (the window became wide: the rows a phone was still adding)
  if (trail.length) { picked = trail.at(-1); closeSpecies(false); } // (no card any more)
  if (other || !$("atlas-detail").children.length) pick(index.has(picked) ? picked : list[0] ?? index.ids[0]);
}
function readGame(snap) {
  catalog = snap.catalog; game = snap.game?.romId; lang = env.lang();
  index = speciesIndex(catalog, snap.game);
  rows = new Map();
  waiting.length = 0;
  view.types = view.types.filter((x) => catalog.types[x]);
  fillList();
  if (trail.length) { if (index.has(trail.at(-1))) refresh(); else closeSpecies(false); }
}
// (the page's scroll is shared by the screens: the list's is put back)
export function atlasLeave() {
  scrollY = env.isDesk() ? 0 : globalThis.scrollY ?? 0;
  closeSpecies(false);
  if (!inChunks()) return;
  // (the next time it opens with the rows in sight, and adds the others again)
  const box = $("atlas-list"), keep = Math.min(filled, inSight(scrollY));
  box.replaceChildren(...[...box.children].slice(0, keep));
  filled = keep;
}
export function atlasEnter() {
  if (env.isDesk()) { addRows(list.length); toRow(); return; } // (the window could have been narrow before)
  globalThis.scrollTo?.(0, scrollY);
  if (inChunks()) growList();
}

function openSort() {
  const body = el("div", { class: "sheet-section" });
  const draw = () => body.replaceChildren(el("div", { class: "sheet-label" }, t("box.orderBy")),
    el("div", { class: "opt-list two" }, SORTS.map((k) => button("opt" + (view.sort === k ? " on" : ""),
      [el("span", { class: "opt-dot", "aria-hidden": "true" }), sortName(k)], () => { view.sort = k; toTop(); fillList(); draw(); }, { "aria-pressed": String(view.sort === k) }))),
    toggle("box.reverse", () => view.reverse, (v) => { view.reverse = v; toTop(); fillList(); }));
  draw();
  env.openSheet(body, $("atlas-sort"));
}
function toggle(key, get, set) {
  const b = button("opt switch" + (get() ? " on" : ""), [el("span", { class: "switch-track", "aria-hidden": "true" }, el("span", { class: "switch-knob" })), t(key)], () => {
    set(!get());
    b.classList.toggle("on", get());
    b.setAttribute("aria-pressed", String(get()));
  }, { "aria-pressed": String(get()) });
  return b;
}
function openFilter() {
  const pick = (cls, key, value, content) => {
    const b = button(cls + (view[key].includes(value) ? " on" : ""), content, () => {
      const on = !view[key].includes(value);
      view[key] = on ? [...view[key], value] : view[key].filter((x) => x !== value);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
      toTop();
      fillList();
    }, { "aria-pressed": String(view[key].includes(value)) });
    return b;
  };
  const count = new Map(); // the profiles of this game, the most common first
  for (const f of index.finals) { const p = pairText(index.profile(f)); count.set(p, (count.get(p) ?? 0) + 1); }
  const section = (key, ...content) => el("div", { class: "sheet-section" }, el("div", { class: "sheet-label" }, t(key)), content);
  env.openSheet([
    el("div", { class: "sheet-section" }, toggle("atlas.finalsOnly", () => view.finals, (v) => { view.finals = v; toTop(); fillList(); })),
    section("atlas.toTrain", el("div", { class: "grade-grid three" }, [...count].sort((a, b) => b[1] - a[1]).map(([p]) => pick("grade-pick", "profiles", p, p)))),
    section("box.sectionType", el("div", { class: "type-grid" }, catalog.types.map((name, x) => (x === 9 ? null : pick("type-pick", "types", x, typeBadge(name)))))),
  ], $("atlas-filter"));
}

// --- the species card ------------------------------------------------------------
let trail = []; // the species opened one from the other (final form, evolutions): the last one shows
let shown = []; // the carousel's species: the list's, or a species alone when it isn't in it
let closing = null;
const chosen = {}; // for the species with several final forms: the one it is judged as
const opened = new Set(); // the sections open, the same for every species
const openedWide = new Set(["training", "moves", "damage", "evolutions", "abilities", "details"]); // (the desktop's, in columns)
const formOf = (id) => { const all = finalsOf(id); return all.includes(chosen[id]) ? chosen[id] : all[0]; };
let picked = null; // the desktop's: the species beside the list
const now = () => (env.isDesk() ? picked : trail.at(-1));
const at = () => shown.indexOf(now());

const link = (id) => button("link", nameOf(id), () => openSpecies(id));
const tap = (text) => el("span", { class: "tapme" }, text);
// a percentile: its middle is the middle of the final forms, on every row
const track = (v, then = 0) => el("span", { class: "track" },
  then > v ? el("span", { class: "ghost", style: `left:${v}%;width:${then - v}%` }) : null,
  el("span", { class: "fill", style: `width:${v}%` }), el("span", { class: "tick" }));
const strokes = (path) => { const s = svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }); s.innerHTML = path; return s; };

// a species' parts: the card's (one under the other) and the desktop page's
function speciesParts(id) {
  const s = S(id), f = formOf(id), p = index.profile(f), all = finalsOf(id), attacks = p.first[0] === "atk" || p.first[0] === "spa";
  const meter = (key, v, win, info) => button("meter" + (win ? " win" : ""), [el("span", {}, tap(t(key))), track(v), pctMark(v)], () => popup(...info(id, f)));
  const weak = catalog.types.filter((_, x) => x !== 9 && typeFactor(catalog.typeChart, x, s.types) > 1).length;
  const top = p.attack && p.best[p.attack];
  return {
    cls: `sp type-${String(catalog.types[s.types[0]]).toLowerCase()}`,
    head: el("header", { class: "sp-head" },
      el("div", { class: "icon-col" }, picture(id), el("span", { class: "dex" }, dexNo(id))),
      el("div", {}, el("div", { class: "name" }, nameOf(id)), badges(id),
        f === id ? null : el("div", { class: "final-form" }, t("atlas.finalForm") + " ",
          all.length > 1 ? button("link", nameOf(f) + " ▾", (e) => pickForm(id, f, e.currentTarget)) : link(f))),
      button("bst", [tap("BST"), " ", el("b", {}, String(index.bst(id))), el("div", {}, pctMark(index.bstPct(id)))], () => popup(...aboutBst(id, f)))),
    profile: el("div", { class: "profile" }, button("big", [pair(p), el("small", {}, tap(t("atlas.toTrain")))], () => popup(...aboutPair(id, f))),
      meter("atlas.hits", p.hit, attacks, aboutHits), meter("atlas.resists", p.resist, !attacks, aboutResists)),
    bars: el("div", { class: "bars" },
      el("div", { class: "bars-head" }, el("span", {}, t("atlas.baseStats")), button("info", strokes(PIC.info), () => popup(...aboutStats(id, f)), { "aria-label": t("atlas.about") })),
      ORDER.map((k) => button("bar-row" + (trains(p, k) ? " key" : ""),
        [tap(STAT_LABELS[k]), el("b", {}, String(s.baseStats[k])), track(index.statPct(id, k), f === id ? 0 : index.statPct(f, k)), pctMark(index.statPct(id, k))], () => popup(...aboutStat(id, f, k))))),
    notes: notes(id, f, p),
    sections: (...only) => el("div", { class: "sections" }, [
      ["training", null, () => training(f, p)],
      ["moves", top ? moveName(top.id) : null, () => moves(id, f)],
      ["damage", weak === 1 ? t("atlas.weakness") : t("atlas.weaknesses", { n: weak }), () => damage(id)],
      ["evolutions", index.parent(id) || s.evolutions.length ? null : t("atlas.none"), () => evolutions(id)],
      ["abilities", abilitiesOf(id).map((a) => catalog.abilities[a].name).join(", "), () => abilities(id, f)],
      ["details", null, () => details(id)]].filter(([key]) => !only.length || only.includes(key)).map((x) => section(...x))),
  };
}
function speciesCard(id) {
  const x = speciesParts(id), grab = el("div", { class: "grab" }, el("span", { class: "card-handle", "aria-hidden": "true" }));
  const body = el("div", { class: "sp-body" }, x.head, x.profile, x.bars, x.notes, x.sections());
  dragToClose(grab, body);
  return el("div", { class: x.cls }, grab, body);
}
// The desktop's page. Narrow: one column, as the card. Wider: two or three, about as high as each other, with
// every section open (they still close).
const COLUMNS = { 1: [[]], 2: [["moves", "damage"], ["training", "evolutions", "abilities", "details"]],
  3: [["evolutions", "abilities", "details"], ["training"], ["moves", "damage"]] };
let columns = 1; // (as the room allows: pageColumns)
const pageColumns = () => { const w = $("atlas-detail").clientWidth || 0; return w >= 1080 ? 3 : w >= 800 ? 2 : 1; };
function speciesPage(id) {
  columns = pageColumns();
  const x = speciesParts(id);
  return el("div", { class: `${x.cls} cols-${columns}` }, el("div", { class: "sp-body" }, COLUMNS[columns].map((keys, i) =>
    el("div", { class: "sp-col" }, i ? null : [x.head, x.profile, x.bars, x.notes], x.sections(...keys)))));
}
function markRow(id) { rows.get(id)?.row.classList.toggle("on", env.isDesk() && id === picked); }
const toRow = () => rows.get(picked)?.row.scrollIntoView?.({ block: "nearest" });
function pick(id) {
  if (!pagesDrawn) opened.add("training"); // (the first time: there is the room)
  pagesDrawn = true;
  const before = picked;
  picked = id;
  markRow(before);
  markRow(id);
  const page = speciesPage(id);
  $("atlas-detail").className = page.className.split(" ").find((c) => c.startsWith("type-")) ?? ""; // (its color, over the scrollbar's room too)
  $("atlas-detail").replaceChildren(page);
  $("atlas-detail").scrollTop = 0;
}
let pagesDrawn = false;
// the desktop's ↑ ↓: the previous / next of the list
export function atlasMove(d) {
  if (!list.length) return;
  const i = list.indexOf(picked);
  pick(list[i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + d))]);
  toRow();
}
// a section: its content is made when it opens
function section(key, hint, content) {
  const open = env.isDesk() && columns > 1 ? openedWide : opened;
  const inner = el("div", { class: "an-inner" });
  const box = el("div", { class: "analysis" + (open.has(key) ? " open" : ""), "data-section": key });
  if (open.has(key)) inner.append(...[content()].flat(Infinity).filter(Boolean));
  box.append(button("an-header", [el("span", { class: "chev", "aria-hidden": "true" }, "▸"), t("atlas.section." + key), hint ? el("span", { class: "hint" }, hint) : null], (e) => {
    const on = !open.delete(key);
    if (on) open.add(key);
    if (on && !inner.children.length) inner.append(...[content()].flat(Infinity).filter(Boolean));
    box.classList.toggle("open", on);
    e.currentTarget.setAttribute("aria-expanded", String(on));
    fillCards(true);
  }, { "aria-expanded": String(open.has(key)) }), el("div", { class: "an-body" }, inner));
  return box;
}

const kinds = { atk: "physical", spa: "special" };
// where a move comes from: its own level first, else the level of an earlier or later stage
function source(m, id) {
  const own = m.levels.find(([sp]) => sp === id), other = own ? null : m.levels.at(-1), from = [];
  if (own) from.push(`Lv.${own[1]}`); else if (other) from.push(t("atlas.levelAs", { level: other[1], name: nameOf(other[0]) }));
  if (m.machine != null) from.push(machineName(m.machine, catalog, env.generation()));
  if (m.tutor) from.push(t("atlas.tutor"));
  return from.join(", ");
}
const taughtBy = (m) => (m.machine != null ? machineName(m.machine, catalog, env.generation()) : t("atlas.tutor"));
// a species that hits much less, or much more, than its attacking stat promises
// (chosen by its place among the best attacking stats, x.pct; the text says the one of its bar)
function promise(id, f, p) {
  const x = p.promise, m = x && p.best[p.attack];
  if (!x) return [];
  const from = m.levels.length ? "" : ` (${taughtBy(m)})`;
  const parts = { stat: strong(STAT_LABELS[x.stat]), pct: pctMark(index.statPct(f, x.stat)), hits: pctMark(p.hit), move: [strong(moveName(m.id)), from], attack: strong(STAT_LABELS[p.attack]) };
  const key = x.below ? (x.stat === p.attack ? "below." : "other.") + kinds[x.stat] : p.multiplier !== 1 && p.attack === "atk" ? "aboveAbility" : "above";
  const alone = p.taught && rich("atlas.promise.byLevel", { attack: strong(STAT_LABELS[p.taught.attack]), move: strong(moveName(p.taught.instead.id)) });
  return [[rich("atlas.promise." + key, parts, { ability: catalog.abilities[abilitiesOf(f)[0]]?.name }), alone && [" ", alone], id === f ? null : ` ${countedAs(id, f)}`]];
}
// what the numbers don't tell, or what they hang on
function notes(id, f, p) {
  const out = [...promise(id, f, p), ...p.warnings.map((a) => t("atlas.warn." + ABILITY_WARNINGS[a], { ability: catalog.abilities[a].name }))];
  if (p.taught && !p.promise) { // (with a promise, it is said there)
    const m = p.taught.move;
    out.push(t("atlas.taught." + kinds[p.attack], { move: moveName(m.id), from: taughtBy(m), other: moveName(p.taught.instead.id) }));
  }
  if (p.oddity) out.push(t("atlas.odd." + p.oddity));
  else if (p.support) out.push(t("atlas.support", { moves: p.support.map((m) => moveName(m.id)).join(", ") }));
  return out.map((x) => el("p", { class: "sp-note" }, x));
}

// --- the popups: what a number says, and how it is made
export function popup(title, lines) {
  closePopup();
  if (!trail.length) env.pushBack({ livelevelsPop: true }); // (over a Pokemon's card: an entry of its own for the back button)
  const box = el("div", { class: "pop", role: "dialog", "aria-modal": "true", "aria-label": title },
    button("pop-x", "×", closePopup, { "aria-label": t("pair.close") }), el("h3", {}, title), lines.filter(Boolean).map((x) => (x instanceof Node ? x : el("p", {}, x))));
  $("atlas-pop").replaceChildren(box);
  $("atlas-pop").hidden = false;
}
function closePopup() {
  $("atlas-pop").hidden = true;
  $("atlas-pop").replaceChildren();
  if (globalThis.history?.state?.livelevelsPop) globalThis.history.back();
}
const how = () => el("b", { class: "how" }, t("atlas.how"));
const table = (pairs) => el("table", { class: "calc" }, el("tbody", {}, pairs.filter(Boolean).map(([a, b]) => el("tr", {}, el("td", {}, a), el("td", {}, b)))));
const countedAs = (id, f) => (id === f ? null : t("atlas.countedAs", { name: nameOf(f) }));
const n = () => index.finals.length;
const aboutStats = (id, f) => [t("atlas.baseStats"), [t("atlas.about.stats", { name: nameOf(id) }), t("atlas.about.pct", { n: n() }),
  id === f ? null : t("atlas.about.striped", { name: nameOf(f) }), t("atlas.about.blue")]];
const aboutStat = (id, f, k) => [`${STAT_LABELS[k]} ${S(id).baseStats[k]}`, [rich("atlas.about.above", { pct: pctMark(index.statPct(id, k)) }, { n: n() }),
  t("atlas.about.median", { v: index.median(k) }), id === f ? null : rich("atlas.about.asFinal", { pct: pctMark(index.statPct(f, k)) }, { name: nameOf(f), v: S(f).baseStats[k] })]];
const aboutBst = (id, f) => [t("atlas.bst"), [t("atlas.about.bst", { v: index.bst(id) }), rich("atlas.about.above", { pct: pctMark(index.bstPct(id)) }, { n: n() }),
  id === f ? null : rich("atlas.about.asFinal", { pct: pctMark(index.bstPct(f)) }, { name: nameOf(f), v: index.bst(f) })]];
const atBest = (f, p) => t("atlas.about.atBest", { name: nameOf(f), nature: NATURES[p.nature] });
// what makes the force of a move, line by line
const forceOf = (f, p, m) => [[t("atlas.power"), m.power], [t("atlas.accuracy"), `${Math.min(catalog.moves[m.id].accuracy || 100, 100)}%`],
  m.ownType ? [t("atlas.ownType"), "× 1.5"] : null, [STAT_LABELS[m.attack], p.stats[m.attack]], m.hits > 1 ? [t("atlas.hitsTimes"), `× ${+m.hits.toFixed(1)}`] : null,
  m.twoTurns ? [t("atlas.twoTurns"), "÷ 2"] : null, m.recoil ? [t("atlas.recoil"), `− ${pct(100 * m.recoil)}`] : null,
  m.ability !== 1 ? [catalog.abilities[abilitiesOf(f)[0]].name, `× ${+m.ability.toFixed(2)}`] : null];
// a move's two numbers: its force next to the best one's, its place among those that learn it
function aboutMove(id, f, m, top) {
  const name = { move: strong(moveName(m.id)), best: strong(moveName(top.id)), force: strong(String(Math.round((100 * m.force) / top.force))) };
  const place = m.of === 1 ? "only" : m.rank === 1 ? "first" : m.rank === 2 ? "second" : "place";
  return [moveName(m.id), [rich("atlas.about.force" + (m === top ? "Best" : ""), name, { name: nameOf(f) }),
    rich("atlas.about.rank." + place, name, { name: nameOf(f), n: m.of, above: m.rank - 1 }),
    how(), t("atlas.about.hitsHow"), table(forceOf(f, index.profile(f), m)), atBest(f, index.profile(f)), countedAs(id, f)]];
}
function aboutHits(id, f) {
  const p = index.profile(f), m = p.attack && p.best[p.attack], lines = [t("atlas.about.hits"), rich("atlas.about.hitsPct", { pct: pctMark(p.hit) }, { n: n() })];
  if (m) lines.push(how(), t("atlas.about.hitsHow"), table([[t("atlas.move"), moveName(m.id)], ...forceOf(f, p, m)]), t("atlas.about.hitsMoves"), atBest(f, p));
  else lines.push(t("atlas.about.noAttack"));
  return [t("atlas.hits"), [...lines, countedAs(id, f)]];
}
function aboutResists(id, f) {
  const p = index.profile(f);
  return [t("atlas.resists"), [t("atlas.about.resists"), rich("atlas.about.resistsPct", { pct: pctMark(p.resist) }, { n: n() }), how(), t("atlas.about.resistsHow"),
    table([[`${t("atlas.physicalSide")}, HP × Def`, pctMark(p.physical)], [`${t("atlas.specialSide")}, HP × SpD`, pctMark(p.special)]]), t("atlas.about.resistsTypes"), atBest(f, p), countedAs(id, f)]];
}
const aboutPair = (id, f) => [pairText(index.profile(f)), [t("atlas.about.pair"), ...why(f, index.profile(f)), countedAs(id, f)]];

// why those two stats: a title and a sentence for each
const heading = (key) => el("div", { class: "sub" }, t(key));
const strong = (text) => el("b", {}, text);
function why(f, p) {
  if (p.oddity) return [el("p", {}, t("atlas.odd." + p.oddity))];
  const attacks = p.first[0] === "atk" || p.first[0] === "spa", m = p.attack && p.best[p.attack];
  const parts = { hits: pctMark(p.hit), resists: pctMark(p.resist), stat: strong(STAT_LABELS[p.first[0]]), other: strong(STAT_LABELS[p.first[1]] ?? ""),
    move: strong(m ? moveName(m.id) : ""), attack: strong(m ? STAT_LABELS[p.attack] : "") };
  // (attack is also the choice of who stands out in neither: a wall has to resist more than half of the others)
  // (the stats are chosen with nobody trained: once trained, the two sides can turn out the other way round)
  const { hit, resist } = p.untrained, both = attacks ? hit >= resist && Math.round(p.resist) >= Math.round(p.hit) : Math.round(p.hit) >= Math.round(p.resist);
  const first = attacks ? (resist > hit ? "neither" : both ? "bothAttack" : "attack") : p.first.length > 1 ? "resistBoth" : both ? "bothResist" : "resist";
  const second = p.second === p.attack ? "attack" : p.second === "spe" && attacks ? "speAfter" : p.second;
  return [heading("atlas.primary"), el("p", {}, rich("atlas.why." + first, parts), p.evs[p.first[0]] === 126 ? " " + t("atlas.why.share") : null),
    p.second ? [heading("atlas.secondary"), el("p", {}, strong(STAT_LABELS[p.second]), ": ", rich("atlas.second." + second, { stat: STAT_LABELS[p.first[0]], move: strong(m ? moveName(m.id) : "") }))] : null].flat().filter(Boolean);
}
// what else could be done, in the Training section only
function otherWays(p) {
  if (p.oddity) return [];
  const out = [], d = p.gain.def >= p.gain.spd ? "def" : "spd", other = p.attack === "atk" ? "spa" : "atk";
  // a defense can give more than the HP, against half of the attacks
  if (p.first[0] === p.attack && p.second === "hp" && p.gain[d] > p.gain.hp + 0.5) out.push(rich("atlas.why.defense." + d, { stat: strong(STAT_LABELS[d]) }, { gain: Math.round(2 * p.gain[d]), hp: Math.round(p.gain.hp) }));
  const m = p.best[other];
  if (p.open && m) out.push(rich("atlas.why.open." + p.open, { stat: strong(STAT_LABELS[other]), move: [strong(moveName(m.id)), m.levels.length ? "" : ` (${taughtBy(m)})`] }, { mine: STAT_LABELS[p.attack] }));
  return out.length ? [heading("atlas.otherWays"), ...out.map((x) => el("p", {}, x))] : [];
}
// what the weights are, and why those
function weightsNote(p) {
  const first = p.first.map((k) => STAT_LABELS[k]).join(t("atlas.and")), resists = ["hp", "def", "spd"].includes(p.first[0]) && !p.transforms;
  const out = p.oddity ? "atlas.weights.outOdd" : "atlas.weights.out";
  return [t("atlas.weights.what"), t(resists ? "atlas.weights.resist" : "atlas.weights.base"), t(p.first.length > 1 ? "atlas.weights.firstTwo" : "atlas.weights.first", { first }),
    t(out, { other: STAT_LABELS[p.attack === "atk" ? "spa" : "atk"], attack: STAT_LABELS[p.attack] })].join(" ");
}
function training(f, p) {
  const natures = index.natures(f), ranks = index.natureRanks(f);
  const table = (cell) => el("table", { class: "points" }, el("tbody", {}, el("tr", {}, ORDER.map((k) => el("th", {}, STAT_LABELS[k]))),
    el("tr", {}, ORDER.map((k) => el("td", { class: trains(p, k) ? "key" : null }, cell(k))))));
  const lowered = [0, 1, 2, 3, 4].map((i) => natureEffect(((i + 1) % 5) * 5 + i).down), raised = [0, 1, 2, 3, 4].map((i) => natureEffect(i * 5 + ((i + 1) % 5)).up);
  return [why(f, p), otherWays(p), heading("atlas.evs"), table((k) => String(p.evs[k] || "–")), el("p", { class: "cap" }, t("atlas.evsNote")),
    heading("atlas.weights"), table((k) => (p.weights[k] ? `×${+p.weights[k].toFixed(1)}` : "–")),
    el("p", { class: "cap" }, weightsNote(p)),
    natures ? [heading("atlas.natures"), el("div", { class: "natures" }, el("span", {}), lowered.map((k) => el("span", { class: "h" }, `-${STAT_LABELS[k]}`)),
      raised.map((k, i) => [el("span", { class: "h" }, `+${STAT_LABELS[k]}`), lowered.map((_, j) => { const x = natures[i * 5 + j];
        return el("span", { class: "nat" + (ranks[i * 5 + j] > 1 ? " best" : "") }, NATURES[i * 5 + j], el("b", { style: natureStyle(ranks[i * 5 + j]) }, pct(100 * x))); })])),
    el("p", { class: "cap" }, t("atlas.naturesNote", { name: nameOf(f) }))] : null];
}

const allMoves = new Set(); // the final forms whose list is open in full
const SHOWN_MOVES = 9;
function moves(id, f) {
  const all = index.moves(f), of = (kind) => all.filter((m) => m.kind === kind), attacks = of("attack"), top = attacks[0]?.force;
  const full = allMoves.has(f) || attacks.length <= SHOWN_MOVES;
  const row = (m) => {
    const x = catalog.moves[m.id], recoil = m.recoil ? el("span", { class: "recoil" }, t("atlas.recoilTag")) : null;
    return el("div", { class: "mv" }, typeBadge(catalog.types[x.type]), el("span", { class: "nm" }, x.name),
      m.kind !== "attack" ? null : button("mv-n", [el("span", { class: "fo" }, tap(String(Math.round((100 * m.force) / top)))),
        el("span", { class: "rk" + (m.rank === 1 ? " top" : "") }, tap(t("atlas.rank", { rank: m.rank, n: m.of })))], () => popup(...aboutMove(id, f, m, attacks[0]))),
      el("span", { class: "kd" }, m.kind === "status" ? t("atlas.status") : STAT_LABELS[m.attack]),
      el("span", { class: "st" }, m.power > 1 ? el("span", {}, `${t("move.pow")} ${m.power}`) : null, x.accuracy ? el("span", {}, `${t("move.acc")} ${x.accuracy}`) : null,
        el("span", {}, `PP ${x.pp}`), recoil, el("span", { class: "src" }, source(m, id))));
  };
  const out = [];
  out.push((full ? attacks : attacks.slice(0, SHOWN_MOVES)).map(row));
  if (full) for (const [kind, key] of [["unranked", "atlas.unranked"], ["status", "atlas.statusMoves"]]) if (of(kind).length) out.push(heading(key), of(kind).map(row));
  if (attacks.length > SHOWN_MOVES) out.push(button("show-all", full ? t("atlas.fewerMoves") : t("atlas.allMoves", { n: all.length }), () => {
    if (!allMoves.delete(f)) allMoves.add(f);
    refresh();
  }));
  return out;
}
function damage(id) {
  const by = new Map();
  catalog.types.forEach((_, x) => { if (x !== 9) { const v = typeFactor(catalog.typeChart, x, S(id).types); by.set(v, [...(by.get(v) ?? []), x]); } });
  return [el("div", { class: "dmg" }, typeRadar(S(id), catalog)), el("div", { class: "dmg-rows" }, [4, 2, 0.5, 0.25, 0].filter((v) => by.has(v))
    .map((v) => el("div", {}, el("b", { class: tierClass(DAMAGE_TIERS[v]) }, `× ${factorText(v)}`), el("span", { class: "types" }, by.get(v).map((x) => typeBadge(catalog.types[x]))))))];
}
function evolutionText(e) {
  const kind = EVOLUTION[env.generation() >= 5 ? 5 : 3][e.method] ?? "other", when = env.rules()?.timeEvolutions;
  const place = when === "location" && /^friendship(Day|Night)$/.test(kind) ? kind.replace("Day", "Outdoors").replace("Night", "Indoors") : kind;
  const species = kind === "tradeFor" ? { 588: 616, 616: 588 }[e.from] : e.param; // (Karrablast and Shelmet, one for the other)
  return t("atlas.evo." + place, { level: e.param, item: catalog.items?.[e.param] ?? "?", move: catalog.moves[e.param]?.name ?? "?", name: S(species)?.name ?? "?" });
}
function evolutions(id) {
  let root = id;
  while (index.parent(root)) root = index.parent(root);
  const out = [], walk = (x, depth, ways) => {
    const b = button("evo-row" + (x === id ? " here" : ""), [picture(x), el("span", {}, nameOf(x), ways ? el("small", {}, ways) : null), isFinal(x) ? pair(index.profile(x)) : null],
      () => { if (x !== id) openSpecies(x); }, { style: `margin-left:${depth * 1.1}rem` });
    out.push(b);
    const next = new Map(); // (the same target twice: two ways to it)
    for (const e of S(x).evolutions) next.set(e.target, [...(next.get(e.target) ?? []), evolutionText({ ...e, from: x })]);
    for (const [target, texts] of next) walk(target, depth + 1, texts.join(t("atlas.or")));
  };
  walk(root, 0, null);
  return el("div", { class: "evo" }, out);
}
const abilitiesOf = (id) => [...new Set((S(id).abilities ?? []).filter((a) => a && catalog.abilities[a]))];
function abilities(id, f) {
  const mine = abilitiesOf(id), usual = pairText(index.profile(f));
  return [mine.map((a) => {
    const p = abilitiesOf(f).includes(a) ? index.profile(f, a) : null, hidden = S(id).abilities[2] === a && !S(id).abilities.slice(0, 2).includes(a);
    return el("p", {}, el("b", {}, catalog.abilities[a].name), hiddenTag({ hidden }, env.t()), el("br", {}), el("span", { class: "muted" }, catalog.abilities[a].description),
      p && pairText(p) !== usual ? [el("br", {}), rich("atlas.abilityProfile", { pair: pair(p), pct: pctMark(p.hit) })] : null);
  }), mine.length > 1 ? el("p", { class: "cap" }, t("atlas.abilityNote")) : null];
}
function details(id) {
  const s = S(id), g = s.growthRate, max = catalog.expMax?.[g], r = s.genderRatio;
  const yields = STAT_KEYS.filter((k) => s.evYield[k]).map((k) => `+${s.evYield[k]} ${STAT_LABELS[k]}`).join(", ");
  const gender = r === 255 ? t("atlas.genderless") : r === 254 ? t("atlas.femaleOnly") : r === 0 ? t("atlas.maleOnly") : t("atlas.gender", { pct: 100 - Math.round((r + 1) / 32) * 12.5 });
  return el("dl", { class: "facts" }, [[t("origin.growth"), [GROWTH[g], max ? el("span", { class: "muted" }, t("growth.toMax", { exp: num(max) })) : null, el("span", { class: "muted" }, t("growth." + GROWTH_KEY[g]))]],
    [t("atlas.evYield"), yields || t("atlas.none")], [t("atlas.eggGroups"), [...new Set(s.eggGroups)].map((x) => EGG_GROUPS[x] ?? "?").join(", ")],
    [t("atlas.genderLabel"), gender], [t("atlas.hatch"), t("atlas.hatchSteps", { steps: num(s.eggCycles * 256) })]].map(([a, b], i) => [el("dt", {}, a), el("dd", { class: i ? null : "growth" }, b)]));
}
function pickForm(id, f, anchor) {
  env.openSheet(el("div", { class: "sheet-section" }, el("div", { class: "sheet-label" }, t("atlas.judgedAs")), el("div", { class: "evo" }, finalsOf(id).map((x) =>
    button("evo-row" + (x === f ? " here" : ""), [picture(x), el("span", {}, nameOf(x)), pair(index.profile(x))], () => { chosen[id] = x; env.closeSheet(); refresh(); })))), anchor);
}

// --- the card's carousel, opening and closing
const setPull = (dy, fade) => { $("atlas-track").style.transform = dy ? `translateY(${dy})` : ""; $("atlas-card").style.setProperty("--fade", String(fade)); };
// the shown card and one on each side; the others are empty slots
function fillCards(fresh = false) {
  const i = at();
  [...$("atlas-track").children].forEach((slot, k) => {
    const near = Math.abs(k - i) <= 1;
    if (!near) { if (slot.children.length) slot.replaceChildren(); } else if (!slot.children.length || (fresh && k !== i)) slot.replaceChildren(speciesCard(shown[k]));
  });
}
// draws the shown card again where it was scrolled
function refresh() {
  if (env.isDesk()) { const box = $("atlas-detail"), y = box.scrollTop; pick(picked); box.scrollTop = y; return; }
  const slot = $("atlas-track").children[at()], y = slot?.children[0]?.children[1]?.scrollTop ?? 0;
  if (!slot) return;
  slot.replaceChildren(speciesCard(now()));
  slot.children[0].children[1].scrollTop = y;
  fillCards(true);
}
function showCard(fromClosed) {
  const track = $("atlas-track"), id = now(), next = env.onScreen() && list.includes(id) ? list : [id];
  if (fromClosed || next !== shown) { shown = next; track.replaceChildren(...shown.map(() => el("div", { class: "slot" }))); }
  closePopup();
  fillCards();
  track.scrollTo?.({ left: at() * track.clientWidth, behavior: "instant" });
}
// Opens a species' card, over whatever shows (the list, a Pokemon's card, another species); the desktop: its page.
export function openSpecies(id) {
  const snap = env.snap();
  if (!snap?.catalog) return;
  renderAtlas(snap); // (another game since the last time)
  id = S(id)?.baseSpecies ?? id; // (a form with data of its own: its species)
  if (!index.has(id)) return;
  if (env.isDesk()) { pick(id); if (env.onScreen()) toRow(); else env.show(); return; } // (the Atlas's page, on it)
  const first = !trail.length;
  if (closing) { clearTimeout(closing); closed(); }
  trail.push(id);
  if (first) { env.place(); setPull(0, 1); $("atlas-card").hidden = false; env.updateModal(); }
  showCard(first);
  env.pushBack({ livelevelsSpecies: trail.length });
}
function closed() {
  closing = null;
  $("atlas-card").hidden = true;
  $("atlas-card").classList.remove("closing");
  $("atlas-track").replaceChildren();
  shown = [];
  setPull(0, 1);
  env.updateModal();
}
export function closeSpecies(animated = true) {
  if (!trail.length) return;
  const depth = trail.length;
  trail = [];
  closePopup();
  if (globalThis.history?.state?.livelevelsSpecies) globalThis.history.go(-depth);
  if (!animated || typeof requestAnimationFrame === "undefined") { closed(); return; }
  $("atlas-card").classList.add("closing"); // (the screen underneath takes the taps already)
  requestAnimationFrame(() => setPull("100%", 0));
  closing = setTimeout(closed, 240);
}
// One step back: the popup, then the species it was opened from, then the card. False: nothing was open.
export function atlasBack() {
  if (!$("atlas-pop").hidden) { closePopup(); return true; }
  if (!trail.length) return false;
  if (trail.length === 1) closeSpecies(); else { trail.pop(); showCard(false); }
  return true;
}
// The browser went back (its history already did): true when it was the Atlas' business.
export function atlasPopState(state) {
  const depth = state?.livelevelsSpecies ?? 0;
  if (!trail.length && !$("atlas-pop").hidden) { closePopup(); return true; }
  if (trail.length <= depth) return false;
  if (!$("atlas-pop").hidden) { closePopup(); env.pushBack({ livelevelsSpecies: trail.length }); return true; } // (only the popup closes)
  if (depth) { trail.length = depth; showCard(false); } else closeSpecies();
  return true;
}
export const atlasOpen = () => trail.length > 0;
// (the arrow keys, with the card open)
export function atlasStep(d) {
  const i = at() + d;
  if (i < 0 || i >= shown.length) return;
  trail[trail.length - 1] = shown[i];
  fillCards();
  $("atlas-track").scrollTo?.({ left: i * $("atlas-track").clientWidth, behavior: "smooth" });
}
function onCardsScroll() {
  const track = $("atlas-track"), i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
  if (!trail.length || i === at() || shown[i] == null) return;
  trail[trail.length - 1] = shown[i];
  fillCards();
}
// A drag down closes the card: from the strip with the bar always, from the card itself when it is
// scrolled to its top (elsewhere it scrolls, as any page does)
function dragToClose(grab, body) {
  const d = { y: null, dy: 0, t: 0 }, card = $("atlas-card");
  const start = (y, t) => { Object.assign(d, { y, dy: 0, t }); card.classList.add("dragging"); };
  const move = (y) => {
    d.dy = Math.max(0, y - d.y);
    setPull(`${d.dy}px`, Math.max(0, 1 - d.dy / Math.max(1, card.clientHeight)));
  };
  const end = (t, cancelled) => {
    d.y = null;
    card.classList.remove("dragging");
    const flick = d.dy > 40 && d.dy / Math.max(1, t - d.t) > 0.6;
    if (!cancelled && (d.dy > card.clientHeight / 4 || flick)) closeSpecies(); else setPull(0, 1);
  };
  grab.addEventListener("pointerdown", (e) => {
    if (e.button > 0 || closing) return;
    grab.setPointerCapture?.(e.pointerId);
    start(e.clientY, e.timeStamp);
  });
  grab.addEventListener("pointermove", (e) => { if (d.y != null) move(e.clientY); });
  for (const type of ["pointerup", "pointercancel"]) grab.addEventListener(type, (e) => { if (d.y != null) end(e.timeStamp, type === "pointercancel"); });
  // (the drag is ours: no scroll "fling" that would swallow the next tap, see main.js)
  grab.addEventListener("touchmove", (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  // The card's body scrolls by itself: touch events, since the browser cancels the pointer ones when it
  // starts a scroll. The first move decides: down, at the top = ours (prevented, the browser leaves us
  // the whole gesture); anything else is a scroll, or a swipe to the next species.
  const f = { x: 0, y: 0, t: 0, mode: "off" };
  body.addEventListener("touchstart", (e) => {
    if (f.mode === "close") end(e.timeStamp, true); // (a second finger)
    const p = e.touches[0];
    Object.assign(f, { x: p.clientX, y: p.clientY, t: e.timeStamp, mode: e.touches.length > 1 || closing || body.scrollTop > 0 ? "off" : "maybe" });
  }, { passive: true });
  body.addEventListener("touchmove", (e) => {
    if (f.mode === "off") return;
    const p = e.touches[0], dx = p.clientX - f.x, dy = p.clientY - f.y;
    if (f.mode === "maybe") {
      if (!dx && !dy) return;
      f.mode = dy > Math.abs(dx) && e.cancelable ? "close" : "off";
      if (f.mode === "off") return;
      start(p.clientY, f.t);
    }
    e.preventDefault();
    move(p.clientY);
  }, { passive: false });
  for (const type of ["touchend", "touchcancel"]) body.addEventListener(type, (e) => { if (f.mode === "close") end(e.timeStamp, type === "touchcancel"); f.mode = "off"; });
}

// what main.js gives: t(), lang(), snap(), generation(), rules(), icons, onScreen() (the Atlas is the screen shown), show() (shows it),
// isDesk(), openSheet(content, anchor), closeSheet(), pushBack(state), place(), updateModal()
export function atlasSetup(given) {
  env = given;
  closePopup();
  const search = $("atlas-search"), onText = () => { view.text = search.value; if (index) { toTop(); fillList(); } };
  search.addEventListener("input", onText);
  $("atlas-search-clear").addEventListener("click", () => { search.value = ""; onText(); search.focus?.(); });
  $("atlas-sort").addEventListener("click", openSort);
  $("atlas-filter").addEventListener("click", openFilter);
  $("atlas-clear").addEventListener("click", () => { Object.assign(view, { types: [], profiles: [], finals: false }); fillList(); });
  $("atlas-track").addEventListener("scroll", onCardsScroll, { passive: true });
  // (the desktop's page: another number of columns)
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(() => { if (env.isDesk() && picked && $("atlas-detail").clientWidth && pageColumns() !== columns) refresh(); }).observe($("atlas-detail"));
  $("atlas-pop").addEventListener("click", (e) => { if (e.target === $("atlas-pop")) closePopup(); });
}
