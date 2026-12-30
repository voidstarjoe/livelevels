// Desktop layout (windows ≥ 900 px wide, not the phone app): a sidebar (rail), a list
// (the party; in a battle your team, VS, the opponent's team; the PC's and the Day Care's own
// lists, see main.js) and the detail of the Pokemon picked in it. The detail shows every
// chart at once (no taps to cycle), sized to the room; picking VS shows the field: one pane
// per Pokemon on the field with what changes turn by turn. Its CSS is desk.css.
import { el, monIcon, hpBlock, expBlock, expPlace, hatchBlock, statusBadge, tierClass, DAMAGE_TIERS, originList, growthRow, stageChart, evStrip, ivStrip, damageStrip, hiddenTag } from "./view.js";
import { STAT_KEYS, STAT_LABELS, NATURES, natureEffect, calcStats, hiddenPower, ivTier, slowedByParalysis,
  hpBar, isShiny, genderOf, isSpecialMove, isHiddenPowerSpecial, typeFactor, ppState, expProgress, HP_BAR_PIXELS } from "./lib/mechanics.js";
import { analyze } from "./lib/analysis.js";
import { analysisLines, evYieldText, markedParts } from "./lib/format.js";
import { abilityOf, speciesName, iconName, formName, monOf, opponentTeams, trainerName } from "./lib/model.js";
import { hatchProgress } from "./lib/eggs.js";

const $ = (id) => document.getElementById(id);
const sum = (o) => STAT_KEYS.reduce((a, k) => a + (o?.[k] ?? 0), 0);
const typeSlug = (name) => String(name ?? "").toLowerCase().replace(/[^a-z]/g, "") || "unknown";
const badge = (name, short = false) => el("span", { class: `dbadge type-${typeSlug(name)}` }, short ? String(name).slice(0, 3) : name);
const colored = (text) => markedParts(text).map((p) => (p.kind ? el("span", { class: "an-" + p.kind }, p.text) : p.text));
const VERDICT_KIND = { ideal: "best", good: "good", neutral: null, poor: "warn", harmful: "bad" };
const verdictWord = (t, v) => el("span", { class: VERDICT_KIND[v] ? "an-" + VERDICT_KIND[v] : null }, t("verdict." + v));
const RADAR_ORDER = ["hp", "atk", "def", "spe", "spd", "spa"]; // from the top, clockwise
const HIDDEN_POWER = 237, RETURN = 216, FRUSTRATION = 218;
const factorText = (f) => String(f).replace(/^0\./, ".");
const FACTOR_TIERS = { 0: "E-", 0.25: "E+", 0.375: "D-", 0.5: "D+", 0.75: "C-", 1: "C+", 1.5: "B-", 2: "B+", 3: "A-", 4: "A+", 6: "S" };

// what is picked: the party view's key (o<slot> yours, e<slot> the opponent's, "vs" the field);
// the PC / Day Care pick is main.js's (an index in its list)
const state = { sel: null, lastShown: null, wasBattle: false, ownField: null, chartPick: {} };

// ---------------------------------------------------------------- charts
// Drawn at their real pixel size into the room they get (text stays the same size), then cut to
// their drawing. A chart = a function (W, H) => svg element; drawn after the DOM is in place.
const NS = "http://www.w3.org/2000/svg";
function s(tag, attrs = {}, ...children) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  for (const c of children.flat(Infinity)) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const pt = (cx, cy, r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
const svgOf = (W, H, ...body) => s("svg", { class: "dchart", width: W, height: H, viewBox: `0 0 ${W} ${H}` }, ...body);
const ringsOf = (cx, cy, R) => [5, 10, 16, 21, 26, 31].map((v) => s("circle", { cx, cy, r: R * v / 31, fill: "none", stroke: "#3a404c",
  "stroke-dasharray": v < 31 ? "3 3" : null }));
const spokesOf = (cx, cy, R) => RADAR_ORDER.map((_, k) => { const [x, y] = pt(cx, cy, R, k * Math.PI / 3);
  return s("line", { x1: cx, y1: cy, x2: x, y2: y, stroke: "#3a404c" }); });
// the IVs' grade in the radar's middle: the one written beside the verdict (weighted for the species)
const ivGrade = (result, mon) => result?.verdict.ivTier ?? ivTier(Math.round(sum(mon.ivs) / 6));
// the IV radar: 0 at the center, 31 on the circle; at each vertex stat / IV / tier in the tier's
// color (compact: "HP 18" on one line); the IV grade in the middle
function ivRadar(ivs, ivMax, grade, compact) {
  return (W, H) => {
    const cx = W / 2, cy = H / 2;
    const R = Math.max(30, compact ? Math.min(W / 2 - 34, H / 2 - 14) : Math.min(W / 2 - 48, (H - 24) / 2 - 54));
    const poly = RADAR_ORDER.map((k, i) => pt(cx, cy, R * Math.min(ivMax, ivs[k]) / ivMax, i * Math.PI / 3).join(",")).join(" ");
    const labels = RADAR_ORDER.map((k, i) => {
      const a = i * Math.PI / 3, cls = tierClass(ivTier(ivs[k]));
      if (compact) { const [x, y] = pt(cx, cy, R + 13 + Math.abs(Math.sin(a)) * 14, a);
        return s("text", { class: cls, x, y: y + 4.5, "font-size": 12.5, "font-weight": 700, "text-anchor": "middle" }, `${STAT_LABELS[k]} ${ivs[k]}`); }
      const [x, y] = pt(cx, cy, R + 30, a);
      return s("text", { class: cls, x, y: y - 11, "font-size": 13, "font-weight": 700, "text-anchor": "middle" }, STAT_LABELS[k],
        s("tspan", { x, dy: 15 }, String(ivs[k])), s("tspan", { x, dy: 15 }, ivTier(ivs[k])));
    });
    return svgOf(W, H, ringsOf(cx, cy, R), spokesOf(cx, cy, R),
      s("polygon", { class: "grow poly " + tierClass(grade), style: `transform-origin:${cx}px ${cy}px`, points: poly }), labels,
      s("text", { class: "fade " + tierClass(grade), x: cx, y: cy + (compact ? 7 : 9), "font-size": compact ? 21 : 29, "font-weight": 700, "text-anchor": "middle" }, grade));
  };
}
// IVs unknown (a trainer's Pokemon): the frame, the stat names and a dash
function ivUnknown() {
  return (W, H) => {
    const cx = W / 2, cy = H / 2, R = Math.max(30, Math.min(W / 2 - 48, (H - 24) / 2 - 54));
    return svgOf(W, H, ringsOf(cx, cy, R), spokesOf(cx, cy, R), RADAR_ORDER.map((k, i) => {
      const [x, y] = pt(cx, cy, R + 30, i * Math.PI / 3);
      return s("text", { x, y: y - 11, fill: "#8a93a3", "font-size": 13, "font-weight": 700, "text-anchor": "middle" }, STAT_LABELS[k],
        s("tspan", { x, dy: 15 }, "–"), s("tspan", { x, dy: 15 }, " "));
    }));
  };
}
// the EV histogram: a column per stat, the highest one the tallest, the values above
function evHist(evs) {
  return (W, H) => {
    const vals = STAT_KEYS.map((k) => Math.max(0, evs?.[k] ?? 0));
    const max = Math.max(...vals, 1), slot = (W - 20) / 6, bw = slot * 0.66, base = H - 40, top = 22;
    return svgOf(W, H, s("line", { x1: 0, y1: base, x2: W, y2: base, stroke: "#3a404c" }), vals.map((v, i) => {
      const x = 10 + i * slot + (slot - bw) / 2, h = (base - top) * v / max;
      return [s("rect", { class: "bar-grow", style: `animation-delay:${i * 60}ms`, x, y: base - h, width: bw, height: h, rx: 2, fill: "var(--exp)" }),
        s("text", { class: "fade", style: `animation-delay:${350 + i * 60}ms`, x: x + bw / 2, y: base - h - 7, fill: v ? "#e6e8ec" : "#8a93a3",
          "font-size": 13, "font-weight": 700, "text-anchor": "middle" }, String(v)),
        s("text", { x: x + bw / 2, y: base + 16, fill: "#8a93a3", "font-size": 11, "text-anchor": "middle" }, STAT_LABELS[STAT_KEYS[i]])];
    }));
  };
}
// the damage taken: a vertex per attacking type (the game's order, "???" out), log scale x0 at the
// center to x4 outside; dots where not x1; labels: 3 letters in the type's color
function dmgRadar(sp, catalog) {
  return (W, H) => {
    const types = catalog.types.map((name, id) => ({ id, name })).filter((x) => x.id !== 9);
    const n = types.length, cx = W / 2, cy = H / 2;
    // (the labels get smaller with a small radar, down to 9.5 px)
    const fs = Math.max(9.5, Math.min(12.5, Math.min(W / 2 - 28, H / 2 - 18) / 7));
    const R = Math.max(30, Math.min(W / 2 - 2.24 * fs, H / 2 - 1.44 * fs));
    const r = (x) => (x === 0 ? 0 : R * (Math.log2(x) + 3) / 5);
    const f = types.map((x) => (sp && catalog.typeChart ? typeFactor(catalog.typeChart, x.id, sp.types) : 1));
    const pts = f.map((v, k) => pt(cx, cy, r(v), k * 2 * Math.PI / n));
    const rings = [0.25, 0.5, 1, 2, 4].map((x) => s("circle", { cx, cy, r: r(x), fill: "none", stroke: x === 1 ? "#58606e" : "#333944",
      "stroke-dasharray": x === 1 ? null : "3 3" }));
    const labels = types.map((x, k) => {
      const a = k * 2 * Math.PI / n, lab = x.name.slice(0, 3).toUpperCase(), cls = `type-${typeSlug(x.name)}`;
      const [lx, ly] = pt(cx, cy, R + 1.2 * fs, a);
      return s("text", { class: cls + " tl", x: lx, y: ly + 0.36 * fs, "font-size": fs, "font-weight": 700, "text-anchor": "middle" }, lab);
    });
    const spokes = types.map((_, k) => { const [x, y] = pt(cx, cy, R, k * 2 * Math.PI / n);
      return s("line", { x1: cx, y1: cy, x2: x, y2: y, stroke: "#333944" }); });
    // a dot under the pointer: bigger, with its type and factor beside it: "ELE × .5"
    const tipText = s("text", { y: 4.3, "font-size": 12, "font-weight": 700, "text-anchor": "middle" }), tipBox = s("rect", { x: -17, y: -10, width: 34, height: 20, rx: 4 });
    const tip = s("g", { class: "mu-tip", transform: `translate(${cx} ${cy})` }, tipBox, tipText); // (hidden inside the drawing: its box is measured)
    const dots = f.map((v, k) => {
      if (v === 1) return null;
      const [x, y] = pts[k], a = k * 2 * Math.PI / n, cls = tierClass(DAMAGE_TIERS[v]);
      const g = s("g", { class: "mu-pt " + cls }, s("circle", { class: "hit", cx: x, cy: y, r: 11 }),
        s("circle", { class: "fade dot", cx: x, cy: y, r: 3.5, fill: "currentColor" }));
      g.addEventListener("pointerenter", () => {
        // (the immunities are all at the center: named together)
        const named = v === 0 ? types.filter((_, i) => f[i] === 0) : [types[k]];
        const half = (4 * named.length + 2 + factorText(v).length) * 3.65 + 7;
        tipText.replaceChildren(...named.map((x) => s("tspan", { class: `type-${typeSlug(x.name)}`, style: "fill: var(--type)" }, x.name.slice(0, 3).toUpperCase() + " ")),
          s("tspan", {}, `× ${factorText(v)}`));
        tipBox.setAttribute("x", -half); tipBox.setAttribute("width", 2 * half);
        // (over or under the dot, on the center's side: away from the types' names, never out of the drawing)
        const side = Math.max(0, R + fs - half), tx = Math.max(cx - side, Math.min(cx + side, x)), ty = y + (y < cy - 1 ? 22 : -22);
        tip.setAttribute("transform", `translate(${tx} ${ty})`); tip.setAttribute("class", "mu-tip on " + cls);
        g.classList.add("hot");
      });
      g.addEventListener("pointerleave", () => { tip.setAttribute("class", "mu-tip"); g.classList.remove("hot"); });
      return g;
    });
    return svgOf(W, H, rings, spokes, s("polygon", { class: "grow", style: `transform-origin:${cx}px ${cy}px`, points: pts.map((p) => p.join(",")).join(" "),
      fill: "#6aa9ff", "fill-opacity": 0.18, stroke: "#6aa9ff", "stroke-width": 1.5 }), labels, dots, tip);
  };
}
// the charts of the element being drawn: element → { draw: (W, H) => svg, kind, cap }
const charts = new WeakMap();
const makers = new WeakMap(); // a field pane's cycling chart: how to draw each of its charts
const drawEl = (kind, draw, cap) => { const d = el("div", { class: "draw", "data-k": kind }); charts.set(d, { draw, kind, cap }); return d; };

// the detail's three (two) columns: every chart gets the room under its title, all as tall as the
// tallest radar (the histogram fills that height); the room left goes half between the titles and the
// charts, half above the Details
function drawCols(animate, limit = Infinity) {
  const wrap = $("dwrap"), draws = [...wrap.querySelectorAll(".cols .draw")];
  if (!draws.length) return;
  wrap.classList.remove("fit");
  const details = wrap.querySelector(".details");
  if (details) details.style.marginTop = "";
  for (const b of wrap.querySelectorAll(".col-body")) b.style.transform = "";
  for (const d of draws) { d.style.height = ""; d.style.marginTop = ""; d.replaceChildren(); }
  for (const h of wrap.querySelectorAll(".cols h2")) h.style.marginBottom = "";
  const CAP = PLAIN ? 18 : 30; // drawing to caption (closer when stacked: less room)
  const draw = (d, W, H) => {
    const c = charts.get(d), svgEl = c.draw(W, H), g = s("g");
    d.replaceChildren(svgEl);
    g.append(...svgEl.childNodes); svgEl.append(g);
    return { d, W, svgEl, g, bb: g.getBBox(), c };
  };
  let out = draws.map((d) => { const r = d.getBoundingClientRect(); return draw(d, Math.floor(r.width), Math.max(150, Math.min(limit, Math.floor(r.height)) - CAP)); });
  const radars = out.filter((o) => o.c.kind !== "ev");
  const maxH = Math.max(...(radars.length ? radars : out).map((o) => o.bb.height));
  out = out.map((o) => (o.c.kind === "ev" ? draw(o.d, o.W, maxH + 24) : o));
  for (const o of out) {
    o.g.setAttribute("transform", `translate(0 ${o.c.kind === "ev" ? 0 : 2 - o.bb.y + (maxH - o.bb.height) / 2})`);
    if (animate) o.svgEl.classList.add("anim");
    const h = maxH + CAP + 8;
    o.svgEl.setAttribute("height", h); o.svgEl.setAttribute("viewBox", `0 0 ${o.W} ${h}`);
    o.svgEl.append(s("text", { x: o.W / 2, y: maxH + CAP, fill: "#8a93a3", "font-size": 11.5, "text-anchor": "middle" }, o.c.cap));
    o.d.style.height = h + "px";
  }
  wrap.classList.add("fit");
  if (PLAIN) { fitStacked(out, CAP, draw); padTitles(wrap); return out; } // (stacked: the room left stays at the bottom)
  const left = wrap.getBoundingClientRect().bottom - parseFloat(getComputedStyle(wrap).paddingBottom) - (details ?? wrap.querySelector(".cols")).getBoundingClientRect().bottom;
  const half = Math.max(0, Math.floor(left / 2));
  for (const d of draws) d.style.marginTop = half + "px";
  const lower = Math.min(14, half);
  for (const b of wrap.querySelectorAll(".col-body")) b.style.transform = `translateY(${lower}px)`;
  if (details) details.style.marginTop = half + "px";
  return out;
}
// tablet (sections stacked): the EV histogram as tall as the data beside it (lower gains nothing: the
// section is as tall as its text), so the two sit side by side, centered on each other
function fitStacked(out, CAP, draw) {
  const ev = out.find((o) => o.c.kind === "ev");
  const body = ev?.d.parentElement?.querySelector(".col-body");
  if (!ev || !body) return;
  const h = Math.max(100, Math.round(body.getBoundingClientRect().height));
  const m = h - CAP - 8;
  const o = draw(ev.d, ev.W, m + 24);
  if (ev.svgEl.classList.contains("anim")) o.svgEl.classList.add("anim");
  o.svgEl.setAttribute("height", h); o.svgEl.setAttribute("viewBox", `0 0 ${o.W} ${h}`);
  o.svgEl.append(s("text", { x: o.W / 2, y: m + CAP, fill: "#8a93a3", "font-size": 11.5, "text-anchor": "middle" }, o.c.cap));
  ev.d.style.height = h + "px";
}
// tablet (sections stacked): at least TITLE_GAP px between a section's title line and what is under it
// (the chart's drawing or the text, whichever is higher); a section already further away stays as it is
const TITLE_GAP = 18, TITLE_GAP_TIGHT = 11; // (tight: only when that avoids scrolling)
function padTitles(wrap, gap = TITLE_GAP) {
  for (const h of wrap.querySelectorAll(".cols h2")) h.style.marginBottom = "";
  for (const c of wrap.querySelectorAll(".cols > .col")) {
    const h = c.querySelector("h2"), tops = [c.querySelector(".draw svg g"), c.querySelector(".col-body")]
      .filter(Boolean).map((e) => e.getBoundingClientRect()).filter((r) => r.height).map((r) => r.top);
    if (!h || !tops.length) continue;
    const short = gap - (Math.min(...tops) - h.getBoundingClientRect().bottom);
    if (short > 0) h.style.marginBottom = `${parseFloat(getComputedStyle(h).marginBottom) + short}px`;
  }
}
// the field's panes: each chart into its room, cut to its drawing; one height per pane (captions in line)
let PLAIN = false;
function drawPanes(animate, only = null) {
  for (const p of only ? [only] : $("dwrap").querySelectorAll(".pane")) {
    const out = [];
    for (const d of p.querySelectorAll(".draw")) {
      d.replaceChildren();
      d.style.alignContent = "";
      const r = d.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const c = charts.get(d);
      if (!c) continue;
      const W = Math.floor(r.width), H = Math.floor(r.height) - 30;
      const svgEl = c.draw(W, c.kind === "ev" ? Math.min(H, Math.round(W * 0.8)) : H);
      d.append(svgEl);
      out.push({ d, svgEl, bb: svgEl.getBBox(), c });
    }
    if (!out.length) continue;
    const h = Math.max(...out.map((o) => o.bb.height)) + 4;
    for (const o of out) {
      const y = o.c.kind === "ev" ? o.bb.y - (h - o.bb.height) + 2 : o.bb.y - (h - o.bb.height) / 2;
      o.svgEl.setAttribute("viewBox", `${o.bb.x - 2} ${y} ${o.bb.width + 4} ${h}`);
      o.svgEl.setAttribute("width", o.bb.width + 4); o.svgEl.setAttribute("height", h);
      if (animate) o.svgEl.classList.add("anim");
      o.d.append(el("div", { class: "pcap" }, o.c.cap));
    }
    const line = p.querySelector(".with-ivs .iv-strip th")?.getBoundingClientRect();
    const lineY = line?.height ? line.bottom - 0.5 : null; // (a low pane: no table)
    // narrow pane, one chart: in the room from the moves table's header down
    let topY = null;
    const th = out.length === 1 ? p.querySelector(".pane-in:has(.with-ivs) .dmoves th:nth-child(2)") : null;
    if (th) { const text = document.createRange(); text.selectNodeContents(th); topY = text.getBoundingClientRect().top; }
    if (lineY != null || topY != null || out.some((o) => o.d.classList.contains("dmg"))) levelCharts(out, animate, lineY, topY);
    // the small table's caption in line with the charts' (never up over its rows: many resistances)
    const cap = out[0].d.querySelector(".pcap")?.getBoundingClientRect();
    for (const c of lineY == null ? [] : p.querySelectorAll(".with-ivs .ev-caption")) {
      c.style.top = "";
      const r = c.getBoundingClientRect();
      if (r.height && cap) c.style.top = `${Math.max(0, cap.top - r.top)}px`;
    }
  }
}
// single battle: every drawing as tall as the tallest one, on the same foot; yours: the histogram's
// line continues the one of the IVs' table beside it (lineY)
const EV_FOOT = 20; // the histogram's line to the foot of the names under it
function levelCharts(out, animate, lineY = null, topY = null) {
  const was = out[0].svgEl.getBoundingClientRect();
  const foot = lineY != null ? lineY + EV_FOOT : was.bottom - 2;
  // drawn again until the drawing itself (not its margins) is as tall as wanted
  const fit = (o, tall) => {
    const W = Math.floor(o.d.clientWidth);
    let H = tall;
    for (let i = 0; i < 12; i++) { // (more turns when it is the width that holds a radar)
      const svgEl = o.c.draw(W, H);
      o.svgEl.replaceWith(svgEl);
      o.svgEl = svgEl; o.bb = svgEl.getBBox();
      const off = tall - o.bb.height;
      if (Math.abs(off) < 0.5) break;
      H += off;
    }
  };
  const room = Math.min(...out.map((o) => foot - o.d.getBoundingClientRect().top - 2)); // (nothing cut at the top)
  const hist = out[0].c.kind === "ev";
  let tall = Math.min(room, topY != null && hist ? foot - topY
    : Math.max(...out.map((o) => o.bb.height)) + foot - (was.bottom - 2)); // (the top stays where it was)
  for (const o of out) fit(o, tall);
  // (a radar the width keeps lower: all as tall as it)
  const low = Math.min(...out.map((o) => o.bb.height));
  if (low < tall - 1) { tall = low; for (const o of out) fit(o, tall); }
  for (const o of out) {
    const h = Math.ceil(o.bb.height) + 4;
    o.svgEl.setAttribute("viewBox", `${o.bb.x - 2} ${o.bb.y + o.bb.height + 2 - h} ${o.bb.width + 4} ${h}`);
    o.svgEl.setAttribute("width", o.bb.width + 4); o.svgEl.setAttribute("height", h);
    if (animate) o.svgEl.classList.add("anim");
    o.d.style.alignContent = "start";
    o.svgEl.style.marginTop = `${foot + 2 - h - o.d.getBoundingClientRect().top}px`;
    // (one chart, a radar: halfway between the header's line and its caption, which stays there)
    const cap = o.d.querySelector(".pcap");
    if (topY == null || hist || !cap) continue;
    const up = Math.max(0, (cap.getBoundingClientRect().top - topY - o.bb.height) / 2 - (cap.getBoundingClientRect().top - foot));
    o.svgEl.style.marginTop = `${parseFloat(o.svgEl.style.marginTop) - up}px`;
    cap.style.marginTop = `${up}px`;
  }
}
// in a battle, the list with both sides' teams, VS at its middle: the rows at their usual height if
// each side fits in its half, else tighter; still too tall, two Pokemon per row in every team (the
// same tight rows, the list twice as wide)
function fitList() {
  const list = $("dlist");
  list.classList.remove("tight", "pairs");
  const [own, foe] = list.querySelectorAll(".team");
  if (!foe) return;
  // (a side taller than its half pushes VS off the middle, or makes the list scroll)
  const over = () => list.scrollHeight > list.clientHeight + 1 || Math.abs(own.offsetHeight - foe.offsetHeight) > 1;
  if (over()) list.classList.add("tight");
  if (over()) list.classList.add("pairs");
}
// draws what the detail shows; animate = the entrance (a new Pokemon picked), not on a snapshot or a resize
export function deskDraw(animate = false) {
  const det = $("ddetail");
  if ($("dlist")) fitList();
  if (!det || det.hidden || !det.clientWidth) return;
  animate = animate && !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  PLAIN = det.clientWidth <= 66 * 14;
  if ($("dwrap").classList.contains("field")) { drawPanes(animate); return; }
  const wrap = $("dwrap");
  // tablet (stacked): the EVs lower first (fitStacked); still too tall, the two radars lower too.
  // True if it fits.
  const fit = () => {
    const out = drawCols(animate);
    let radar = out?.find((o) => o.c.kind !== "ev"), limit = radar ? parseFloat(radar.d.style.height) : 0;
    for (let i = 0; PLAIN && radar && i < 6; i++) {
      const over = det.scrollHeight - det.clientHeight;
      if (over <= 0 || limit <= 160) break;
      limit = Math.max(160, limit - Math.ceil(over / 2) - 2);
      drawCols(animate, limit);
    }
    return det.scrollHeight <= det.clientHeight;
  };
  wrap.classList.toggle("even", PLAIN); // (stacked: every section as tall as the tallest, where they fit)
  if (!fit() && PLAIN) { wrap.classList.remove("even"); fit(); }
  const over = det.scrollHeight - det.clientHeight;
  if (PLAIN && over > 0 && over <= 3 * (TITLE_GAP - TITLE_GAP_TIGHT)) padTitles($("dwrap"), TITLE_GAP_TIGHT);
}

// ---------------------------------------------------------------- pieces
const dmonIcon = (url, mark, big, extra) => el("span", { class: "dicon" + (big ? " big" : "") }, monIcon(url, mark), extra);
const genderOfMon = (mon, sp) => { const g = genderOf(mon.pid, sp?.genderRatio); return g ? el("span", { class: g === "male" ? "m" : "f" }, g === "male" ? "♂" : "♀") : null; };

// the status badge; hovered, it says what the status does
function statusTip(status, hp, t, abilityId) {
  const b = statusBadge(status, hp);
  if (b && status && hp?.current !== 0) b.title = t(`effect.${status === "par" && !slowedByParalysis(status, abilityId) ? "parQuickFeet" : status}`);
  return b;
}
// identity: icon (status at its bottom left), name, gender, shiny, types;
// level, item, (opponent) EV yield; HP / EXP (or hatch) bars; a Day Care's steps and fee
function whoBlock(mon, ctx) {
  const { snap, t } = ctx, catalog = snap.catalog;
  const sp = catalog.species[String(mon.speciesId)];
  const name = speciesName(snap, mon.speciesId);
  const hp = ctx.battle?.hp ?? mon.hp ?? null;
  const status = mon.isEgg ? null : statusTip(ctx.battle ? ctx.battle.status : mon.status, hp, t, abilityOf(catalog, mon)?.id); // (on the field: the battle's, more current)
  const item = mon.heldItemId > 0 && !mon.isEgg ? catalog.items?.[String(mon.heldItemId)] ?? `#${mon.heldItemId}` : null;
  const url = ctx.icons(iconName(mon), true);
  const eff = natureEffect(mon.natureId);
  const form = formName(catalog, mon);
  const names = [name, " ", genderOfMon(mon, sp),
    isShiny(mon.pid, mon.otId) ? el("span", { class: "dshiny", title: "Shiny" }, "★") : null];
  return el("div", { class: "who" },
    dmonIcon(url, ctx.mark(mon), true, [
      ctx.onField && !ctx.pane ? el("span", { class: "dfield-dot" }) : null, // (as in the list; the VS view: all are)
      status ? el("span", { class: "icon-status" }, status) : null]),
    el("div", { class: "id" },
      el("div", { class: "nm" }, form ? el("span", { class: "with-form" }, el("span", { class: "sp" }, names), el("span", { class: "form", title: form }, form)) : names,
        !mon.isEgg && mon.nickname && mon.nickname !== name ? el("span", { class: "nick muted" }, mon.nickname) : null),
      sp ? el("div", { class: "badges tline" }, sp.types.map((id) => badge(catalog.types[id]))) : null,
      el("div", { class: "lvline" }, mon.level != null ? el("b", {}, `Lv.${mon.level}`) : null,
        ctx.showNature ? [" \u00a0", el("b", { class: "nat" }, NATURES[mon.natureId]), eff ? el("span", { class: "muted" }, ` (+${STAT_LABELS[eff.up]} -${STAT_LABELS[eff.down]})`) : null] : null,
        item ? [" \u00a0", el("span", { class: "muted" }, t("item.label").replace(/:$/, "")), " ", item] : null,
        !ctx.own && !ctx.ally && sp ? el("span", { class: "ev-y" }, " \u00a0", el("span", { class: "muted" }, t("battle.yield")), " ", evYieldText(sp.evYield, t)) : null)),
    el("div", { class: "bars2" },
      hp && !mon.isEgg && !ctx.box ? hpBlock(hp, ctx.barKey) : null,
      ctx.own && mon.exp && !mon.isEgg ? expBlock(mon.exp, t, ctx.barKey ?? null, mon.level)
        : ctx.expRoom ? expPlace() : null, // (beside or facing yours: the same room, so everything under them lines up)
      mon.isEgg && !mon.waiting ? hatchBlock(mon, snap, t) : null),
    ctx.daycare && !mon.isEgg ? el("div", { class: "dcline" },
      el("span", {}, el("span", { class: "muted" }, t("daycare.steps")), " ", ctx.daycare.steps.toLocaleString("en-US")),
      ctx.daycare.cost != null ? el("span", {}, el("span", { class: "muted" }, t("daycare.cost")), " ", `${ctx.daycare.cost.toLocaleString("en-US")}₽`) : null) : null);
}
// the stage chart, the phone's (view.js stageChart): a row per stat, a bar from the zero line left or
// right, the stat as the turn uses it at the end. No status under it: it is on the icon.
const stagesBlock = (b, ctx, abilityId) => el("div", { class: "stg" }, stageChart(b, ctx.t, ctx.rival ?? null, null, abilityId));
// the moves: type (3 letters), name, Cat, Pow, Acc, PP; on the field a × column per Pokemon of the
// other side (STAB × type chart, headed by its icon)
// (atLeast: with fewer moves, empty rows keep the room of that many)
function movesTable(mon, ctx, compact = false, atLeast = 0) {
  const { snap, t } = ctx, catalog = snap.catalog, rules = snap.game?.rules;
  const sp = catalog.species[String(mon.speciesId)];
  const moves = ctx.battle?.moves ?? mon.moves ?? [];
  const vs = !catalog.typeChart ? [] : (ctx.targets ?? []).map((x) => {
    const m = monOf(snap, x);
    const types = m ? catalog.species[String(m.speciesId)]?.types : null;
    return types ? { mon: m, types } : null;
  }).filter(Boolean);
  const cats = ctx.category ?? true; // (a setting)
  const cols = el("colgroup", {}, el("col", { class: "c-type" }), el("col"), !cats ? null : el("col", { class: "c-cat cat" }), el("col", { class: "c-num" }),
    compact ? null : el("col", { class: "c-num" }), el("col", { class: "c-pp" }), vs.map(() => el("col", { class: "c-x" })));
  const head = el("tr", {}, el("th"), el("th", { style: "text-align:left" }, t("desk.move")), !cats ? null : el("th", { class: "cat" }, t("move.cat")),
    el("th", {}, t("move.pow")), compact ? null : el("th", {}, t("move.acc")), el("th", {}, t("move.pp")),
    vs.map((v) => el("th", { class: "xh" }, el("span", { class: "dicon xs" }, monIcon(ctx.icons(iconName(v.mon), true))))));
  const rows = moves.map((m) => {
    const info = catalog.moves?.[String(m.id)];
    let type = info?.type, power = info?.power;
    if (m.id === HIDDEN_POWER && mon.ivs) { const h = hiddenPower(mon.ivs); type = h.typeId; power = h.power; }
    if ((m.id === RETURN || m.id === FRUSTRATION) && mon.friendship != null && !mon.isEgg) {
      power = Math.floor(10 * (m.id === RETURN ? mon.friendship : 255 - mon.friendship) / 25);
    }
    const special = type == null || !power ? null : m.id === HIDDEN_POWER ? isHiddenPowerSpecial(type, rules) : isSpecialMove(info, rules);
    const cat = special == null ? "" : special ? "SpA" : "Atk";
    const pow = power == null ? "?" : power === 0 ? "" : power === 1 ? t("move.varies") : String(power);
    const acc = info == null ? "?" : info.accuracy === 0 ? "" : String(info.accuracy);
    const pp = ppState(m.pp, m.ppMax);
    const stab = sp?.types.includes(type) ? 1.5 : 1;
    return el("tr", {}, el("td", {}, type != null ? badge(catalog.types[type], true) : null), el("td", {}, info?.name ?? `#${m.id}`),
      !cats ? null : el("td", { class: "cat" }, cat), el("td", {}, pow), compact ? null : el("td", {}, acc),
      el("td", { class: pp ? "pp-" + pp : null }, `${m.pp}/${m.ppMax ?? "?"}`),
      vs.map((v) => { if (!power) return el("td");
        const f = typeFactor(catalog.typeChart, type, v.types) * stab;
        return el("td", { class: "x " + (factorText(f).length > 3 ? "long " : "") + (FACTOR_TIERS[f] ? tierClass(FACTOR_TIERS[f]) : "") }, factorText(f)); }));
  });
  for (let i = rows.length; i < atLeast; i++) rows.push(el("tr", { class: "pad", "aria-hidden": "true" }, el("td", {}, badge("\u00a0")), el("td", {}, "\u00a0")));
  return el("table", { class: "dmoves" + (compact ? " compact" : "") + (vs.length ? " has-x" : "") }, cols, el("tbody", {}, head, rows));
}
// the stats table (no IV row: the radar has them): yours EV, (Base), Stats, Pending, Next Lv.; an opponent's (Base), Stats
function statsTable(mon, ctx) {
  const { snap, t } = ctx, rules = snap.game?.rules, sp = snap.catalog.species[String(mon.speciesId)];
  const row = (label, vals, cls = () => null) => el("tr", {}, el("td", {}, label), STAT_KEYS.map((k) => el("td", { class: cls(vals[k]) }, vals[k] ?? "")), el("td"));
  const rows = [el("tr", {}, el("th"), STAT_KEYS.map((k) => el("th", {}, STAT_LABELS[k])), el("th"))];
  const stats = mon.stats ?? (sp && mon.ivs && mon.level ? calcStats(sp.baseStats, mon.ivs, mon.evs ?? {}, mon.level, mon.natureId, rules) : null);
  if (ctx.own && !mon.isEgg && mon.evs) rows.push(row(t("row.ev"), Object.fromEntries(STAT_KEYS.map((k) => [k, mon.evs[k] > 0 ? mon.evs[k] : ""]))));
  if (ctx.baseStats && sp?.baseStats) rows.push(row(t("row.base"), sp.baseStats));
  if (stats) rows.push(row(t("row.stats"), ctx.battle && !ctx.own ? { ...stats, ...ctx.battle.stats } : stats));
  if (ctx.own && stats && sp && !mon.isEgg && mon.ivs) {
    if (mon.stats && !ctx.box) {
      const next = calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level, mon.natureId, rules);
      rows.push(row(t("row.pending"), Object.fromEntries(STAT_KEYS.map((k) => { const d = next[k] - mon.stats[k]; return [k, d > 0 ? `+${d}` : d < 0 ? `${d}` : ""]; })),
        (v) => (String(v).startsWith("+") ? "up" : String(v).startsWith("-") ? "down" : null)));
    }
    if (mon.level < (rules?.maxLevel ?? 100)) rows.push(row(t("row.nextLevel"), calcStats(sp.baseStats, mon.ivs, mon.evs, mon.level + 1, mon.natureId, rules)));
  }
  return el("table", { class: "dstats" }, el("colgroup", {}, el("col", { class: "c-label" }), STAT_KEYS.map(() => el("col")), el("col", { class: "c-end" })),
    el("tbody", {}, rows));
}
// the analysis as the columns' text: Nature, IVs (a line each: good, poor, wasted), Hidden Power, Others
function analysisParts(mon, result, ctx) {
  const { t, snap } = ctx;
  const lines = analysisLines(result, t, snap.catalog.types);
  const by = (label) => lines?.find((l) => l.label === label);
  const eff = natureEffect(mon.natureId);
  const natureText = by(t("an.l.nature"))?.text.replace(/^[^:]*:\s*/, "");
  const nature = [el("dt", {}, t("an.l.nature")), el("dd", {}, el("b", {}, NATURES[mon.natureId]),
    eff ? el("span", { class: "muted" }, ` (+${STAT_LABELS[eff.up]} -${STAT_LABELS[eff.down]})`) : null,
    natureText ? [el("br"), colored(natureText)] : null)];
  if (!lines) return { nature, rest: [], evs: null };
  const ivParts = by(t("an.l.ivs")).text.split(" | ").filter((p) => !p.endsWith(": " + t("an.none")));
  const others = by(t("an.l.others"));
  return { nature, rest: [
    el("dt", {}, t("an.l.ivs")), el("dd", {}, ivParts.flatMap((p, i) => [i ? el("br") : null, colored(p)])),
    el("dt", {}, t("fact.hiddenPower")), el("dd", {}, colored(by(t("an.l.hidpow")).text)),
    others ? [el("dt", {}, t("an.l.others")), el("dd", {}, others.text)] : null],
  evs: by(t("an.l.evs"))?.text ?? null };
}
const verdictBlock = (result, ctx, cls = "verdict") => {
  const { t } = ctx, v = result.verdict;
  const as = result.branched ? t("an.branched", { name: result.finalName }) : result.finalName;
  return el("div", { class: cls },
    el("span", { class: "v-label" }, t("desk.verdict")),
    el("span", { class: "v-grade " + tierClass(v.tier) }, v.tier),
    el("span", { class: "v-why" }, t("desk.ivs"), " ", el("span", { class: tierClass(v.ivTier) }, v.ivTier), ", ", t("desk.nature"), " ", verdictWord(t, v.natureVerdict)),
    el("span", { class: "v-role muted" }, t("desk.as", { as, role: t("role." + result.role) })));
};
const ability = (mon, ctx, full = true) => {
  const a = abilityOf(ctx.snap.catalog, mon);
  return a ? [el("dt", {}, ctx.t("fact.ability")), el("dd", {}, el("b", {}, a.name), hiddenTag(a, ctx.t), full ? [" ", el("span", { class: "muted" }, a.description)] : null)] : null;
};
const col = (title, chart, ...body) => el("div", { class: "col" }, el("h2", {}, title), chart, el("div", { class: "col-body" }, body));
// the Details line: OT, Met, Ball, Game, Friendship (yours)
function detailsLine(mon, ctx) {
  const dl = originList(mon, ctx);
  dl.className = "details";
  if (ctx.own) { // (Growth is in the Training column)
    const dts = [...dl.querySelectorAll("dt")];
    const g = dts.find((d) => d.textContent === ctx.t("origin.growth"));
    if (g) { g.nextElementSibling?.remove(); g.remove(); }
  }
  for (const n of dl.querySelectorAll("dd.growth .muted")) n.remove(); // (the long notes: not on one line)
  if (ctx.own) { // always two rows of three: each label with its value in a cell
    dl.classList.add("grid");
    const date = dl.querySelector(".met-date");
    date?.remove();
    for (const dt of [...dl.querySelectorAll("dt")]) {
      const dd = dt.nextElementSibling, cell = el("div", { title: dd.textContent });
      dt.before(cell); cell.append(dt, dd);
    }
    // the day it was met: a cell of its own under Met's, lined up with the place (the label
    // is there again, not visible)
    if (date) {
      const cell = el("div", {}, el("dt", { class: "ghost", "aria-hidden": "true" }, ctx.t("origin.met")), el("dd", {}, date));
      if (dl.children[4]) dl.children[4].before(cell); else dl.append(cell);
    }
  }
  return dl;
}

// ---------------------------------------------------------------- views
const wrapEl = () => $("dwrap");
const typeOf = (mon, snap) => { const sp = snap.catalog.species[String(mon.speciesId)]; return sp ? snap.catalog.types[sp.types[0]] : null; };
function setType(mon, snap) {
  const tp = typeOf(mon, snap);
  wrapEl().className = "dwrap" + (tp ? ` type-${typeSlug(tp)}` : "");
}
// one of your Pokemon (party, PC, Day Care): Potential | Training | Battle, Details under them;
// a wild one: the same without Details (it has no OT, ball, friendship yet)
function ownDetail(mon, ctx) {
  const { snap, t } = ctx, rules = snap.game?.rules;
  const sp = snap.catalog.species[String(mon.speciesId)];
  setType(mon, snap);
  if (mon.invalid) { wrapEl().replaceChildren(el("div", { class: "dinvalid" }, dmonIcon(ctx.icons(0), null, true), el("p", { class: "hint-title" }, t("mon.invalid")))); return; }
  if (mon.waiting) return eggDetail(mon, ctx);
  const result = mon.ivs ? analyze(mon, snap.catalog, rules) : null;
  const parts = analysisParts(mon, result, ctx);
  const growth = growthRow(mon, ctx);
  wrapEl().replaceChildren(
    el("div", { class: "head" }, whoBlock(mon, ctx), result ? verdictBlock(result, ctx) : el("div", { class: "verdict" })),
    el("div", { class: "cols" },
      col(t("desk.potential"), mon.ivs ? drawEl("iv", ivRadar(mon.ivs, rules?.ivMax ?? 31, ivGrade(result, mon), false), `${sum(mon.ivs)} / ${6 * (rules?.ivMax ?? 31)} IVs`) : el("div", { class: "draw" }),
        el("dl", { class: "an" }, parts.nature, parts.rest)),
      col(t("desk.training"), drawEl("ev", evHist(mon.evs), `${sum(mon.evs)} / ${rules?.evCapTotal ?? 510} EVs`),
        statsTable(mon, ctx),
        el("dl", { class: "an" }, parts.evs ? [el("dt", {}, t("desk.suggested")), el("dd", {}, parts.evs)] : null, growth)),
      col(t("desk.battle"), drawEl("dmg", dmgRadar(sp, snap.catalog), t("matchups.title")),
        movesTable(mon, ctx), el("dl", { class: "an" }, ability(mon, ctx)))),
    ctx.own ? detailsLine(mon, ctx) : "");
}
// a trainer's Pokemon: Stats (IVs unknown: the frame) | Battle; Details = Growth
function trainerDetail(mon, ctx) {
  const { snap, t } = ctx, sp = snap.catalog.species[String(mon.speciesId)];
  setType(mon, snap);
  wrapEl().replaceChildren(
    el("div", { class: "head two" }, whoBlock(mon, ctx)),
    el("div", { class: "cols two" },
      col(t("desk.stats"), drawEl("iv", ivUnknown(), t("desk.ivsUnknown")),
        statsTable(mon, ctx), el("dl", { class: "an" }, el("dt", {}, t("an.l.nature")), el("dd", {}, el("b", {}, NATURES[mon.natureId])))),
      col(t("desk.battle"), drawEl("dmg", dmgRadar(sp, snap.catalog), t("matchups.title")),
        movesTable(mon, ctx), el("dl", { class: "an" }, ability(mon, ctx)))),
    el("dl", { class: "details" }, growthRow(mon, ctx)?.map((n) => { if (n.tagName === "DD") for (const m of n.querySelectorAll(".muted")) m.remove(); return n; })));
}
// the egg waiting at a Day Care: what is known before it is collected
function eggDetail(mon, ctx) {
  const { snap, t } = ctx;
  const dl = originList(mon, ctx);
  dl.className = "an";
  dl.append(el("dt", {}, t("origin.hatch")), el("dd", {}, t("hatch.about", { steps: hatchProgress(mon, snap).steps.toLocaleString("en-US") })),
    ...(ability(mon, ctx) ?? []));
  wrapEl().classList.add("egg-wrap");
  wrapEl().replaceChildren(el("div", { class: "head" }, whoBlock(mon, { ...ctx, showNature: true })),
    el("div", { class: "eggcols" },
      el("div", { class: "panel" }, el("h2", {}, t("back.details")), dl),
      el("div", { class: "panel" }, el("h2", {}, t("back.moves"), " ", el("span", { class: "muted note" }, `(${t("back.ifCollectedNow")})`)), movesTable(mon, ctx))));
}
// the field: the opponent's half above, VS, yours below; a pane per Pokemon on the field
function fieldView(env) {
  const { snap, t } = env, rules = snap.game?.rules, dbl = !!snap.battle.double;
  wrapEl().className = "dwrap field" + (dbl ? " dbl" : "");
  const pane = (m, a) => {
    const own = a.side === "player", base = deskCtx(env, m, a.side), ctx = { ...base, pane: true, expRoom: base.ally || (!dbl && !own) };
    const sp = snap.catalog.species[String(m.speciesId)];
    const known = !own && !ctx.trainer && !!m.ivs;
    const result = known ? analyze(m, snap.catalog, rules) : null;
    const key = KEY[a.side] + m.slot;
    const ivCap = m.ivs ? `${sum(m.ivs)} / ${6 * (rules?.ivMax ?? 31)} IVs` : "";
    const evCap = `${sum(m.evs)} / ${rules?.evCapTotal ?? 510} EVs`;
    const make = { iv: () => ivRadar(m.ivs, rules?.ivMax ?? 31, ivGrade(analyze(m, snap.catalog, rules), m), PLAIN || dbl), ev: () => evHist(m.evs), dmg: () => dmgRadar(sp, snap.catalog) };
    const caps = { iv: ivCap, ev: evCap, dmg: t("matchups.title") };
    const cycle = own ? ["iv", "ev", "dmg"] : known ? ["iv", "dmg"] : ["dmg"];
    const first = own ? (["iv", "ev", "dmg", "dmg"][env.settings.battleChart] ?? "ev") : (env.settings.wildChart === 2 ? "dmg" : cycle[0]);
    const pick = cycle.includes(state.chartPick[key]) ? state.chartPick[key] : cycle.includes(first) ? first : cycle[0];
    const ca = dbl ? null : own ? "ev" : known ? "iv" : null;
    // (the drawings are made when drawn: the size of the room is known then)
    const lazy = (k) => (W, H) => make[k]()(W, H);
    const cyc = drawEl(pick, lazy(pick), caps[pick]);
    cyc.classList.add("cyc");
    if (cycle.length > 1) { cyc.classList.add("can"); cyc.title = t("desk.nextChart"); cyc.dataset.cycle = cycle.join(" "); cyc.dataset.key = key;
      makers.set(cyc, { lazy, caps }); }
    // a double in a narrow window: the same charts as small tables under the stages (a click: the next)
    // (a single battle, yours and a wild one's: under the stages in every window, on its own; a
    // trainer's: only its room, for the same layout)
    // (a wild one's: seen only in a narrow pane, with one chart beside; class "foe")
    const stripOf = (k, first) => {
      const strips = Object.entries({ iv: own || known ? ivStrip(m, rules ?? {}) : null, ev: own ? evStrip(m, rules ?? {}) : null,
        dmg: damageStrip(sp, snap.catalog, t) }).filter(([, e]) => e);
      for (const [x, e] of strips) e.setAttribute("data-k", x);
      return strips.length ? el("div", { class: "dstrip" + (strips.length > 1 ? " can" : "") + (own ? "" : " foe"), "data-key": k, "data-show": state.chartPick[k] ?? first,
        title: strips.length > 1 ? t("desk.nextChart") : null }, strips.map(([, e]) => e)) : null;
    };
    const strip = dbl ? stripOf(key, pick) : null;
    const stages = stagesBlock(a, ctx, abilityOf(snap.catalog, m)?.id);
    if (!dbl && (m.ivs || !own)) {
      stages.className = "stg with-ivs";
      stages.append(own || known ? stripOf(key + " strip", own ? "iv" : "dmg")
        : el("div", { class: "dstrip" }, ivStrip({ ivs: Object.fromEntries(STAT_KEYS.map((k) => [k, 0])) }, rules ?? {})));
    }
    const who = whoBlock(m, ctx);
    if (result && dbl) who.append(el("b", { class: "wgrade " + tierClass(result.verdict.tier) }, result.verdict.tier)); // (which one to catch)
    const p = el("div", { class: "pane" + (a.hp?.current === 0 ? " fainted" : "") + (ca ? "" : " no-ca") + (typeOf(m, snap) ? ` type-${typeSlug(typeOf(m, snap))}` : ""), "data-key": key },
      el("div", { class: "pane-in" },
        who,
        result && !dbl ? verdictBlock(result, ctx, "sverdict") : null, // (wide pane: beside the name, instead of over the charts)
        stages,
        strip,
        el("div", { class: "pcharts" },
          result && !dbl ? verdictBlock(result, ctx, "pverdict") : null,
          ca ? (() => { const d = drawEl(ca, lazy(ca), caps[ca]); d.classList.add("ca"); return d; })() : null,
          (() => { const d = drawEl("dmg", lazy("dmg"), caps.dmg); d.classList.add("dmg"); return d; })(),
          cyc),
        el("div", { class: "pmoves" }, movesTable(m, ctx, dbl, 4)),
        el("div", { class: "pfoot" },
          (() => { const ab = abilityOf(snap.catalog, m); return el("div", {}, el("span", { class: "fl" }, t("fact.ability")), el("b", {}, ab?.name ?? "", hiddenTag(ab, t))); })(),
          own || ctx.ally || !sp ? null : el("div", { class: "r" }, el("span", { class: "fl" }, t("battle.yield")), el("b", {}, evYieldText(sp.evYield, t))))));
    return p;
  };
  const half = (side) => el("div", { class: "half" }, env.fieldOrder(env.active, side).map((a) => {
    const m = monOf(snap, a);
    return m ? pane(m, a) : null;
  }));
  wrapEl().replaceChildren(half("opponent"), el("div", { class: "vsdiv" }, el("b", {}, "VS")), half("player"));
}

// the party list: your team (and an ally's, under their name); in a battle VS (= the field) and the opponent's team at the bottom
function renderList(env) {
  const { snap, t } = env;
  const row = (m, side) => {
    const own = side === "player", key = KEY[side] + m.slot;
    const a = env.activeOf(side, m.slot);
    const hp = a?.hp ?? m.hp;
    const sp = snap.catalog.species[String(m.speciesId)];
    const fnt = !m.isEgg && hp?.current === 0;
    const status = m.isEgg ? null : statusTip(a ? a.status : m.status, hp, t, abilityOf(snap.catalog, m)?.id);
    const pct = (x) => `${Math.max(0, Math.min(100, x * 100)).toFixed(1)}%`;
    const exp = own && m.exp && !m.isEgg ? (expProgress(m.exp)?.fraction ?? 1) : null;
    // (the bars' keys and positions: the detail's bars' own, they move together; main.js animateBars)
    const barKey = m.pid == null ? null : `${own ? "o" : "f"}${m.pid}`;
    const hb = hp && !m.isEgg ? hpBar(hp.current, hp.max) : null, hpPos = hb ? hb.pixels / HP_BAR_PIXELS : 0;
    const b = el("button", { type: "button", class: "drow" + (side === "opponent" ? " foe" : "") + (key === state.sel ? " on" : "") + (a ? " field" : "") + (fnt ? " fnt" : ""),
      "data-key": key, title: m.invalid ? t("mon.invalid") : speciesName(snap, m.speciesId) },
      el("span", { class: "ic" }, el("span", { class: "dicon" }, monIcon(env.icons(m.invalid ? 0 : iconName(m), true), env.mark(m))),
        el("span", { class: "dfield-dot" }), status ? el("span", { class: "icon-status" }, status) : null),
      el("span", { class: "dname" }, el("span", {}, m.invalid ? t("mon.invalid") : m.isEgg ? t("tag.egg") : speciesName(snap, m.speciesId)),
        m.invalid ? null : genderOfMon(m, sp)),
      el("span", { class: "lv muted" }, m.level != null && !m.isEgg ? `Lv.${m.level}` : ""),
      el("span", { class: "bars" }, hb ? el("span", { class: "mini hp", "data-key": barKey, "data-pos": hpPos }, el("i", { class: `hp-${hb.level}`, style: `width:${pct(hpPos)}` })) : null,
        exp != null ? el("span", { class: "mini exp", "data-key": m.level == null ? null : barKey, "data-pos": (m.level ?? 0) + (expProgress(m.exp) ? exp : 0) }, el("i", { style: `width:${pct(exp)}` })) : null,
        m.isEgg ? el("span", { class: "mini hatch" }, el("i", { class: "hatch-fill", style: `width:${pct(hatchProgress(m, snap).done)}` })) : null),
      side !== "opponent" || !sp ? null : el("span", { class: "yield" }, evYieldText(sp.evYield, t)));
    return b;
  };
  const list = $("dlist");
  if (!env.inBattle) { list.replaceChildren(...env.party.map((m) => row(m, "player"))); return; }
  const team = (name) => el("small", { class: "team-name" }, name);
  list.replaceChildren(el("div", { class: "team" }, env.party.map((m) => row(m, "player")),
    env.ally.length ? [team(snap.battle.ally?.trainer?.name || t("view.ally")), env.ally.map((m) => row(m, "ally"))] : null),
    // (redrawn at every snapshot: the delay keeps the 2 s glow going from where it was)
    el("button", { type: "button", class: "dvs" + (state.sel === "vs" ? " on" : ""), "data-key": "vs" },
      el("b", { style: `animation-delay:-${Math.round(performance.now() % 2000)}ms` }, "VS")),
    // the opponent's, under whose they are
    el("div", { class: "team foe-team" }, opponentTeams(snap).map((x) => [
      team(!env.trainer ? t("desk.wild") : trainerName(x.trainer) || t("view.opponent")), x.mons.map((m) => row(m, "opponent"))])));
}

// a card's context (main.js) plus what the desktop needs: the held-item mark, the bars' keys (their moves)
const deskCtx = (env, m, side) => ({ ...env.ctxFor(m, side), mark: env.mark, barKey: m.pid == null ? null : `${side === "player" ? "o" : "f"}${m.pid}` });
// a row's / pane's key: whose Pokemon, and its slot
const KEY = { player: "o", ally: "a", opponent: "e" };
const SIDE = { o: "player", a: "ally", e: "opponent" };

// ---------------------------------------------------------------- entry points
// The party view (main.js, every render while it shows): picks what is shown and draws it.
// env: { snap, t, settings, party, ally (their party, or []), foes, active, activeOf(side, slot), fieldOrder, inBattle, trainer,
//        icons(id, centered), mark(mon), ctxFor(mon, side) (the card's context), setTitle(key) }
export function deskParty(env) {
  const keys = [...env.party.map((m) => "o" + m.slot), ...(env.inBattle ? [...env.ally.map((m) => "a" + m.slot), "vs", ...env.foes.map((m) => "e" + m.slot)] : [])];
  const fieldOwn = env.active.filter((a) => a.side === "player").map((a) => "o" + a.slot);
  if (env.inBattle && !state.wasBattle) state.sel = "vs"; // a battle starts: the field
  if (!env.inBattle && state.wasBattle && (state.sel === "vs" || /^[ae]/.test(state.sel ?? ""))) state.sel = state.ownField ?? keys[0] ?? null;
  if (env.inBattle && fieldOwn.length) state.ownField = fieldOwn[0];
  if (!env.inBattle) state.chartPick = {};
  state.wasBattle = env.inBattle;
  document.documentElement.classList.toggle("dbattle", env.inBattle);
  if (state.sel === "vs" && !env.active.length) state.sel = env.inBattle ? "vs" : keys[0];
  if (!keys.includes(state.sel)) state.sel = keys[0] ?? null;
  state.keys = keys;
  renderList(env);
  const sel = state.sel;
  $("ddetail").hidden = !sel;
  if (!sel) return;
  const shown = sel + "|" + (env.snap.save?.id ?? "");
  const animate = shown !== state.lastShown;
  state.lastShown = shown;
  const top = $("ddetail").scrollTop;
  if (sel === "vs") {
    env.setTitle(env.active.length ? "view.battle" : null);
    if (!env.active.length) { wrapEl().className = "dwrap waiting"; wrapEl().replaceChildren(env.spinner()); }
    else fieldView(env);
  } else {
    const side = SIDE[sel[0]], own = side === "player";
    const m = monOf(env.snap, { side, slot: Number(sel.slice(1)) });
    env.setTitle(own ? "view.party" : side === "ally" ? "view.ally" : env.trainer ? "view.opponent" : "view.wild");
    const ctx = deskCtx(env, m, side);
    if (own || m.invalid || !ctx.trainer) ownDetail(m, ctx); else trainerDetail(m, ctx);
  }
  $("ddetail").scrollTop = top;
  deskDraw(animate);
}
// a PC / Day Care entry (main.js's list): its detail; entry null = nothing to show
export function deskEntry(env, entry, kind) {
  document.documentElement.classList.remove("dbattle"); // (the PC's detail: never the battle's header)
  $("ddetail").hidden = !entry;
  if (!entry) { state.lastShown = null; return; }
  const shown = `${kind}|${entry.mon.pid}|${entry.mon.waiting ? "w" : ""}`;
  const animate = shown !== state.lastShown;
  state.lastShown = shown;
  const top = $("ddetail").scrollTop;
  ownDetail(entry.mon, env.ctx);
  $("ddetail").scrollTop = top;
  deskDraw(animate);
}
// the party view's ↑ ↓: the previous / next row (VS included)
export function deskStep(d) {
  const k = state.keys ?? [];
  if (k.length) state.sel = k[(k.indexOf(state.sel) + d + k.length) % k.length];
}
// clicks: a row of the party list or a field pane picks it (onPick: main.js redraws); a field pane's
// chart that cycles shows its next chart (that pane alone redrawn, animated). A change of the
// detail's size redraws its charts (no entrance).
export function deskSetup({ onPick }) {
  $("dlist").addEventListener("click", (e) => {
    const b = e.target.closest?.(".drow, .dvs"); // (not [data-key]: the small bars have their own)
    if (b) { state.sel = b.dataset.key; onPick(); }
  });
  $("dwrap").addEventListener("click", (e) => {
    const c = e.target.closest?.(".draw.cyc.can");
    if (c && makers.has(c)) {
      const cycle = c.dataset.cycle.split(" "), next = cycle[(cycle.indexOf(c.dataset.k) + 1) % cycle.length];
      state.chartPick[c.dataset.key] = next;
      const { lazy, caps } = makers.get(c);
      charts.set(c, { draw: lazy(next), kind: next, cap: caps[next] });
      c.dataset.k = next;
      drawPanes(!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches, c.closest(".pane"));
      return;
    }
    const strip = e.target.closest?.(".dstrip.can");
    if (strip) {
      const kinds = [...strip.children].map((x) => x.dataset.k);
      state.chartPick[strip.dataset.key] = strip.dataset.show = kinds[(kinds.indexOf(strip.dataset.show) + 1) % kinds.length];
      return;
    }
    const p = e.target.closest?.(".pane");
    if (p) { state.sel = p.dataset.key; onPick(); }
  });
  let size = "";
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(([e]) => {
    const k = `${Math.round(e.contentRect.width)}x${Math.round(e.contentRect.height)}`;
    if (k !== size) { const first = !size; size = k; if (!first) deskDraw(false); }
  }).observe($("ddetail"));
}
