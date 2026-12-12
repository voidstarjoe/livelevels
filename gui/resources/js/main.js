// ivev GUI: connects to the backend and shows every Pokemon (cards from view.js).
// Four screens: Box, Party (every card; in battle your row and the opponent's),
// Battle (only in a battle: the Pokemon on the field), Settings. The nav bar
// has three buttons: the middle one is Party out of battle; in a battle it is
// lit and goes to the other of Party/Battle (Battle from Box/Settings), with
// that screen's icon. Party at start. Automatic changes: a battle
// starting while you are on Party opens Battle; a battle ending while you are
// on Battle goes back to Party. Anywhere else the screen stays.
import { createI18n, translatePage, LANGUAGES } from "./lib/i18n.js";
import { isCompatible, battleSummary, fieldOrder, CONTRACT_VERSION } from "./lib/model.js";
import { el, monCard, battleCard, battleTile, boxTable } from "./view.js";
import { loadSettings, saveSettings, inNeutralino } from "./lib/settings.js";
import { connect, backendBase } from "./lib/connection.js";
import { createIconStore } from "./lib/icons.js";
import { openStore } from "./lib/store.js";
import { createData } from "./lib/data.js";

const $ = (id) => document.getElementById(id);
let i18n, settings, connection, lastSnap = null, connState = "connecting";
const SCREENS = ["box", "party", "battle", "settings"];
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
const backend = () => backendBase(settings.port, globalThis.location, inNeutralino());
// caches (lib/data.js): the ROM's catalog, icons and PC boxes are fetched once
// and kept; the latest snapshot too, shown while the backend is not reachable
const store = openStore();
const fetchJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
const data = createData({ store, fetchJson, base: backend, onChange: () => render() });
const icons = createIconStore({ base: backend, onLoad: () => render(), store });
// raw: the latest snapshot as received (contract v2: no catalog); offlineAt:
// when it was saved, if it comes from the store (backend not reachable yet);
// catalogState: "loading" | "failed" | null. lastSnap = raw + its catalog.
let raw = null, offlineAt = null, catalogState = null;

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
  const live = connState === "open" && lastSnap && offlineAt == null;
  if (!live && lastSnap && offlineAt != null) {
    pill.textContent = t("conn.offline");
    pill.className = "pill wait";
    return;
  }
  pill.textContent = live ? t("conn.live") : t("conn." + connState);
  pill.className = "pill " + (live ? "live" : connState === "open" || connState === "connecting" ? "wait" : "bad");
}

const navButton = (name) => [...$("nav").children].find((b) => b.dataset?.screen === name);
// where the middle button goes now
const mainTarget = () => (!wasInBattle ? "party" : screen === "battle" ? "party" : "battle");
function updateMainButton() {
  const b = navButton("main");
  if (!b) return;
  const target = mainTarget();
  b.className = wasInBattle ? "lit" : "";
  for (const icon of b.children) { // SVGs: no .hidden property, use the attribute
    const hide = (icon.getAttribute?.("class") ?? icon.className) !== "ico-" + target;
    if (hide) icon.setAttribute("hidden", ""); else icon.removeAttribute("hidden");
  }
  if (i18n) b.setAttribute("aria-label", i18n.t("nav." + target));
}
function showScreen(name) {
  screen = name;
  for (const s of SCREENS) $("screen-" + s).hidden = s !== name;
  const navOf = (n) => (n === "party" || n === "battle" ? "main" : n);
  for (const b of $("nav").children) b.setAttribute?.("aria-current", b.dataset?.screen === navOf(name) ? "page" : "false");
  updateMainButton();
}
function onNav(name) {
  showScreen(name === "main" ? mainTarget() : name);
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
function battleRows(ownSlides, foeSlides, ownSlots, foeSlots) {
  if (!rowsView.own) {
    rowsView.own = el("div", { class: "carousel" });
    rowsView.foe = el("div", { class: "carousel" });
    $("rows").replaceChildren(el("div", { class: "row own" }, rowsView.own), el("div", { class: "row foe" }, rowsView.foe));
  }
  rowsView.own.replaceChildren(...ownSlides);
  rowsView.slots = { own: ownSlots, foe: foeSlots };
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

// --- radar room ---------------------------------------------------------------
// In the fitted carousels (out of battle, battle rows) the charts row shrinks
// with the room; below RADAR_MIN_PX the radar is hidden and the IV row shows
// the tiers. One decision per track (the cards in it share the row heights),
// kept across re-renders so new cards don't flash the radar.
const RADAR_MIN_PX = 170;
const radarHidden = { party: false, own: false, foe: false, battle: false };
const trackKey = (track) => (track === carousels.party?.track ? "party" : track === rowsView.own ? "own"
  : track === rowsView.foe ? "foe" : track?.id === "battle" ? "battle" : null);
const vizObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
  for (const e of entries) {
    if (!e.target.querySelector(".radar-wrap") || !e.contentRect.width) continue; // (hidden screens: 0)
    // the Battle screen's cards (singles) share one decision too
    const track = e.target.closest(".carousel") ?? e.target.closest("#battle"), key = trackKey(track);
    if (!key) continue;
    const hide = e.contentRect.height < RADAR_MIN_PX;
    if (hide === radarHidden[key]) continue;
    radarHidden[key] = hide;
    for (const card of track.querySelectorAll(".card")) {
      if (card.querySelector(".radar-wrap")) card.classList.toggle("no-radar", hide);
    }
  }
});
function watchRadarRoom() {
  if (!vizObserver) return;
  vizObserver.disconnect();
  for (const v of document.querySelectorAll("#screen-party .carousel .card > .viz, #battle .card > .viz")) vizObserver.observe(v);
}

// --- battle navigation ----------------------------------------------------
// Rows: "own" (top) and "foe" (below); in each, slide i is at i * width.
const slideIndex = (track) => (track?.clientWidth ? Math.round(track.scrollLeft / track.clientWidth) : 0);
const onFieldIndexes = (track) => [...(track?.children ?? [])]
  .flatMap((s, i) => (s.className.split(" ").includes("active") ? [i] : []));
function nearestOf(list, i) {
  return list.length ? list.reduce((best, x) => (Math.abs(x - i) < Math.abs(best - i) ? x : best)) : -1;
}
function showSlide(track, i, smooth) {
  if (track && i >= 0) track.scrollTo?.({ left: i * track.clientWidth, behavior: smooth ? "smooth" : "auto" });
}
function currentRow() {
  const r = $("rows");
  return r.clientHeight && r.scrollTop > r.clientHeight / 2 ? "foe" : "own";
}
// Goes to a row, landing on its Pokemon on the field (nearest one in doubles).
// The target row is positioned first, instantly: it is off screen.
function goToRow(which, smooth = true) {
  const rows = $("rows"), track = rowsView[which];
  if (!track) return;
  showSlide(track, nearestOf(onFieldIndexes(track), slideIndex(track)), false);
  rows.scrollTo?.({ top: which === "own" ? 0 : rows.scrollHeight, behavior: smooth ? "smooth" : "auto" });
}
// A vertical swipe lands on the other row's Pokemon on the field too: when the
// rows start scrolling, the row being revealed is positioned (off screen).
let rowsIdle = true, rowsIdleTimer = null;
function onRowsScroll() {
  if (rowsIdle) {
    const other = currentRow() === "own" ? "foe" : "own";
    const track = rowsView[other];
    showSlide(track, nearestOf(onFieldIndexes(track), slideIndex(track)), false);
  }
  rowsIdle = false;
  clearTimeout(rowsIdleTimer);
  rowsIdleTimer = setTimeout(() => { rowsIdle = true; }, 150);
}
// A tile of the Battle screen opens its full card: the Party screen, on that
// row, on that Pokemon's slide (rowsView.slots: the slot of each slide).
function openCard(which, slot) {
  showScreen("party");
  const rows = $("rows"), track = rowsView[which];
  if (!track) return;
  rows.scrollTo?.({ top: which === "own" ? 0 : rows.scrollHeight, behavior: "auto" });
  showSlide(track, rowsView.slots[which].indexOf(slot), false);
}
// At the end of a battle the party carousel shows the card you were on in
// your row, or your Pokemon that was on the field (opponent's row, Battle screen).
const battleNav = { ownOnField: [] };

function section(id, title, ...content) {
  const s = $(id);
  s.replaceChildren(el("h2", {}, title), ...content);
  s.hidden = false;
}

function render() {
  const { t } = i18n;
  showConn();
  const snap = lastSnap;
  const ids = ["party", "rows", "battle", "box"];
  if (!snap || !isCompatible(snap)) {
    for (const id of ids) $(id).hidden = true;
    $("status").hidden = !catalogState;
    if (catalogState) $("status").textContent = t(catalogState === "loading" ? "status.loading" : "status.noCatalog");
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
    for (const id of ids) $(id).hidden = true;
  } else {
    const party = snap.party ?? [], foes = snap.opponent?.party ?? [];
    const pokerusNote = party.some((m) => m.pokerus?.daysLeft > 0);
    const b = battleSummary(snap);
    const active = b && !b.pending ? snap.battle.active : [];
    const activeOf = (side, slot) => active.find((a) => a.side === side && a.slot === slot) ?? null;
    const game = snap.game.romId; // icons come from the ROM
    const iconFor = (id) => icons.get(game, id);
    const fold = (group) => ({ analysisGroup: group, analysisOpen: analysisOpen[group],
      onToggleAnalysis: () => toggleAnalysis(group) });
    const trainer = snap.battle?.kind === "trainer"; // a trainer's Pokemon: no IV radar, no analysis
    const inBattle = !!snap.battle; // also while the field isn't set yet (pending)
    const started = inBattle && !wasInBattle, ended = !inBattle && wasInBattle;
    wasInBattle = inBattle;
    if (started) analysisOpen.wild = true; // a new battle: the wild one's analysis opens
    // where you were when the battle ended (read before the rows get hidden)
    const endIndex = !ended ? null : screen === "party" && currentRow() === "own" ? slideIndex(rowsView.own)
      : battleNav.ownOnField[0] ?? 0;
    const startIndex = started ? slideIndex(carousels.party?.track) : null; // read before the carousel gets hidden
    if (ended && screen === "battle") showScreen("party");
    updateMainButton(); // lit during a battle
    const ctxFor = (m, own) => {
      const a = activeOf(own ? "player" : "opponent", m.slot);
      const rival = a && !b.double ? active.find((x) => x.side !== a.side) ?? null : null;
      return { snap, t, own, battle: a, rival, trainer: !own && trainer, pokerusNote, icons: iconFor,
        foeOf: snap.battle ? { kind: snap.battle.kind, trainer: snap.battle.trainer ?? null } : null,
        radarHidden: radarHidden[inBattle ? (own ? "own" : "foe") : "party"],
        ...fold(own ? "own" : "wild") };
    };

    // out of battle the party card fills the screen's height (styles.css: .fill);
    // in battle the screen shows the two rows
    $("screen-party").className = "screen " + (inBattle ? "battle" : "fill");
    $("rows").hidden = !inBattle;
    if (inBattle) {
      $("party").hidden = true;
      battleRows(party.map((m) => slide(monCard(m, "#" + m.slot, ctxFor(m, true)), !!activeOf("player", m.slot), "down")),
        foes.map((m) => slide(monCard(m, "#" + m.slot, ctxFor(m, false)), !!activeOf("opponent", m.slot), "up")),
        party.map((m) => m.slot), foes.map((m) => m.slot));
      if (started) {
        // your row starts on the card the party carousel was showing
        $("rows").scrollTo?.({ top: 0, behavior: "auto" });
        showSlide(rowsView.own, startIndex, false);
        battleNav.ownOnField = [];
        if (screen === "party") showScreen("battle");
      }
      const ownNow = onFieldIndexes(rowsView.own);
      if (ownNow.length) battleNav.ownOnField = ownNow;
      // the Battle screen: yours on top, the opponent's below; singles: a
      // stripped-down card each, doubles: compact tiles side by side
      const tiles = (side) => fieldOrder(active, side).map((a) => {
        const own = side === "player";
        const m = (own ? party : foes).find((x) => x.slot === a.slot);
        const make = snap.battle.double ? battleTile : battleCard;
        return m ? make(m, { ...ctxFor(m, own), battle: a, radarHidden: radarHidden.battle },
          () => openCard(own ? "own" : "foe", a.slot)) : null;
      }).filter(Boolean);
      const half = (cls, list) => el("div", { class: "bhalf " + cls },
        list.length ? list : el("p", { class: "muted" }, t("battle.waiting")));
      // between the halves a discreet divider: yours above, the opponent's below
      const divider = el("div", { class: "bdivider", "aria-hidden": "true" },
        el("span", {}, "▲ " + t("battle.yours") + " · " + t("battle.opponent") + " ▼"));
      $("battle").replaceChildren(half("own", tiles("player")), divider, half("foe", tiles("opponent")));
      $("battle").hidden = false;
    } else {
      cardSection("party", t("section.party"),
        party.length ? party.map((m) => monCard(m, "#" + m.slot, ctxFor(m, true))) : [el("p", { class: "muted" }, t("empty"))]);
      $("battle").replaceChildren();
      if (ended) showSlide(carousels.party?.track, endIndex, false);
    }

    watchRadarRoom();

    // the box last opened in the PC, from the cached boxes
    const box = snap.save && snap.boxes ? data.boxesNow(snap.save.id, snap.boxes.hashes.length)[snap.boxes.current] : null;
    if (box) section("box", box.name || t("section.box", { n: box.index + 1 }), boxTable(snap, box.mons, t));
    else $("box").hidden = true;
  }
}

// A snapshot from the backend, or (savedAt set) the one kept in the store.
// The ROM's catalog is merged in (fetched first if needed); offline there is
// no battle (it was going on when the data was saved).
function onSnapshot(snap, savedAt = null) {
  raw = snap;
  offlineAt = savedAt;
  if (savedAt == null && isCompatible(snap) && snap.status?.state === "ok") data.saveLast(snap);
  updateView();
}
function updateView() {
  const s = raw;
  if (!s || !isCompatible(s) || s.status?.state !== "ok" || !s.game?.romId) {
    lastSnap = s;
    render();
    return;
  }
  const catalog = data.catalogNow(s.game.romId);
  if (!catalog) {
    catalogState = "loading";
    lastSnap = null;
    render();
    data.catalog(s.game.romId).then(() => { catalogState = null; updateView(); })
      .catch((e) => { console.warn("catalog", e); catalogState = "failed"; render(); });
    return;
  }
  catalogState = null;
  lastSnap = offlineAt == null ? { ...s, catalog }
    : { ...s, catalog, battle: null, opponent: { lastBattle: true, party: [] } };
  if (offlineAt == null) data.syncBoxes(s);
  else if (s.save && s.boxes) data.loadBoxes(s.save.id, s.boxes.hashes.length).then(() => render());
  render();
}

function start() {
  connection?.close();
  raw = lastSnap = null;
  icons.clear();
  connection = connect(settings.port, {
    base: backend(),
    onState: (s) => { connState = s; render(); },
    onSnapshot: (snap) => onSnapshot(snap),
  });
  // until the backend answers: the data kept from the last session
  data.loadLast().then((last) => { if (last && !raw) onSnapshot(last.snap, last.savedAt); });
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
  for (const b of $("nav").children) b.addEventListener?.("click", () => onNav(b.dataset.screen));
  $("rows").addEventListener?.("scroll", onRowsScroll, { passive: true });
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
