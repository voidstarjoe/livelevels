// ivev GUI: connects to the backend and shows every Pokemon (cards from view.js).
// Three screens chosen with the nav bar: Box, Party (party + battle), Settings.
// Party at start; the screen never changes by itself.
import { createI18n, translatePage, LANGUAGES } from "./lib/i18n.js";
import { isCompatible, battleSummary, CONTRACT_VERSION } from "./lib/model.js";
import { el, monCard, boxTable } from "./view.js";
import { loadSettings, saveSettings, inNeutralino } from "./lib/settings.js";
import { connect } from "./lib/connection.js";
import { createIconStore } from "./lib/icons.js";

const $ = (id) => document.getElementById(id);
let i18n, settings, connection, lastSnap = null, connState = "connecting";
const SCREENS = ["box", "party", "settings"];
let screen = "party";
// Analysis sections, one open/closed state per group: "own" (your Pokemon,
// closed at start) and "wild" (the wild Pokemon you are fighting: open at the
// start of every battle). Opening/closing one card does it on every card of
// its group (also the ones swiped to later). Toggled in place so the CSS
// animation runs.
const analysisOpen = { own: false, wild: true };
function toggleAnalysis(group) {
  analysisOpen[group] = !analysisOpen[group];
  for (const a of document.querySelectorAll(`.analysis[data-group="${group}"]`)) {
    a.classList.toggle("open", analysisOpen[group]);
    a.querySelector(".an-header")?.setAttribute("aria-expanded", String(analysisOpen[group]));
  }
}
let wasInBattle = false;
const icons = createIconStore({ base: () => `http://127.0.0.1:${settings.port}`, onLoad: () => render() });

async function loadDicts() {
  const dicts = {};
  for (const lang of LANGUAGES) {
    const res = await fetch(`/i18n/${lang}.json`);
    dicts[lang] = await res.json();
  }
  return dicts;
}

function showConn() {
  const { t } = i18n;
  const pill = $("conn");
  if (lastSnap && !isCompatible(lastSnap)) {
    pill.textContent = t("conn.incompatible", { v: lastSnap.v, expected: CONTRACT_VERSION });
    pill.className = "pill bad";
    return;
  }
  const live = connState === "open" && lastSnap;
  pill.textContent = live ? t("conn.live") : t("conn." + connState);
  pill.className = "pill " + (live ? "live" : connState === "open" || connState === "connecting" ? "wait" : "bad");
}

function showScreen(name) {
  screen = name;
  for (const s of SCREENS) $("screen-" + s).hidden = s !== name;
  for (const b of $("nav").children) b.setAttribute?.("aria-current", b.dataset?.screen === name ? "page" : "false");
}

// A section of cards in a carousel (phones: one card per screen, swipe to the
// next). The scrolling element is created once and only its cards are
// replaced, so a new snapshot keeps the scroll position (and a swipe in progress).
const carousels = {};
function cardSection(id, title, cards) {
  const s = $(id);
  let c = carousels[id];
  if (!c) {
    c = carousels[id] = { track: el("div", { class: "carousel" }) };
    s.replaceChildren(c.track);
  }
  s.setAttribute?.("aria-label", title); // no visible title
  c.track.replaceChildren(...cards);
  s.hidden = false;
}

// In battle: two rows of slides (yours, the opponent's), each a carousel. The
// rows and their tracks are created once (scroll positions survive snapshots);
// a slide wraps a card, and the Pokemon on the field get a pulsing background.
const rowsView = {};
function battleRows(ownSlides, foeSlides) {
  if (!rowsView.own) {
    rowsView.own = el("div", { class: "carousel" });
    rowsView.foe = el("div", { class: "carousel" });
    $("rows").replaceChildren(el("div", { class: "row own" }, rowsView.own), el("div", { class: "row foe" }, rowsView.foe));
  }
  rowsView.own.replaceChildren(...ownSlides);
  rowsView.foe.replaceChildren(...foeSlides);
}
// Under every card of your row a discreet arrow bounces down (the opponent's
// row is below), above every card of the opponent's row one bounces up;
// tapping it goes to the other row's Pokemon on the field.
function slide(card, onField, arrow = null) {
  const s = el("div", { class: "slide" + (onField ? " active" : "") }, card);
  if (arrow) {
    const down = arrow === "down";
    const b = el("button", { type: "button", class: "row-hint " + arrow,
      "aria-label": i18n.t(down ? "nav.toOpponent" : "nav.toYours") }, el("span", { class: "chev-line" }));
    b.addEventListener("click", () => goToRow(down ? "foe" : "own"));
    s.append(b);
  }
  return s;
}

// Scrolls the rows to "own"/"foe" and that row's carousel to its Pokemon on the field.
function goToRow(which) {
  const rows = $("rows"), row = rowsView[which];
  if (!row) return;
  const target = which === "own" ? 0 : rows.scrollHeight;
  rows.scrollTo?.({ top: target, behavior: "smooth" });
  const on = [...row.children].findIndex((s) => s.className.split(" ").includes("active"));
  if (on >= 0) row.scrollTo?.({ left: on * row.clientWidth, behavior: "smooth" });
}

function section(id, title, ...content) {
  const s = $(id);
  s.replaceChildren(el("h2", {}, title), ...content);
  s.hidden = false;
}

function render() {
  const { t } = i18n;
  showConn();
  const snap = lastSnap;
  const ids = ["party", "rows", "box"];
  if (!snap || !isCompatible(snap)) {
    for (const id of ids) $(id).hidden = true;
    $("status").hidden = true;
    $("hint").hidden = false;
    $("game").textContent = "";
    return;
  }
  $("hint").hidden = true;
  $("game").textContent = snap.game?.name ?? snap.game?.code ?? "";
  $("info").textContent = t("info.backend", { name: snap.backend?.name ?? "?", version: snap.backend?.version ?? "",
    game: snap.game?.name ?? snap.game?.code ?? "?", profile: snap.game?.profile ?? "-" })
    + " · " + t("info.updated", { time: new Date(snap.time).toLocaleTimeString(), seq: snap.seq });

  const st = snap.status?.state;
  $("status").hidden = st === "ok";
  if (st !== "ok") {
    $("status").textContent = t("status." + st, { message: snap.status?.message ?? "" });
    for (const id of ["party", "rows", "box"]) $(id).hidden = true;
  } else {
    const party = snap.party ?? [], foes = snap.opponent?.party ?? [];
    const pokerusNote = party.some((m) => m.pokerus?.daysLeft > 0);
    const b = battleSummary(snap);
    const active = b && !b.pending ? snap.battle.active : [];
    const activeOf = (side, slot) => active.find((a) => a.side === side && a.slot === slot) ?? null;
    const game = `${snap.game?.code}/${snap.game?.profile}`;
    const iconFor = (id) => icons.get(game, id);
    const fold = (group) => ({ analysisGroup: group, analysisOpen: analysisOpen[group],
      onToggleAnalysis: () => toggleAnalysis(group) });
    const trainer = snap.battle?.kind === "trainer"; // a trainer's Pokemon: no IV radar, no analysis
    const inBattle = !!snap.battle; // also while the field isn't set yet (pending)
    if (inBattle && !wasInBattle) analysisOpen.wild = true; // a new battle: the wild one's analysis opens
    wasInBattle = inBattle;
    const ctxFor = (m, own) => {
      const a = activeOf(own ? "player" : "opponent", m.slot);
      const rival = a && !b.double ? active.find((x) => x.side !== a.side) ?? null : null;
      return { snap, t, own, battle: a, rival, trainer: !own && trainer, pokerusNote, icons: iconFor,
        ...fold(own ? "own" : "wild") };
    };

    // out of battle the party card fills the screen's height (styles.css: .fill);
    // in battle the screen shows the two rows
    $("screen-party").className = "screen " + (inBattle ? "battle" : "fill");
    $("rows").hidden = !inBattle;
    if (inBattle) {
      $("party").hidden = true;
      battleRows(party.map((m) => slide(monCard(m, "#" + m.slot, ctxFor(m, true)), !!activeOf("player", m.slot), "down")),
        foes.map((m) => slide(monCard(m, "#" + m.slot, ctxFor(m, false)), !!activeOf("opponent", m.slot), "up")));
    } else {
      cardSection("party", t("section.party"),
        party.length ? party.map((m) => monCard(m, "#" + m.slot, ctxFor(m, true))) : [el("p", { class: "muted" }, t("empty"))]);
    }

    if (snap.box) section("box", t("section.box", { n: snap.box.index + 1 }), boxTable(snap, snap.box.mons, t));
    else $("box").hidden = true;
  }
}

function start() {
  connection?.close();
  lastSnap = null;
  icons.clear();
  connection = connect(settings.port, {
    onState: (s) => { connState = s; render(); },
    onSnapshot: (snap) => { lastSnap = snap; render(); },
  });
}

async function main() {
  if (inNeutralino()) {
    Neutralino.init();
    Neutralino.events.on("windowClose", () => Neutralino.app.exit());
  }
  settings = await loadSettings();
  const dicts = await loadDicts();
  i18n = createI18n(dicts, settings.lang);
  document.documentElement.lang = i18n.lang;
  translatePage(document, i18n.t);

  $("port").value = settings.port;
  for (const lang of Object.keys(dicts)) $("lang").append(el("option", { value: lang }, lang));
  $("lang").value = i18n.lang;
  for (const b of $("nav").children) b.addEventListener?.("click", () => showScreen(b.dataset.screen));
  showScreen("party");
  $("settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    settings = { ...settings, port: Number($("port").value), lang: $("lang").value };
    await saveSettings(settings);
    i18n = createI18n(dicts, settings.lang);
    document.documentElement.lang = i18n.lang;
    translatePage(document, i18n.t);
    start();
  });
  start();
}

main();
