// livelevels GUI: connects to the backend and shows every Pokemon (cards from view.js).
// The screens: Box (and Day Care), Party (every card; in battle your row and the opponent's),
// Battle (only in a battle: the Pokemon on the field), Atlas (every species, atlas.js), and in the
// menu under the top bar's three dots Games and Settings. The nav bar
// has three buttons: the middle one is Party out of battle; in a battle it is
// lit and goes to the other of Party/Battle (Battle from Box/Settings), with
// that screen's icon. Party at start. Automatic changes: a battle
// starting while you are on Party opens Battle; a battle ending while you are
// on Battle goes back to Party. Anywhere else the screen stays.
import { createI18n, translatePage, LANGUAGES } from "./lib/i18n.js";
import { isCompatible, battleSummary, fieldOrder, activeOnField, monOf, opponentNames, opponentTeams, trainerName, speciesName, iconName, hasHiddenAbilities, CONTRACT_VERSION } from "./lib/model.js";
import { el, monCard, battleCard, battleTile, boxRow, typeBadge, spinner, tierClass, monIcon, chartClasses, share, trainText, nobody, dividerText } from "./view.js";
import { judge, setForms, formKey } from "./lib/judge.js";
import { boxEntries, filterEntries, sortEntries, SORTS, GRADES, GRADE_OPS, NATURE_FITS, HP_TYPES, STAT_KEYS } from "./lib/boxlist.js";
import { STAT_LABELS } from "./lib/mechanics.js";
import { createBridge, isLocalHost } from "./lib/bridge.js";
import { loadSettings, saveSettings, showCategory, inNeutralino, inApp } from "./lib/settings.js";
import { sizeFirstWindow } from "./lib/window.js";
import { connect, backendBase } from "./lib/connection.js";
import { parsePairLink, parseAddress } from "./lib/pairing.js";
import { canScan, startScan } from "./scanner.js";
import { createIconStore } from "./lib/icons.js";
import { openStore } from "./lib/store.js";
import { createData, gameKey } from "./lib/data.js";
import { barAnimation } from "./lib/bars.js";
import { waitingEgg } from "./lib/eggs.js";
import { deskParty, deskEntry, deskStep, deskSetup } from "./desk.js";
import { atlasSetup, renderAtlas, atlasEnter, atlasLeave, atlasOpen, atlasBack, atlasPopState, atlasStep, atlasMove, openSpecies, closeSpecies, popup } from "./atlas.js";

const $ = (id) => document.getElementById(id);
let i18n, settings, connection, lastSnap = null, connState = "connecting";
const SCREENS = ["box", "daycare", "party", "battle", "settings", "games", "atlas"];
// the screens showing the game's data (the messages for "nothing to show" take their place)
const isDataScreen = (s) => s === "party" || s === "battle" || s === "box" || s === "daycare" || s === "atlas";
// PC and Day Care: two pages of one section (the nav's PC button), side by side
const PAGES = ["box", "daycare"];
let lastPage = "box"; // the PC section's page shown last: the PC button goes back there
let screen = "party";
// Analysis sections, one open/closed state per group: "own" (your Pokemon)
// and "wild" (the wild Pokemon you are fighting). Opening/closing one card does it on every card of
// its group (also the ones swiped to later). Toggled in place so the CSS
// animation runs.
const analysisOpen = { own: true, wild: true, pc: true }; // open by default; pc: PC and Day Care cards
function toggleAnalysis(group) {
  analysisOpen[group] = !analysisOpen[group];
  for (const a of document.querySelectorAll(`.analysis[data-group="${group}"]`)) {
    a.classList.toggle("open", analysisOpen[group]);
    a.querySelector(".an-header")?.setAttribute("aria-expanded", String(analysisOpen[group]));
  }
}
// the cards' back (moves, origin): one state per view, shared by its cards like the
// Analysis (party: the Party screen, in battle too; pc: the PC and Day Care cards).
// The Battle screen's halves: one state each (battleFlipped: the sides turned).
// Turned in place so the turn animates. A redraw during the turn (a snapshot, an
// icon) draws the new cards on the side they are turning from (flipShown), then
// resumeTurns() starts their turn at the point the old ones had reached.
const flipped = { party: false, pc: false };
const battleFlipped = new Set(); // the sides ("player", "opponent") whose Battle screen cards show their back
const turns = new Map(); // data-flip value -> { at: performance.now() of the last turn, on }
const TURN_MS = 500; // (the turn: 0.45 s "best", 0.28 s "normal")
const turning = (sel) => { const t = turns.get(sel); return t && performance.now() - t.at < TURN_MS ? t : null; };
// the side to draw a card on: during its turn, the side it turns from
const flipShown = (sel, on) => (turning(sel) ? !on : on);
function turn(sel, on) {
  turns.set(sel, { at: performance.now(), on });
  for (const c of document.querySelectorAll(`[data-flip="${sel}"]`)) {
    c.classList.toggle("flipped", on);
    c.querySelector(".flip-btn")?.setAttribute("aria-pressed", String(on));
  }
}
function toggleBattleFlip(key) {
  const on = !battleFlipped.delete(key);
  if (on) battleFlipped.add(key);
  turn(`b-${key}`, on);
}
// The chart a tap cycles through (view.js chartWrap: 0 IV radar, 1 EV histogram, 2 damage radar,
// 3 damage radar + the IVs in the strip): one state per view, like the cards' back. Your Pokemon:
// party (the Party screen), pc (the PC and Day Care cards), battle (the Battle screen, singles);
// the wild ones: wild (Party screen), bwild (Battle screen, singles). Swapped in place so it
// animates. Every view starts on the IV radar, the Battle screen's (at every battle's start) on the
// ones chosen in Settings ("Default battle chart (you)", "(wild)").
const CHART_STATES = { party: [0, 1, 2], pc: [0, 1, 2], battle: [0, 1, 2, 3], wild: [0, 2], bwild: [0, 2] };
// (doubles' tiles: the small table a tap picked, by whose Pokemon + PID; before any tap, the Settings' choice)
const stripPick = new Map();
const chartState = { party: 0, pc: 0, battle: 0, wild: 0, bwild: 0 };
// Settings → its options: on the phone's Battle screen the damage taken comes with a strip of the
// EVs or the IVs under the stage chart; the desktop has no strip, so one option (the setting kept
// from the phone's layout, 3, reads as it too)
function fillBattleChart() {
  const keys = isDesk() ? ["chartIvs", "chartEvs", "chartMu"] : ["chartIvs", "chartEvs", "chartMuEvs", "chartMuIvs"];
  $("battle-chart").replaceChildren(...keys.map((k, i) =>
    el("option", { value: String(i), "data-i18n": "settings." + k }, i18n.t("settings." + k))));
  $("battle-chart").value = String(Math.min(settings.battleChart, keys.length - 1));
}
function showBattleChartFirst() {
  chartState.battle = CHART_STATES.battle.includes(settings.battleChart) ? settings.battleChart : 0;
  chartState.bwild = CHART_STATES.bwild.includes(settings.wildChart) ? settings.wildChart : 0;
}
const chartCtx = (group) => ({ group, state: chartState[group], states: CHART_STATES[group], onNext: () => nextChart(group) });
function nextChart(group) {
  const states = CHART_STATES[group];
  chartState[group] = states[(states.indexOf(chartState[group]) + 1) % states.length];
  const on = chartClasses(chartState[group]).split(" ").filter(Boolean);
  for (const c of document.querySelectorAll(`[data-chart="${group}"]`)) {
    c.classList.remove("evs-shown", "mu-shown", "strip-ivs");
    if (on.length) c.classList.add(...on);
  }
}
function toggleFlip(group) {
  flipped[group] = !flipped[group];
  turn(group, flipped[group]);
}
function resumeTurns() {
  for (const c of document.querySelectorAll("[data-flip]")) {
    const t = turning(c.dataset.flip);
    if (!t || c.classList.contains("flipped") === t.on) continue;
    void c.offsetWidth; // (its side before the turn applied)
    c.classList.toggle("flipped", t.on);
    c.querySelector(".flip-btn")?.setAttribute("aria-pressed", String(t.on));
    const elapsed = performance.now() - t.at;
    for (const a of c.getAnimations?.({ subtree: true }) ?? []) if (a.transitionProperty) a.currentTime = elapsed;
  }
}
let wasInBattle = false;
// the Android app (Capacitor): the PC's address comes from the settings
// (typed, or the pairing QR code), see the connect panel below
const appMode = inApp();
// Desktop layout (desk.js, desk.css): a window at least 900 px wide, never the phone app. Below that
// the phone's layout, unchanged. html.desk switches the CSS; the mobile screens still render (hidden).
const deskMQ = appMode ? null : globalThis.matchMedia?.("(min-width: 900px)") ?? null;
const isDesk = () => !!deskMQ?.matches;
const applyDesk = () => document.documentElement.classList?.toggle("desk", isDesk());
// A computer (whatever the window's size): the desktop app, or a browser whose main pointer isn't
// a finger. No choice of lighter animations there (html.pc hides .phone-only): always "best".
const onPC = !appMode && (inNeutralino() || !globalThis.matchMedia?.("(pointer: coarse)")?.matches);
let deskEnvNow = null, deskTitle = null;
// the PC's and the Day Care's pick on the desktop: its Pokemon (pid; "w" = the egg waiting)
const deskSel = { box: null, daycare: null };
const entryKey = (e) => `${e.mon.pid}${e.mon.waiting ? "w" : ""}`;
// after every render: the desktop's list and detail for the screen shown (nothing to show: hidden)
function updateDesk() {
  if (!isDesk()) return;
  const env = deskEnvNow, ok = !!env && $("status").hidden;
  const partyView = ok && (screen === "party" || screen === "battle");
  $("dlist").hidden = !partyView;
  if (partyView) { deskParty(env); return; }
  if (!ok || (screen !== "box" && screen !== "daycare")) { $("ddetail").hidden = true; return; }
  const kind = screen;
  const list = kind === "box" ? boxView.list : daycareView.list;
  const i = Math.max(0, list.findIndex((e) => entryKey(e) === deskSel[kind]));
  const e = list[i] ?? null;
  deskSel[kind] = e ? entryKey(e) : null;
  [...$(kind === "box" ? "box" : "daycare").querySelectorAll(".box-row")].forEach((r, k) => r.classList.toggle("on", !!e && k === i));
  const snap = kind === "box" ? boxView.snap : env.snap;
  if (!e || !snap) { deskEntry(null, null, kind); return; }
  const game = snap.game?.romId;
  const dc = kind !== "daycare" ? null : { steps: e.mon.steps ?? 0,
    cost: e.mon.levelLeft != null && e.mon.level != null ? 100 * (1 + e.mon.level - e.mon.levelLeft) : null };
  deskEntry({ ctx: { onAbout: popup, onForm: openForms, snap, t: i18n.t, own: true, box: true, icons: (id, c) => (game ? icons.get(game, id, c) : null),
    mark: (m) => heldMark(game, m), daycare: dc, baseStats: settings.baseStats, category: showCategory(settings, snap.game?.generation), barKey: kind === "daycare" && e.mon.pid != null ? `d${e.mon.pid}` : null } }, e, kind);
}
// the PC / Day Care pick moved by ↑ ↓ (the row brought into view)
function deskMoveEntry(d) {
  const kind = screen, list = kind === "box" ? boxView.list : daycareView.list;
  if (!list.length) return;
  const i = Math.max(0, list.findIndex((e) => entryKey(e) === deskSel[kind]));
  deskSel[kind] = entryKey(list[Math.max(0, Math.min(list.length - 1, i + d))]);
  updateDesk();
  $(kind === "box" ? "box" : "daycare").querySelector?.(".box-row.on")?.scrollIntoView?.({ block: "nearest" });
}
// the sidebar: collapsed (icons), expanded (icons + names), hidden (☰ brings it back); remembered
async function setRail(v) {
  settings = { ...settings, rail: v };
  document.documentElement?.setAttribute?.("data-rail", v);
  await saveSettings(settings);
}
function setupRail() {
  document.documentElement?.setAttribute?.("data-rail", settings.rail ?? "collapsed");
  $("rail-menu").addEventListener("click", () => setRail((settings.rail ?? "collapsed") === "collapsed" ? "expanded" : "collapsed"));
  for (const b of $("rail").querySelectorAll?.("button") ?? []) b.addEventListener("click", () => {
    const r = b.dataset.rail;
    if (r === "hide") { setRail("hidden"); return; }
    if (r === "games") gameToDelete = null;
    // (in a battle the party view is the list with VS: the same for Party and Battle)
    showScreen(r === "party" && wasInBattle && screen === "battle" ? "battle" : r);
    render();
    if (globalThis.innerWidth <= 1100 && settings.rail === "expanded") setRail("collapsed"); // (it was over the page)
  });
  // a narrow window: the expanded sidebar lies over the page; a click elsewhere folds it
  document.addEventListener?.("pointerdown", (e) => {
    if (isDesk() && globalThis.innerWidth <= 1100 && settings.rail === "expanded" && !e.target?.closest?.("#rail, #rail-menu")) setRail("collapsed");
  });
}
const plugin = (name) => globalThis.Capacitor?.Plugins?.[name];
// the backend: the PC set in Settings, else (browser / desktop) the page's own host
const defaultHost = () => (appMode ? "" : new URL(backendBase(settings.port, globalThis.location, inNeutralino(), "")).hostname);
// The host + port typed in Settings or the connect panel → { host, port }, or
// null if invalid. Outside the app, empty or the default host means the page's
// own host (kept as ""); the app needs an address.
function readAddress(typed, port) {
  typed = String(typed ?? "").trim();
  if (typed && typed !== defaultHost()) return parseAddress(typed, port);
  if (appMode && !typed) return null;
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? { host: "", port } : null;
}
// (on a computer an empty field is "This computer")
const hostShown = () => (onPC ? settings.host : settings.host || defaultHost());
// On a computer: the backend chosen in Settings. RetroArch's runs with the app when the host is this one
const bridge = createBridge();
const bridgePort = () => (onPC && settings.backend === "retroarch" && isLocalHost(settings.host) ? settings.port : null);
// whose steps to show while there is nothing to show (null: none, the connect panel or the backend's message)
const noEmulator = () => connState === "open" && live?.status?.reason === "no-emulator";
function guideFor() {
  if (!onPC || !isLocalHost(settings.host)) return null;
  if (noEmulator()) return "retroarch";
  return connState !== "open" && settings.backend !== "other" ? settings.backend : null;
}
// connected, but another backend than the one chosen holds the port: its name (null: all as chosen)
const intruder = () => (onPC && connState === "open" && isLocalHost(settings.host) && settings.backend !== "other"
  && live?.backend && live.backend.name !== `livelevels-${settings.backend}` ? live.backend.emulator ?? live.backend.name ?? "?" : null);
const backendName = (b) => (b === "mgba" ? "mGBA" : "RetroArch");
const REPO = "https://github.com/voidstarjoe/livelevels";
const guideUrl = (b) => `${REPO}/blob/master/docs/${b === "other" ? "app/README.md#connect" : `backends/${b}/README.md`}`;
const backend = () => backendBase(settings.port, globalThis.location, inNeutralino(), settings.host);
// caches (lib/data.js): the ROM's catalog, icons and PC boxes are fetched once
// and kept; the latest snapshot too, shown while the backend is not reachable
const store = openStore();
const fetchJson = async (url) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};
const data = createData({ store, fetchJson, base: backend, onChange: () => render() });
const icons = createIconStore({ base: backend, onLoad: () => { iconLoads++; render(); }, store });
// raw: the snapshot shown (contract v2: no catalog), live or kept; offlineAt:
// when it was saved, if it is the kept one (its game isn't live);
// catalogState: "loading" | "failed" | null. lastSnap = raw + its catalog.
let raw = null, offlineAt = null, catalogState = null;
// Games (lib/data.js gameKey): live = the latest snapshot from the backend
// (any state); viewKey = the game viewed (null: none chosen); stored = the
// viewed game's kept snapshot { key, snap, savedAt }. A game going live while
// you view another one doesn't move you. At startup the backend gets
// STARTUP_WAIT_MS to answer with a game (decided: the first view is chosen).
let live = null, viewKey = null, stored = null, decided = false, gameToDelete = null;
const STARTUP_WAIT_MS = globalThis.livelevelsStartupWaitMs ?? 2000; // (tests: shorter)
// Connection lost for LIVE_LOSS_MS (e.g. mGBA closed during a battle): the
// viewed game stops counting as live and shows as kept (offline, no battle);
// shorter drops (a reconnect) leave the view as it is.
const LIVE_LOSS_MS = globalThis.livelevelsLiveLossMs ?? 5000;
let liveGone = false, liveLossTimer = null;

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
  // the backend speaks another contract version: said even while a kept game is viewed
  const odd = [live, lastSnap].find((s) => s && !isCompatible(s));
  if (odd) {
    pill.textContent = t("conn.incompatible");
    pill.title = t("conn.incompatibleInfo", { v: odd.v, expected: CONTRACT_VERSION }); // the details
    pill.className = "pill bad";
    return;
  }
  pill.title = "";
  // the game is replaying its recap (fake party/PC): the kept data shows meanwhile, the pill says live
  if (connState === "open" && live?.status?.state === "replay") {
    pill.textContent = t("conn.live");
    pill.className = "pill live";
    return;
  }
  // (connected with the game's data missing is live too: the backend answers)
  const isLive = connState === "open" && !noEmulator() && (lastSnap ? offlineAt == null : catalogState === "failed");
  if (!isLive && lastSnap && offlineAt != null) {
    pill.textContent = t("conn.offline");
    pill.className = "pill wait";
    return;
  }
  const waiting = !lastSnap && connState !== "connecting" && !!guideFor(); // (the steps on the screen: not an error)
  pill.textContent = isLive ? t("conn.live") : t(waiting ? "conn.open" : "conn." + connState);
  pill.className = "pill " + (isLive ? "live" : waiting || connState === "open" || connState === "connecting" ? "wait" : "bad");
}

const navButton = (name) => [...$("nav").children].find((b) => b.dataset?.screen === name);
// where the middle button goes now
const mainTarget = () => (!wasInBattle ? "party" : screen === "battle" ? "party" : "battle");
function updateMainButton() {
  const b = navButton("main");
  if (!b) return;
  const target = mainTarget();
  b.className = wasInBattle ? "lit" : "";
  // (the desktop: the sidebar's ball)
  for (const r of $("rail")?.querySelectorAll?.("[data-rail]") ?? []) if (r.dataset.rail === "party") r.classList.toggle("lit", wasInBattle);
  for (const icon of b.children) { // SVGs: no .hidden property, use the attribute
    const hide = (icon.getAttribute?.("class") ?? icon.className) !== "ico-" + target;
    if (hide) icon.setAttribute("hidden", ""); else icon.removeAttribute("hidden");
  }
  if (i18n) b.setAttribute("aria-label", i18n.t("nav." + target));
}
function showScreen(name) {
  const moved = name !== screen;
  if (moved && screen === "atlas") atlasLeave();
  if (moved) { closeSpecies(false); closeBoxCard(false); } // a card belongs to its screen
  closeMore();
  screen = name;
  if (PAGES.includes(name)) lastPage = name;
  showTitle();
  for (const s of SCREENS) {
    $("screen-" + s).hidden = s !== name;
    // (the PC section's slide-in is for a swipe only: an element shown again would replay it)
    $("screen-" + s).classList?.remove("page-from-right", "page-from-left");
  }
  if (name === "battle" && battleView.halves) {
    for (const h of [battleView.halves.foe, battleView.halves.own]) if (h.toLand && h.children[0].clientWidth) { toField(h.children[0]); h.toLand = false; }
  }
  // the PC section's dots: on its pages only, the page shown lit
  $("page-dots").hidden = !PAGES.includes(name);
  for (const b of $("page-dots").children) b.setAttribute?.("aria-current", String(b.dataset?.page === name));
  const navOf = (n) => (n === "party" || n === "battle" ? "main" : n === "daycare" ? "box" : n);
  for (const b of $("nav").children) b.setAttribute?.("aria-current", b.dataset?.screen === navOf(name) ? "page" : "false");
  const railOf = (n) => (n === "battle" ? "party" : n);
  for (const b of $("rail")?.querySelectorAll?.("[data-rail]") ?? []) b.setAttribute("aria-current", b.dataset.rail === railOf(name) ? "page" : "false");
  $("more-btn").classList.toggle("on", name === "games" || name === "settings");
  if (name === "atlas" && moved) {
    placeOverlay();
    if (lastSnap?.catalog && isCompatible(lastSnap)) renderAtlas(lastSnap);
    atlasEnter();
  }
  updateMainButton();
  updateEggDot();
  // a message in place of the screen (nothing to show, an empty party…): it depends on the screen
  if (i18n && (!lastSnap || !isCompatible(lastSnap) || lastSnap.status?.state !== "ok" || !lastSnap.party?.length)) {
    if (viewKey || !decided) { render(); return; }
    // no game viewed (e.g. the Games page left without choosing one): the live one, or what the backend says
    const key = name === "games" ? null : liveKey();
    if (key) { viewKey = key; stored = { key, snap: live, savedAt: Date.now() }; }
    pickView();
  }
}
// An egg waiting at the Day Care that hasn't been looked at yet: a dot on the nav's PC button,
// until the Day Care page shows (remembered per game: the dot comes back only for a new egg)
function updateEggDot() {
  const key = lastSnap ? gameKey(lastSnap) : null;
  const pid = lastSnap?.daycare?.find?.((p) => p.eggPid != null)?.eggPid ?? null;
  let show = false;
  if (key && pid != null) {
    const seen = data.eggSeenNow(key);
    if (seen === undefined) data.loadEggSeen(key).then(updateEggDot, () => {});
    else if (screen === "daycare") { if (seen !== pid) data.markEggSeen(key, pid).catch(() => {}); }
    else show = seen !== pid;
  }
  // (the desktop: on the sidebar's Day Care button)
  const r = [...($("rail")?.querySelectorAll?.("[data-rail]") ?? [])].find((x) => x.dataset?.rail === "daycare");
  if (r) {
    r.classList.toggle("notify", show);
    if (i18n) r.title = i18n.t("view.daycare") + (show ? ` (${i18n.t("nav.eggReady")})` : "");
  }
  const b = [...$("nav").children].find((x) => x.dataset?.screen === "box");
  if (!b) return;
  b.classList.toggle("notify", show);
  if (i18n) b.setAttribute("aria-label", i18n.t("nav.box") + (show ? ` (${i18n.t("nav.eggReady")})` : ""));
}
// the top bar's title: the screen shown; on the Party screen in battle, whose
// row you look at (the opponent's: a trainer's or a wild Pokemon)
function titleKey() {
  if (isDesk() && (screen === "party" || screen === "battle")) return deskTitle ?? "view.party";
  if (screen !== "party" || !lastSnap?.battle || currentRow() !== "foe") return "view." + screen;
  return lastSnap.battle.kind === "trainer" ? "view.opponent" : "view.wild";
}
function showTitle() {
  if (!i18n) return;
  // (Party screen in battle, a side with two teams: whose card you look at)
  const row = !isDesk() && screen === "party" && lastSnap?.battle ? currentRow() : null, teams = row ? rowsView.teams?.[row] : null;
  const i = teams?.length > 1 ? slideIndex(rowsView[row]) : 0;
  const text = (teams?.length > 1 ? teams[i < teams[0].mons.length ? 0 : 1].title : null) ?? i18n.t(titleKey());
  if ($("view-title").textContent !== text) $("view-title").textContent = text;
}
function onNav(name) {
  showScreen(name === "main" ? mainTarget() : name === "box" ? lastPage : name);
}
// the top bar's three dots: a menu under them with the two pages out of the nav bar
function openMore() {
  const bar = $("topbar")?.getBoundingClientRect?.();
  $("more-menu").style.top = `${(bar?.bottom ?? 0) + 4}px`;
  $("more-menu").hidden = $("more-back").hidden = false;
  $("more-btn").setAttribute("aria-expanded", "true");
}
function closeMore() {
  $("more-menu").hidden = $("more-back").hidden = true;
  $("more-btn").setAttribute("aria-expanded", "false");
}
function onMore(name) {
  if (name === "games") gameToDelete = null;
  showScreen(name);
  render();
}
// the PC section: to the other page, sliding in from the side it lies on
function showPage(name) {
  if (name === screen || !PAGES.includes(name)) return;
  const from = PAGES.indexOf(name) > PAGES.indexOf(screen) ? "page-from-right" : "page-from-left";
  showScreen(name);
  render();
  const el = $("screen-" + name);
  el.classList?.remove("page-from-right", "page-from-left");
  void el.offsetWidth; // (restarts the animation)
  el.classList?.add(from);
}
// a sideways swipe on the PC section's pages: left → the next page (Day Care), right → back to the PC.
// Not while the PC card or a sheet is open (the card has its own swipes); not from a text field.
function setupPageSwipe() {
  let start = null;
  const down = (e) => {
    if (!PAGES.includes(screen) || !$("overlay").hidden || !$("sheet").hidden) return;
    if (e.target?.closest?.("input, select, textarea")) return;
    start = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  };
  const up = (e) => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y, dt = Math.max(1, e.timeStamp - start.t);
    start = null;
    if (Math.abs(dx) < 1.5 * Math.abs(dy)) return; // mostly vertical: the list scrolled
    if (Math.abs(dx) < 70 && !(Math.abs(dx) > 35 && Math.abs(dx) / dt > 0.5)) return; // too short and slow
    const k = PAGES.indexOf(screen) + (dx < 0 ? 1 : -1);
    if (k >= 0 && k < PAGES.length) showPage(PAGES[k]);
  };
  // Our sideways drag must not start the browser's fling: the tap stopping it is no click (the
  // first tap on a row after a swipe was lost on the phone, as with the card and the sheets).
  // Once a touch goes sideways, its moves are ours; a vertical one is left to the list's scroll.
  let axis = null, t0 = null;
  const tstart = (e) => { axis = null; t0 = e.touches?.[0] ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; };
  const tmove = (e) => {
    if (!t0 || !PAGES.includes(screen) || !$("overlay").hidden || !$("sheet").hidden) return;
    const p = e.touches?.[0];
    if (!p) return;
    if (!axis) {
      const dx = Math.abs(p.clientX - t0.x), dy = Math.abs(p.clientY - t0.y);
      if (dx < 8 && dy < 8) return;
      axis = dx > dy ? "x" : "y";
    }
    if (axis === "x" && e.cancelable) e.preventDefault();
  };
  for (const id of ["screen-box", "screen-daycare"]) {
    $(id).addEventListener("touchstart", tstart, { passive: true });
    $(id).addEventListener("touchmove", tmove, { passive: false });
    $(id).addEventListener("pointerdown", down);
    $(id).addEventListener("pointerup", up);
    $(id).addEventListener("pointercancel", () => { start = null; });
  }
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
    // as in the game: the opponent above, you below
    rowsView.foeRow = el("div", { class: "row foe" }, rowsView.foe);
    rowsView.ownRow = el("div", { class: "row own" }, rowsView.own);
    $("rows").replaceChildren(rowsView.foeRow, rowsView.ownRow);
    for (const track of [rowsView.own, rowsView.foe]) track.addEventListener("scroll", showTitle, { passive: true });
  }
  rowsView.own.replaceChildren(...ownSlides);
  rowsView.slots = { own: ownSlots, foe: foeSlots };
  rowsView.foe.replaceChildren(...foeSlides);
}
// The opponent's row is above yours (as in the game): under every card of the
// opponent's row a small triangle points down (your row is below), above
// every card of your row one points up; tapping it goes to the other row's
// Pokemon on the field. row: the row the card is in ("own" | "foe").
function slide(card, onField, row) {
  const s = el("div", { class: "slide" + (onField ? " active" : "") }, card);
  const own = row === "own";
  const b = el("button", { type: "button", class: "row-hint " + (own ? "up" : "down"),
    "aria-label": i18n.t(own ? "nav.toOpponent" : "nav.toYours") }, el("span", { class: "tri" }));
  b.addEventListener("click", () => goToRow(own ? "foe" : "own"));
  s.append(b);
  return s;
}
// the scroll position of a row: the opponent's on top, yours at the bottom
const rowTop = (which, rows) => (which === "foe" ? 0 : rows.scrollHeight);

// --- party drawer -------------------------------------------------------------
// Phones: on the screen's edge a small tab for every list of Pokemon (the Party
// screen: the party out of battle, your row and the opponent's in battle; the
// Battle screen: one per half). Tapping it slides out of it a bar over the cards,
// up to the other edge (the tab and the bar are one piece; the tab's arrow turns
// once the bar is out): a title (your name / the opposing trainer's / "Wild
// Pokemon"), then the Pokemon on one row, the level under each icon (the
// opponent's: its EV yield too). The one shown has a border, fainted ones are
// grey, the ones on the field have a red dot. On the Party screen a tap on an
// icon scrolls the cards to it (the border moves there at once); on the Battle
// screen it swipes that half to its card; either way the bar closes. It closes with the
// tab, a pick, a tap anywhere else or the app's back button. The side (left/right) is a
// setting. A side of a double battle with two teams (an ally, two trainers) has a bar for each,
// one from each edge: yours from the setting's, an opponent's from its Pokemon's; the open one
// covers the other's tab. Drawers are kept by key across re-renders (the
// Battle screen's halves are drawn anew: the drawer moves into the new one).
const drawers = new Map(); // key -> drawer
function setDrawer(d, open) {
  d.root.classList.toggle("open", open);
  for (const tab of d.tabs) tab.setAttribute("aria-expanded", String(open));
}
// the border: on the card shown (the nearest one while swiping, so it moves
// as soon as the next card is past the middle), or on the icon just tapped
// while the cards scroll there (d.target); the Battle screen's bars: markHalves
function markCurrent(d, i = d.track ? slideIndex(d.track) : -1) {
  [...d.list.children].forEach((b, k) => b.classList?.toggle("current", k === i - d.offset));
}
function drawerFor(key, host, track) {
  let d = drawers.get(key);
  if (!d) {
    const title = el("div", { class: "drawer-title" });
    const list = el("div", { class: "drawer-list" });
    const panel = el("div", { class: "drawer-panel" }, title, list);
    // a tab at each end of the bar, moving with it: the outer one (closed: on the
    // screen's edge, its arrow inward) opens it, the inner one (open: on the edge,
    // its arrow outward) closes it
    const tab = (cls) => el("button", { type: "button", class: "drawer-tab " + cls, "aria-expanded": "false",
      "aria-label": i18n.t("drawer.toggle") }, el("span", { class: "drawer-chev", "aria-hidden": "true" }));
    const tabs = [tab("tab-close"), tab("tab-open")];
    const root = el("div", { class: "drawer" }, el("div", { class: "drawer-slide" }, tabs[0], panel, tabs[1]));
    d = { key, root, title, list, tabs, track: null, target: null, offset: 0 };
    for (const b of tabs) b.addEventListener("click", () => setDrawer(d, !root.classList.contains("open")));
    drawers.set(key, d);
  }
  if (d.root.parentNode !== host) host.append(d.root); // hosts: position: relative in styles.css
  if (track && d.track !== track) {
    d.track = track;
    track.addEventListener("scroll", () => {
      if (d.track !== track) return;
      const i = slideIndex(track);
      if (d.target != null) { if (i === d.target) d.target = null; return; } // on its way to the tapped one
      markCurrent(d, i);
    }, { passive: true });
    // a finger on the cards (or a scroll that never got there) cancels the target
    track.addEventListener("pointerdown", () => { d.target = null; });
  }
  if (!track) d.track = null;
  return d;
}
// title: the bar's title (nodes); items: one per Pokemon, in the list's order:
// { url, mark (the held-item mark's URL or null), label, level, yields (lines, or
// null), invalid, fainted, onField }; onPick(i): the Battle screen's tap (no cards to scroll);
// offset: the track's cards before the list's first; side: the edge it comes from
function fillDrawer(key, host, track, { title, items, onPick = null, offset = 0, side = settings.drawerSide }) {
  const d = drawerFor(key, host, track);
  d.offset = offset;
  d.root.classList.toggle("right", side === "right");
  d.title.replaceChildren(...[title].flat());
  d.list.replaceChildren(...items.map((it, i) => {
    const b = el("button", { type: "button", "aria-label": it.label, "data-pid": it.pid == null ? null : String(it.pid),
      class: "drawer-mon" + (it.invalid ? " invalid" : "") + (it.fainted ? " fainted" : "") + (it.onField ? " on-field" : "") },
    el("span", { class: "drawer-icon" }, monIcon(it.url, it.mark)),
    el("span", { class: "drawer-lvl" }, it.level != null ? `Lv.${it.level}` : ""),
    it.yields ? el("span", { class: "drawer-yield muted" }, it.yields.map((y) => el("span", {}, y))) : null);
    b.addEventListener("click", () => {
      setDrawer(d, false); // a pick closes the bar
      if (onPick) { onPick(i); return; }
      const to = i + d.offset;
      d.target = to === slideIndex(d.track) ? null : to;
      clearTimeout(d.targetTimer);
      d.targetTimer = setTimeout(() => { d.target = null; markCurrent(d); }, 1000);
      markCurrent(d, to); // the border moves at once
      showSlide(d.track, to, true);
    });
    return b;
  }));
  markCurrent(d, d.track ? d.target ?? slideIndex(d.track) : -1);
}
// a bar that is not there any more (a side with one team only)
function dropDrawer(key) {
  drawers.get(key)?.root.remove?.();
  drawers.delete(key);
}
// the bar's title: "Trainer: <your name>" (in the game's blue/red), the opposing
// trainer's class and name, or "Wild Pokemon"
function drawerTitle(snap, side) {
  const t = i18n.t;
  if (side === "player") {
    const name = snap.save?.playerName;
    return name ? [el("span", { class: "muted" }, t("drawer.trainer") + " "), el("span", { class: snap.save.playerFemale ? "ot-f" : "ot-m" }, name)] : [];
  }
  if (!snap.battle) return [];
  if (snap.battle.kind !== "trainer") return [el("span", {}, t("view.wild"))];
  const names = opponentNames(snap.battle);
  if (!names) return [el("span", {}, t("view.opponent"))]; // (the trainer not read)
  return [el("span", { class: "muted" }, t("drawer.trainer") + " "), el("span", {}, names)];
}
// a tap outside every drawer closes the open ones; a tap on a drawer (its tabs,
// its bar) is that drawer's business: the Battle screen's two bars can stay open together
// That tap only closes them: the click it makes is swallowed (e.g. a Battle screen card
// under it doesn't open).
let swallowClick = false, swallowTimer = null;
function closeDrawersOutside(e) {
  swallowClick = false;
  const all = [...drawers.values()];
  if (all.some((d) => d.root.contains?.(e.target))) return;
  const open = all.filter((d) => d.root.classList.contains("open"));
  for (const d of open) setDrawer(d, false);
  if (open.length) {
    swallowClick = true; // (a drag makes no click: forgotten at the next tap or soon)
    clearTimeout(swallowTimer);
    swallowTimer = setTimeout(() => { swallowClick = false; }, 1000);
  }
}
function swallowClosingClick(e) {
  if (!swallowClick) return;
  swallowClick = false;
  e.stopPropagation();
  e.preventDefault();
}
// the app's back button: closes the open drawers (true if there was one)
function closeOpenDrawers() {
  let any = false;
  for (const d of drawers.values()) if (d.root.classList.contains("open")) { setDrawer(d, false); any = true; }
  return any;
}

// --- radar room ---------------------------------------------------------------
// In the fitted carousels (out of battle, battle rows, the PC/Day Care card) the
// charts row shrinks with the room; below RADAR_MIN_PX the radar is hidden and
// the IV row shows the tiers. The track then gets .radar-off: the charts row
// closes up and the sections under it move up (no empty hole). The room is then
// that row plus what is left free at the bottom, so the radar comes back when the
// space does (e.g. the Analysis closed). One decision per track (the cards in it
// share the row heights), kept across re-renders so new cards don't flash the radar.
const RADAR_MIN_PX = 170;
const radarHidden = { party: false, own: false, foe: false, battle: false, overlay: false };
const trackKey = (track) => (track === carousels.party?.track ? "party" : track === rowsView.own ? "own"
  : track === rowsView.foe ? "foe" : track?.id === "battle" ? "battle" : track?.id === "overlay-track" ? "overlay" : null);
const px = (v) => parseFloat(v) || 0;
// the room the radar would have in a fitted carousel (null: not shown now): the
// charts row plus the room the Analysis row has beyond its text (radar off: that
// row takes what is left, so the card still fills the screen)
const vertical = (e) => { const s = getComputedStyle(e); return px(s.marginTop) + px(s.marginBottom) + px(s.paddingTop) + px(s.paddingBottom); };
function analysisNeeds(a) {
  const dl = a.querySelector(".an-inner > dl");
  return vertical(a) + (a.querySelector(".an-header")?.offsetHeight ?? 0)
    + (a.classList.contains("open") && dl ? dl.offsetHeight + vertical(dl) : 0);
}
function radarRoom(track) {
  const viz = track.querySelector(".card > .viz");
  if (!viz?.querySelector(".radar-wrap") || !track.clientWidth) return null; // (hidden screens: 0)
  const cs = getComputedStyle(track), rows = cs.gridTemplateRows.split(" ").map(px);
  if (rows.length < 5) return null;
  const used = rows.reduce((a, b) => a + b, 0) + px(cs.rowGap) * (rows.length - 1);
  const free = track.clientHeight - px(cs.paddingTop) - px(cs.paddingBottom) - used;
  const needs = Math.max(0, ...[...track.querySelectorAll(".card > .analysis")].map(analysisNeeds));
  return rows[1] - vertical(viz) + Math.max(0, free) + (rows[4] - needs);
}
function setRadarHidden(key, track, hide) {
  if (hide === radarHidden[key]) return;
  radarHidden[key] = hide;
  if (key !== "battle") track.classList.toggle("radar-off", hide);
  for (const card of track.querySelectorAll(".card")) {
    if (card.querySelector(".radar-wrap")) card.classList.toggle("no-radar", hide);
  }
}
const vizObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
  const tracks = new Set();
  for (const e of entries) {
    // the Battle screen's cards (singles): the viz's own height, one decision for them all
    const battle = e.target.closest("#battle");
    if (battle) {
      if (!e.target.querySelector(".radar-wrap") || !e.contentRect.width) continue;
      setRadarHidden("battle", battle, e.contentRect.height < RADAR_MIN_PX);
    } else tracks.add(e.target.closest(".carousel"));
  }
  for (const track of tracks) {
    const key = trackKey(track), room = key ? radarRoom(track) : null;
    if (room != null) setRadarHidden(key, track, room < RADAR_MIN_PX);
  }
});
// the charts rows, and the Analysis whose opening/closing changes the free room
function watchRadarRoom() {
  if (!vizObserver) return;
  vizObserver.disconnect();
  for (const v of document.querySelectorAll("#screen-party .carousel .card > .viz, #screen-party .carousel .card > .analysis, "
    + "#battle .card .bc-body > .viz, #overlay .card > .viz, #overlay .card > .analysis")) {
    vizObserver.observe(v);
  }
}

// --- battle navigation ----------------------------------------------------
// Rows: "own" (top) and "foe" (below); in each, slide i is at i * (width + gap)
// (the gap counts: the PC card's track has a slot per Pokemon of the list).
const slideStride = (track) => track.clientWidth + (parseFloat(globalThis.getComputedStyle?.(track)?.columnGap) || 0);
const slideIndex = (track) => (track?.clientWidth ? Math.round(track.scrollLeft / slideStride(track)) : 0);
const onFieldIndexes = (track) => [...(track?.children ?? [])]
  .flatMap((s, i) => (s.className.split(" ").includes("active") ? [i] : []));
function nearestOf(list, i) {
  return list.length ? list.reduce((best, x) => (Math.abs(x - i) < Math.abs(best - i) ? x : best)) : -1;
}
function showSlide(track, i, smooth) {
  if (track && i >= 0) track.scrollTo?.({ left: i * (track.clientWidth ? slideStride(track) : 0), behavior: smooth ? "smooth" : "auto" });
}
function currentRow() {
  const r = $("rows");
  return r.clientHeight && r.scrollTop > r.clientHeight / 2 ? "own" : "foe";
}
// Goes to a row, landing on its Pokemon on the field (nearest one in doubles).
// The target row is positioned first, instantly: it is off screen.
function goToRow(which, smooth = true) {
  const rows = $("rows"), track = rowsView[which];
  if (!track) return;
  showSlide(track, nearestOf(onFieldIndexes(track), slideIndex(track)), false);
  rows.scrollTo?.({ top: rowTop(which, rows), behavior: smooth ? "smooth" : "auto" });
}
// A vertical swipe lands on the other row's Pokemon on the field too: when the
// rows start scrolling, the row being revealed is positioned (off screen).
let rowsIdle = true, rowsIdleTimer = null;
function onRowsScroll() {
  showTitle(); // (the row you look at)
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
  rows.scrollTo?.({ top: rowTop(which, rows), behavior: "auto" });
  showSlide(track, rowsView.slots[which].indexOf(String(slot)), false);
}
// The Battle screen's halves (opponent's above, yours below), made once per battle: each
// holds a track that swipes through its side's party (kept, so its scroll survives
// the snapshots) and its side's bar.
const battleView = { halves: null };
function battleHalves() {
  if (battleView.halves && battleView.halves.foe.parentNode === $("battle")) return battleView.halves;
  const half = (side) => {
    return el("div", { class: "bhalf " + side }, el("div", { class: "btrack" }));
  };
  const foe = half("foe"), own = half("own");
  // between the halves a discreet divider: "VS"; red when a half has moved off its
  // Pokemon on the field, then a tap brings both halves back to them
  const vs = el("button", { type: "button", class: "bdivider", tabindex: -1 }, el("span", {}, "VS"));
  vs.addEventListener("click", () => { for (const h of [foe, own]) toField(h.children[0], true); });
  for (const h of [foe, own]) h.children[0].addEventListener("scroll", () => { updateVs(); markHalves(); }, { passive: true });
  $("battle").replaceChildren(foe, vs, own);
  battleView.halves = { foe, own, vs };
  return battleView.halves;
}
// A half's cards on the field (their indexes in its track) and the first one shown
const fieldCards = (track) => [...track.children].flatMap((c, i) => (c.getAttribute?.("data-field") != null ? [i] : []));
function toField(track, smooth = false) {
  const f = fieldCards(track);
  if (f.length) track.scrollTo?.({ left: f[0] * cardStride(track), behavior: smooth ? "smooth" : "auto" });
}
// A pick in a half's bar: the half swipes to that Pokemon's card (none for an egg: nothing happens)
function toCard(track, pid) {
  const i = [...track.children].findIndex((c) => c.getAttribute?.("data-pid") === String(pid));
  if (i >= 0) track.scrollTo?.({ left: i * cardStride(track), behavior: "smooth" });
}
// The bars' mark on what each half shows: a Pokemon, in doubles the two of the page
function markHalves() {
  const h = battleView.halves;
  for (const [key, half] of h ? [["bfoe", h.foe], ["bown", h.own]] : []) {
    const track = half.children[0], i = trackIndex(track), seen = track.className.includes("double") ? 2 : 1;
    const shown = [...track.children].slice(i, i + seen).map((c) => c.getAttribute?.("data-pid"));
    for (const k of [key, key + "2"]) for (const b of drawers.get(k)?.list.children ?? []) b.classList.toggle("current", shown.includes(b.getAttribute("data-pid")));
  }
}
// Does every half show all its Pokemon on the field? If not, the VS turns red (a reset button).
function updateVs() {
  const h = battleView.halves;
  if (!h) return;
  const off = [h.foe, h.own].some(({ children: [track] }) => {
    const f = fieldCards(track), i = trackIndex(track), seen = track.className.includes("double") ? 2 : 1;
    return f.some((k) => k < i || k >= i + seen);
  });
  h.vs.classList.toggle("off", off);
  h.vs.setAttribute("aria-hidden", String(!off));
  if (off) h.vs.setAttribute("aria-label", i18n.t("battle.reset")); else h.vs.removeAttribute("aria-label");
}
// A card's distance from the next one in a half's track (doubles: two per page)
const cardStride = (track) => {
  const [a, b] = track.children;
  const d = b && a ? b.offsetLeft - a.offsetLeft : 0;
  return d > 0 ? d : track.clientWidth;
};
const trackIndex = (track) => (track.clientWidth ? Math.round(track.scrollLeft / cardStride(track)) : 0);
// Puts a half's cards in its track. Where it lands: at the start of a battle (or
// when it had nothing) on the field; else on the Pokemon you were looking at,
// unless that one just left the field (then on the field again).
function fillHalf(half, cards, double, started) {
  const track = half.children[0];
  if (!cards.length) { // the field isn't known yet
    if (!track.querySelector?.(".loading-area")) track.replaceChildren(spinner(i18n.t("loading")));
    track.className = "btrack";
    return;
  }
  const before = [...track.children].filter((c) => c.getAttribute?.("data-pid") != null);
  const shown = before[trackIndex(track)] ?? null;
  const pidOf = (c) => c.getAttribute("data-pid");
  const fieldNow = (pid) => cards.some((c) => pidOf(c) === pid && c.getAttribute("data-field") != null);
  const firstField = Math.max(0, cards.findIndex((c) => c.getAttribute("data-field") != null));
  let to;
  // (toLand: until the half has been on the screen, it can't scroll: showScreen lands it)
  if (started || !shown) half.toLand = true;
  if (half.toLand) to = firstField; // (doubles: the left one of the two)
  else if (shown.getAttribute("data-field") != null && !fieldNow(pidOf(shown))) to = firstField;
  else to = Math.max(0, cards.findIndex((c) => pidOf(c) === pidOf(shown)));
  const from = shown ? before.indexOf(shown) : -1;
  track.className = "btrack" + (double ? " double" : "");
  track.replaceChildren(...cards);
  if (to !== from || started || half.toLand) track.scrollTo?.({ left: to * cardStride(track), behavior: "auto" });
  if (track.clientWidth) half.toLand = false;
  updateVs();
}

// At the end of a battle the party carousel shows the card you were on in
// your row, or your Pokemon that was on the field (opponent's row, Battle screen).
// None of yours was (the Safari Zone): the card shown before the battle.
const battleNav = { ownOnField: [], before: null };

// --- Box screen -----------------------------------------------------------
// Every PC Pokemon in one list (lib/boxlist.js) with filters and sorting; a
// row opens the Pokemon's card in an overlay (the list stays as it was under
// it). The list is rebuilt only when its inputs change.
// The Day Care page: its rows in order (the card overlay swipes through them), redrawn when they change
const daycareView = { list: [], key: null };
// whose rows the card overlay shows: the PC's or the Day Care's
let cardKind = "box";
const cardList = () => (cardKind === "daycare" ? daycareView.list : boxView.list);
const boxView = { filters: { text: "", types: [], grade: null, natures: [], stats: {}, hpTypes: [], boxes: [], holds: false, hidden: false },
  sort: "position", reverse: false,
  list: [], index: -1, snap: null, key: null, held: false };
let iconLoads = 0; // bumps when an icon arrives: the rows show icons too

function renderBox(snap) {
  const { t } = i18n;
  const hashes = snap.boxes?.hashes ?? [];
  const key = JSON.stringify([snap.save?.id, hashes, boxView.filters, boxView.sort, boxView.reverse, i18n.lang, iconLoads,
    data.boxesNow(gameKey(snap), hashes.length).map((b) => b?.hash ?? null),
    offlineAt != null, !raw?.boxes, data.boxesLoaded(gameKey(snap), hashes.length)]);
  boxView.snap = snap;
  $("box").hidden = false; // (hidden while a message took its place: back, even with nothing new)
  if (key === boxView.key || boxView.held) return;
  boxView.key = key;
  const boxes = gameKey(snap) && snap.boxes ? data.boxesNow(gameKey(snap), hashes.length) : [];
  const all = boxEntries(boxes, snap);
  const shown = sortEntries(filterEntries(all, boxView.filters), boxView.sort, boxView.reverse);
  boxView.list = shown;
  renderActiveFilters();
  const iconOf = (id) => (snap.game?.romId ? icons.get(snap.game.romId, id) : null);
  const rowIcon = (id) => (snap.game?.romId ? icons.get(snap.game.romId, id, true) : null); // drawn part centered
  // no box yet: being fetched, or none kept on this device while the backend sends none
  // (offline, or live but the PC not readable yet: the title screen, a reset)
  const none = !boxes.some(Boolean);
  const noneComing = offlineAt != null || !raw?.boxes;
  const missing = none && noneComing && (!snap.boxes || data.boxesLoaded(gameKey(snap), hashes.length));
  const loading = none && !missing;
  // nothing to list: a message in the middle of the list's room (like the other empty states);
  // no PC data or an empty PC: no toolbar either (nothing to search)
  const message = (title, text, button) => el("div", { class: "connect box-msg" },
    el("p", { class: "hint-title" }, title), text ? el("p", { class: "muted" }, text) : null, button ?? null);
  const anyFilter = $("box-active-line").hidden === false;
  const clear = () => {
    const b = el("button", { type: "button" }, t("box.clearFilters"));
    b.addEventListener("click", clearFilters);
    return b;
  };
  const empty = !loading && !missing && !all.length;
  $("screen-box").classList.toggle("bare", missing || empty);
  $("box").className = "box-list" + (loading ? " loading" : !shown.length ? " message" : "");
  $("box").replaceChildren(...(loading ? [spinner(t("loading"))]
    : missing ? [message(t("box.offlineTitle"), t("box.offlineNone"))]
    : shown.length ? shown.map((e, i) => boxRow(e, { snap, icons: rowIcon }, () => openBoxCard(i)))
      : empty ? [message(t("box.emptyTitle"), t("box.empty"))]
      : [message(t("box.noMatch"), null, anyFilter ? clear() : null)]));
  if (!$("overlay").hidden) renderOverlay();
}
// --- the final form a Pokemon is judged as (more than one: Eevee) ---
// The forms chosen in the game viewed, read once and given to the judge
let formsOf = null;
function syncForms(snap) {
  const key = snap ? gameKey(snap) : null, all = key ? data.formsNow(key) : {};
  if (all === undefined) { data.loadForms(key).then(() => render(), () => {}); return; }
  if (all === formsOf) return;
  formsOf = all;
  setForms(all);
  boxView.key = daycareView.key = null;
}
function openForms(mon, anchor = null) {
  const snap = lastSnap, key = gameKey(snap), S = snap.catalog.species, game = snap.game?.romId, j = judge(mon, snap.catalog, snap.game);
  const row = (x) => {
    const img = el("img", { class: "icon", alt: "" });
    icons.load(game, x.final).then((e) => img.setAttribute("src", e.centered), () => {});
    const b = el("button", { type: "button", class: "evo-row" + (x.final === j.final ? " here" : "") }, img,
      el("span", {}, S[x.final].name, el("small", {}, trainText(x))),
      x.grade ? el("span", { class: "form-grade" }, share(x.grade.beats), el("span", { class: tierClass(x.grade.letter) }, x.grade.letter)) : null);
    b.addEventListener("click", () => {
      closeSheet();
      data.saveForms(key, { ...data.formsNow(key), [formKey(mon)]: x.final }).catch(() => {});
      // (the PC's list stays as it is under an open card, which could move or be filtered out: closeBoxCard draws it again)
      if (!$("overlay").hidden && cardKind === "box") boxView.held = true;
      syncForms(snap);
      render();
      if (!$("overlay").hidden) fillOverlay(true);
    });
    return b;
  };
  $("sheet-body").replaceChildren(el("div", { class: "sheet-section" }, el("div", { class: "sheet-label" }, i18n.t("atlas.judgedAs")),
    el("div", { class: "evo" }, [j, ...j.others].sort((a, b) => (b.grade?.beats ?? 0) - (a.grade?.beats ?? 0)).map(row))));
  sheetAnchor = anchor; // (the desktop: a popover under the name)
  openSheet();
}
function refreshBox() { boxView.key = null; if (boxView.snap) renderBox(boxView.snap); }

// The Day Care page: a list per Day Care holding Pokemon (under its place's name), rows as in the
// PC with the steps walked instead of the box; nobody anywhere: the message. The Pokemon are as
// they will be when taken back (the backend adds the steps); a tap opens the card.
function renderDaycare(snap) {
  const { t } = i18n;
  const places = snap.daycare ?? [];
  const key = JSON.stringify([places, i18n.lang, iconLoads]);
  if (key !== daycareView.key) {
    daycareView.key = key;
    const rowIcon = (id) => (snap.game?.romId ? icons.get(snap.game.romId, id, true) : null);
    const list = [];
    const sections = places.map((pl) => {
      const entries = boxEntries([{ index: 0, mons: pl.mons }], snap).map((e) => ({ ...e, steps: e.mon.steps ?? 0 }));
      // the egg waiting to be collected (Four Island): what is known of it already, after the parents
      const egg = waitingEgg(pl, snap);
      if (egg) entries.push(...boxEntries([{ index: 0, mons: [egg] }], snap));
      const rows = entries.map((e) => {
        const i = list.push(e) - 1;
        return boxRow(e, { snap, icons: rowIcon }, () => openBoxCard(i, "daycare"));
      });
      const head = el("div", { class: "box-head", "aria-hidden": "true" }, el("span"), el("span", {}, t("box.colPokemon")),
        el("span", {}, t("box.colLv")), el("span", {}, t("box.colIv")), el("span", {}, t("box.colSteps")));
      return el("div", { class: "dc-place" }, el("h2", { class: "dc-title" }, t("daycare.place." + pl.place)), head, ...rows);
    });
    daycareView.list = list;
    $("daycare").replaceChildren(...sections);
    $("daycare").hidden = !list.length;
    $("daycare-empty").hidden = !!list.length;
  }
  if (!$("overlay").hidden && cardKind === "daycare") renderOverlay(); // (the steps, live)
}

// active filters as chips, each with a × that removes it
function renderActiveFilters() {
  const { t } = i18n, f = boxView.filters, types = boxView.snap?.catalog?.types ?? [];
  const chip = (content, remove) => {
    const b = el("button", { type: "button", class: "filter-chip", "aria-label": t("box.removeFilter") }, content, " ×");
    b.addEventListener("click", () => { remove(); refreshBox(); });
    return b;
  };
  const chips = [
    ...f.types.map((id) => chip(typeBadge(types[id]), () => { f.types = f.types.filter((x) => x !== id); })),
    ...(f.grade ? [chip(gradeLabel(f.grade), () => { f.grade = null; })] : []),
    ...f.natures.map((v) => chip(`${t("box.sectionNature")}: ${t("fit." + v)}`, () => { f.natures = f.natures.filter((x) => x !== v); })),
    ...STAT_KEYS.filter((k) => f.stats[k] > 0).map((k) => chip(`${STAT_LABELS[k]} ≥ ${f.stats[k]}`, () => { delete f.stats[k]; })),
    ...f.hpTypes.map((id) => chip(["HP ", typeBadge(types[id])], () => { f.hpTypes = f.hpTypes.filter((x) => x !== id); })),
    ...f.boxes.map((i) => chip(`${t("box.colBox")} ${i + 1}`, () => { f.boxes = f.boxes.filter((x) => x !== i); })),
    ...(f.holds ? [chip(t("box.holds"), () => { f.holds = false; })] : []),
    ...(f.hidden ? [chip(t("box.hidden"), () => { f.hidden = false; })] : [])];
  $("box-active").replaceChildren(...chips);
  $("box-active-line").hidden = !chips.length;
  $("box-filter-count").hidden = !chips.length;
  $("box-filter-count").textContent = String(chips.length);
  $("box-sort").textContent = `${boxView.reverse ? "↑" : "↓"} ${t("box.sort." + boxView.sort)}`;
}

// "≥ B", "≤ C", "= A, A+"
const OP_SIGN = { gte: "≥", lte: "≤", eq: "=" };
function gradeLabel(g) {
  return `${OP_SIGN[g.op]} ${g.op === "eq" ? (g.values.length ? g.values.join(", ") : "–") : g.value}`;
}

// --- the Box screen's sheets: Sort and Filter -------------------------------
const sheetLabel = (key) => el("div", { class: "sheet-label" }, i18n.t(key));

// Sort: the orders as a one-choice list, then the reverse switch. Applied at once.
function openSortSheet() {
  const { t } = i18n;
  const body = el("div", { class: "sheet-section" });
  const draw = () => {
    const opts = el("div", { class: "opt-list" }, SORTS.map((k) => {
      const b = el("button", { type: "button", class: "opt" + (boxView.sort === k ? " on" : ""), "aria-pressed": String(boxView.sort === k) },
        el("span", { class: "opt-dot", "aria-hidden": "true" }), t("box.sort." + k));
      b.addEventListener("click", () => { boxView.sort = k; refreshBox(); draw(); });
      return b;
    }));
    const rev = el("button", { type: "button", class: "opt switch" + (boxView.reverse ? " on" : ""), "aria-pressed": String(boxView.reverse) },
      el("span", { class: "switch-track", "aria-hidden": "true" }, el("span", { class: "switch-knob" })), t("box.reverse"));
    rev.addEventListener("click", () => { boxView.reverse = !boxView.reverse; refreshBox(); draw(); });
    body.replaceChildren(sheetLabel("box.orderBy"), opts, rev);
  };
  draw();
  $("sheet-body").replaceChildren(body);
  openSheet();
}

// Filter: collapsible sections (a section with active filters starts open,
// then each keeps the state you leave it in), redrawn after every choice:
// - Type: the 17 type badges (any of them, in either slot);
// - Grade: the operator (at least / exactly / at most) and a 4x4 grid of the
//   grades: at least / at most pick one (a tap on the picked one unpicks
//   it), exactly toggles any number;
// - Nature: its fit to the role (ideal … harmful), any of them;
// - Minimum IVs: a threshold per stat (0 = no filter on it; all the set ones
//   must hold): pick a stat, set "at least N" on the slider; each stat's box
//   shows its threshold, the picked one is highlighted;
// - Hidden Power: its type (16), any of them;
// - Box: the boxes by name, any of them.
// Applied as you choose; nothing picked = no filter. A choice updates the
// sheet in place (buttons' state, the sections' counts): rebuilding all of it
// (about 80 buttons) after every tap cost 40-80 ms on a mid-range phone, one
// visibly dropped frame. Only the grade operator and the picked stat, which
// change what the controls mean, rebuild it.
const sectionOpen = {};
const filterUi = { gradeOp: "gte", statKey: "hp" };
const toggleIn = (list, x) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
// what syncFilterSheet() refreshes in place (filled by renderFilterSheet)
let sheetUpdaters = [];
function syncFilterSheet() { for (const u of sheetUpdaters) u(); }
// isOn: a function (re-read by syncFilterSheet) or a fixed value
function pickButton(cls, isOn, content, onClick) {
  const on = typeof isOn === "function" ? isOn() : isOn;
  const b = el("button", { type: "button", class: cls + (on ? " on" : ""), "aria-pressed": String(on) }, content);
  b.addEventListener("click", onClick);
  if (typeof isOn === "function") sheetUpdaters.push(() => {
    const now = !!isOn();
    b.classList.toggle("on", now);
    b.setAttribute("aria-pressed", String(now));
  });
  return b;
}
// count: the number of active filters in the section (a function, re-read by syncFilterSheet)
function sheetSection(key, labelKey, count, content) {
  const active = count();
  const open = sectionOpen[key] ?? active > 0;
  const chev = el("span", { class: "chev", "aria-hidden": "true" }, "▸");
  let badge = active ? el("span", { class: "count-badge" }, String(active)) : null;
  const head = el("button", { type: "button", class: "sec-head", "aria-expanded": String(open) },
    el("span", { class: "sheet-label" }, i18n.t(labelKey)), badge, chev);
  sheetUpdaters.push(() => {
    const n = count();
    if (n && !badge) { badge = el("span", { class: "count-badge" }, String(n)); head.insertBefore(badge, chev); }
    else if (!n && badge) { badge.remove(); badge = null; }
    else if (badge) badge.textContent = String(n);
  });
  const sec = el("div", { class: "sheet-section collapsible" + (open ? " open" : "") }, head,
    el("div", { class: "sec-body" }, el("div", { class: "sec-inner" }, content)));
  head.addEventListener("click", () => {
    sectionOpen[key] = !sec.classList.contains("open");
    sec.classList.toggle("open", sectionOpen[key]);
    head.setAttribute("aria-expanded", String(sectionOpen[key]));
  });
  return sec;
}
function renderFilterSheet() {
  const { t } = i18n, f = boxView.filters, snap = boxView.snap;
  const typeNames = snap?.catalog?.types ?? [];
  sheetUpdaters = [];
  const change = () => { refreshBox(); syncFilterSheet(); };
  // Type
  const types = typeNames.map((name, id) => (!name || name === "???" ? null
    : pickButton("type-pick", () => f.types.includes(id), typeBadge(name), () => { f.types = toggleIn(f.types, id); change(); })))
    .filter(Boolean);
  // Grade
  const op = f.grade?.op ?? filterUi.gradeOp;
  const picked = (g) => (op === "eq" ? (f.grade?.values ?? []).includes(g) : f.grade?.value === g);
  const gradeOps = el("div", { class: "seg" }, GRADE_OPS.map((o) => pickButton("seg-btn", op === o, t("box.op." + o), () => {
    filterUi.gradeOp = o;
    // the picks stay when it makes sense: one grade between at least / at most
    f.grade = o !== "eq" && f.grade && f.grade.op !== "eq" ? { op: o, value: f.grade.value } : null;
    refreshBox();
    renderFilterSheet(); // the grid's meaning changes: rebuilt
  })));
  const grades = el("div", { class: "grade-grid" }, [...GRADES].reverse().map((g) => pickButton("grade-pick", () => picked(g),
    el("span", { class: tierClass(g) }, g), () => {
      if (op === "eq") {
        const values = toggleIn(f.grade?.values ?? [], g);
        f.grade = values.length ? { op: "eq", values } : null;
      } else f.grade = picked(g) ? null : { op, value: g };
      change();
    })));
  // Nature
  const FIT_CLASS = { best: "an-best", helps: "an-good", no: "" };
  const natures = el("div", { class: "fit-grid" }, NATURE_FITS.map((v) => pickButton("grade-pick", () => f.natures.includes(v),
    el("span", { class: FIT_CLASS[v] }, t("fit." + v)), () => { f.natures = toggleIn(f.natures, v); change(); })));
  // Minimum IVs: one threshold per stat; the picked stat is the one the slider sets
  const minOf = (k) => f.stats[k] ?? 0;
  const statValue = (k) => (minOf(k) > 0 ? `≥ ${minOf(k)}` : "–");
  const statButtons = {};
  const statKeys = el("div", { class: "seg six stat-pick" }, STAT_KEYS.map((k) => {
    const value = el("span", { class: "stat-min" }, statValue(k));
    statButtons[k] = { value };
    const b = pickButton("seg-btn" + (minOf(k) > 0 ? " set" : ""), filterUi.statKey === k,
      [el("span", {}, STAT_LABELS[k]), value], () => { filterUi.statKey = k; renderFilterSheet(); });
    statButtons[k].button = b;
    return b;
  }));
  const key = filterUi.statKey;
  const slider = el("input", { type: "range", min: "0", max: "31", step: "1", class: "iv-slider",
    "aria-label": `${t("box.sectionStat")}: ${STAT_LABELS[key]}` });
  slider.value = String(minOf(key));
  const sliderText = () => (minOf(key) > 0 ? `${STAT_LABELS[key]} ${t("box.atLeast", { n: minOf(key) })}` : `${STAT_LABELS[key]}: ${t("box.off")}`);
  const sliderValue = el("span", { class: "iv-slider-value" }, sliderText());
  slider.addEventListener("input", () => {
    const n = Number(slider.value);
    if (n > 0) f.stats = { ...f.stats, [key]: n };
    else { f.stats = { ...f.stats }; delete f.stats[key]; }
    // live: the slider's text and the stat's box; the rest once released
    sliderValue.textContent = sliderText();
    statButtons[key].value.textContent = statValue(key);
    statButtons[key].button.classList?.toggle("set", n > 0);
    refreshBox();
  });
  const sliderRow = el("div", { class: "iv-slider-row" + (minOf(key) > 0 ? "" : " off") }, slider, sliderValue);
  sheetUpdaters.push(() => sliderRow.classList.toggle("off", !(minOf(key) > 0)));
  slider.addEventListener("change", () => syncFilterSheet()); // the section's count, once released
  // Hidden Power
  const hp = HP_TYPES.map((id) => pickButton("type-pick", () => f.hpTypes.includes(id), typeBadge(typeNames[id]),
    () => { f.hpTypes = toggleIn(f.hpTypes, id); change(); }));
  // Box (the names the boxes have in the game)
  const n = snap?.boxes?.hashes?.length ?? 0;
  const cached = gameKey(snap) ? data.boxesNow(gameKey(snap), n) : [];
  // a name only when the box was renamed (the defaults "BOX1".."BOX14" repeat the number)
  const renamed = (i) => cached[i]?.name && !new RegExp(`^BOX ?${i + 1}$`).test(cached[i].name.trim());
  const anyRenamed = Array.from({ length: n }, (_, i) => renamed(i)).some(Boolean);
  const boxes = el("div", { class: "box-grid" + (anyRenamed ? "" : " numbers") }, Array.from({ length: n }, (_, i) =>
    pickButton("grade-pick", () => f.boxes.includes(i),
      el("span", {}, el("strong", {}, String(i + 1)), renamed(i) ? ` ${cached[i].name}` : ""),
      () => { f.boxes = toggleIn(f.boxes, i); change(); })));

  // Items, Ability: one switch each ("Holds an item", "Hidden Ability")
  const switchRow = (key) => {
    const s = el("input", { type: "checkbox", class: "toggle", role: "switch" });
    s.checked = f[key];
    s.addEventListener("change", () => { f[key] = s.checked; change(); });
    sheetUpdaters.push(() => { s.checked = f[key]; });
    return el("label", { class: "switch-row" }, el("span", {}, t(`box.${key}`)), s);
  };

  const body = $("sheet-body"), top = body.scrollTop;
  body.replaceChildren(
    sheetSection("type", "box.sectionType", () => f.types.length, el("div", { class: "type-grid" }, types)),
    sheetSection("grade", "box.sectionGrade", () => (f.grade ? 1 : 0), el("div", { class: "sec-stack" }, gradeOps, grades)),
    sheetSection("nature", "box.sectionNature", () => f.natures.length, natures),
    sheetSection("stat", "box.sectionStat", () => STAT_KEYS.filter((k) => minOf(k) > 0).length,
      el("div", { class: "sec-stack" }, statKeys, sliderRow)),
    sheetSection("hp", "box.sectionHp", () => f.hpTypes.length, el("div", { class: "type-grid" }, hp)),
    sheetSection("items", "box.sectionItems", () => (f.holds ? 1 : 0), switchRow("holds")),
    ...(f.hidden || hasHiddenAbilities(snap?.catalog) ? [sheetSection("ability", "box.sectionAbility", () => (f.hidden ? 1 : 0), switchRow("hidden"))] : []),
    sheetSection("box", "box.sectionBox", () => f.boxes.length, boxes));
  body.scrollTop = top;
}
function openFilterSheet() {
  renderFilterSheet();
  openSheet();
}
function clearFilters() {
  Object.assign(boxView.filters, { types: [], grade: null, natures: [], stats: {}, hpTypes: [], boxes: [], holds: false, hidden: false });
  refreshBox();
}

// Bottom sheets: like the PC card, a swipe down (the panel follows the
// finger, the backdrop fades), a tap on the backdrop or the back button
// closes them; the bar at the top hints at the swipe.
let sheetClosing = false;
function setSheetPull(dy, fade) {
  $("sheet-panel").style.transform = dy ? `translateY(${dy})` : "";
  $("sheet").style.setProperty("--fade", String(fade));
}
// html.modal (styles.css): no pull-to-refresh while a card or a sheet is open
function updateModal() {
  document.documentElement?.classList?.toggle("modal", !$("overlay").hidden || !$("sheet").hidden || atlasOpen());
}
// In a browser the phone's back button closes a card or sheet through a
// history entry (popstate). Not in the Android app: there the WebView ignored
// the first tap for about a second after every history.back(), and the app's
// own back button handler (setupApp) closes them directly.
function pushBackEntry(state) {
  if (!appMode) globalThis.history?.pushState?.(state, "");
}
let sheetAnchor = null; // desktop: the button the sheet opens under (a popover)
function openSheet() {
  setSheetPull(0, 1);
  $("sheet").hidden = false;
  const p = $("sheet-panel"), r = isDesk() ? sheetAnchor?.getBoundingClientRect?.() : null;
  p.style.top = r ? `${r.bottom + 6}px` : "";
  p.style.left = r ? `${Math.max(8, Math.min(r.left, globalThis.innerWidth - p.offsetWidth - 8))}px` : "";
  updateModal();
  pushBackEntry({ livelevelsSheet: true });
}
function closeSheet(animated = true) {
  const sh = $("sheet");
  if (isDesk()) animated = false; // (a popover: gone at once)
  if (sh.hidden || sheetClosing) return;
  const done = () => { sheetClosing = false; sh.hidden = true; sh.classList?.remove("dragging"); setSheetPull(0, 1); updateModal(); };
  if (globalThis.history?.state?.livelevelsSheet) globalThis.history.back();
  if (!animated || typeof requestAnimationFrame === "undefined") { done(); return; }
  sheetClosing = true;
  sh.classList?.remove("dragging");
  requestAnimationFrame(() => setSheetPull("100%", 0));
  setTimeout(done, 240);
}
// The panel has touch-action: none, so its gestures are ours: a drag down
// with the content at its top closes it, any other vertical drag scrolls the
// content (when it is taller than the panel).
const sheetDrag = { id: null, y0: 0, x0: 0, dy: 0, t0: 0, mode: null, top: 0 };
function onSheetDown(e) {
  if (e.button > 0 || sheetClosing || e.target?.closest?.("input")) return; // a slider keeps its drag
  Object.assign(sheetDrag, { id: e.pointerId, x0: e.clientX, y0: e.clientY, dy: 0, t0: e.timeStamp, mode: null,
    top: $("sheet-body").scrollTop ?? 0 });
}
function onSheetMove(e) {
  if (e.pointerId !== sheetDrag.id) return;
  const dx = e.clientX - sheetDrag.x0, dy = e.clientY - sheetDrag.y0;
  if (!sheetDrag.mode) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    const vertical = Math.abs(dy) > Math.abs(dx);
    sheetDrag.mode = !vertical ? "other" : dy > 0 && sheetDrag.top <= 0 ? "down" : "scroll";
    if (sheetDrag.mode !== "other") $("sheet-panel").setPointerCapture?.(e.pointerId);
    if (sheetDrag.mode === "down") $("sheet").classList.add("dragging");
  }
  if (sheetDrag.mode === "scroll") { $("sheet-body").scrollTop = sheetDrag.top - dy; return; }
  if (sheetDrag.mode !== "down") return;
  sheetDrag.dy = Math.max(0, dy);
  setSheetPull(`${sheetDrag.dy}px`, Math.max(0, 1 - sheetDrag.dy / Math.max(1, $("sheet-panel").clientHeight)));
}
function onSheetUp(e) {
  if (e.pointerId !== sheetDrag.id) return;
  sheetDrag.id = null;
  if (sheetDrag.mode !== "down") return;
  $("sheet").classList.remove("dragging");
  const flick = sheetDrag.dy > 40 && sheetDrag.dy / Math.max(1, e.timeStamp - sheetDrag.t0) > 0.6;
  if (e.type !== "pointercancel" && (sheetDrag.dy > $("sheet-panel").clientHeight / 3 || flick)) closeSheet();
  else setSheetPull(0, 1);
}

function setupBoxTools() {
  $("box-sort").textContent = `${boxView.reverse ? "↑" : "↓"} ${i18n.t("box.sort." + boxView.sort)}`;
}

// --- the card overlay (Box screen) ------------------------------------------
// One slot per Pokemon of the filtered list, only the current one and the two
// on each side hold a card (the others are empty placeholders). When a swipe
// passes half a card only the new far one is drawn and the one left behind
// emptied: the cards
// already there are left alone and nothing scrolls, so the phone does not
// lay out and repaint the whole track at each swipe (it did: ~100 ms).
const OVERLAY_REACH = 2; // cards drawn on each side of the one shown (one more than a swipe reveals: time to paint it)
function overlayCard(e) {
  const { t } = i18n, snap = cardKind === "daycare" ? lastSnap : boxView.snap;
  const iconOf = (id) => (snap.game?.romId ? icons.get(snap.game.romId, id) : null);
  // a Day Care's Pokemon: the steps and the fee (100 + 100 per level gained) under its EXP bar
  const dc = cardKind !== "daycare" ? null : { steps: e.mon.steps ?? 0,
    cost: e.mon.levelLeft != null && e.mon.level != null ? 100 * (1 + e.mon.level - e.mon.levelLeft) : null };
  const c = monCard(e.mon, cardKind === "daycare" ? "" : `${e.box + 1}`, { snap, t, own: true, box: true, icons: iconOf, daycare: dc, baseStats: settings.baseStats, center: settings.radarCenter, onAbout: popup, onForm: openForms, category: showCategory(settings, snap.game?.generation),
    radarHidden: radarHidden.overlay, analysisGroup: "pc", analysisOpen: analysisOpen.pc,
    onToggleAnalysis: () => toggleAnalysis("pc"), flipGroup: "pc", flipped: flipShown("pc", flipped.pc), onFlip: () => toggleFlip("pc"), chart: chartCtx("pc") });
  // each card carries its own swipe-down hint (it moves with the card)
  c.append(el("span", { class: "card-handle", "aria-hidden": "true" }));
  return c;
}
const overlaySlot = () => el("div", { class: "slot-ph", "aria-hidden": "true" });
// Fills the slots around boxView.index (all of them anew when `fresh`), empties the rest.
function fillOverlay(fresh) {
  const list = cardList(), track = $("overlay-track"), i = boxView.index;
  const slots = [...track.children];
  slots.forEach((s, k) => {
    const near = Math.abs(k - i) <= OVERLAY_REACH, card = !(s.className ?? "").includes("slot-ph");
    if (near && (fresh || !card)) s.replaceWith(overlayCard(list[k]));
    else if (!near && card) s.replaceWith(overlaySlot());
  });
  watchRadarRoom();
  resumeTurns();
}
function renderOverlay() {
  const list = cardList(), snap = cardKind === "daycare" ? lastSnap : boxView.snap;
  if (!list.length || !snap) { closeBoxCard(false); return; }
  boxView.index = Math.max(0, Math.min(boxView.index, list.length - 1));
  const track = $("overlay-track");
  if (track.children.length !== list.length) track.replaceChildren(...list.map(overlaySlot));
  fillOverlay(true);
  showSlide(track, boxView.index, false);
}
function onOverlayScroll() {
  // at once, not when the swipe settles: quick swipes one after another never
  // let it settle, and the next card has to be there before it shows
  const at = slideIndex($("overlay-track"));
  if (at !== boxView.index && at >= 0 && at < cardList().length) { boxView.index = at; fillOverlay(false); }
}
// The overlay covers the screen under the top bar and the nav bar (they stay
// on top of it): its top padding follows the top bar's height, the rest is CSS.
function placeOverlay() {
  const bar = $("topbar")?.getBoundingClientRect?.();
  if (!bar) return;
  for (const id of ["overlay", "atlas-card"]) $(id).style.setProperty("--top", `${bar.bottom}px`);
  $("atlas").style.setProperty("--bar", `${bar.height}px`);
}
// Only the cards move (swipe down, closing); the overlay's background fades
// with them (--fade, 1 = opaque), uncovering the list.
function setPull(dy, fade) {
  $("overlay-track").style.transform = dy ? `translateY(${dy})` : "";
  $("overlay").style.setProperty("--fade", String(fade));
}
function openBoxCard(i, kind = "box") {
  if (isDesk()) { // the desktop: the row picks the detail beside the list
    const e = (kind === "daycare" ? daycareView.list : boxView.list)[i];
    if (e) deskSel[kind === "daycare" ? "daycare" : "box"] = entryKey(e);
    updateDesk();
    return;
  }
  cardKind = kind;
  boxView.index = i;
  const ov = $("overlay");
  placeOverlay();
  setPull(0, 1);
  ov.hidden = false;
  updateModal();
  renderOverlay();
  // the phone's back button closes the card instead of leaving the page
  pushBackEntry({ livelevelsCard: true });
}
// Closes the card: animated = it slides down (swipe, back button), else at once
// (e.g. another screen chosen). The history entry of the card is dropped.
let overlayClosing = false;
function closeBoxCard(animated = true) {
  const ov = $("overlay");
  if (ov.hidden || overlayClosing) return;
  const done = () => {
    overlayClosing = false;
    ov.hidden = true;
    ov.classList?.remove("dragging");
    ov.classList?.remove("closing");
    setPull(0, 1);
    $("overlay-track").replaceChildren();
    updateModal();
    if (boxView.held) { boxView.held = false; refreshBox(); }
  };
  if (globalThis.history?.state?.livelevelsCard) { overlayClosing = true; globalThis.history.back(); overlayClosing = false; }
  if (!animated || typeof requestAnimationFrame === "undefined") { done(); return; }
  overlayClosing = true;
  ov.classList?.remove("dragging");
  // while it slides away the screen underneath already takes the taps (a
  // tap on the list or the nav right after the swipe used to be lost)
  ov.classList?.add("closing");
  requestAnimationFrame(() => setPull("100%", 0));
  setTimeout(done, 240); // the CSS transition (0.22s)
}
// Swipe down to close: the card follows the finger; let go past a quarter of
// its height (or with a quick flick) and it slides away, else it springs back.
// Horizontal swipes are left to the carousel (touch-action: pan-x).
const drag = { id: null, x0: 0, y0: 0, dy: 0, t0: 0, mode: null };
function onDragStart(e) {
  if (e.button > 0 || overlayClosing) return;
  Object.assign(drag, { id: e.pointerId, x0: e.clientX, y0: e.clientY, dy: 0, t0: e.timeStamp, mode: null });
}
function onDragMove(e) {
  if (e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0, ov = $("overlay");
  if (!drag.mode) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    drag.mode = dy > 0 && Math.abs(dy) > Math.abs(dx) ? "down" : "other";
    if (drag.mode === "down") { ov.setPointerCapture?.(e.pointerId); ov.classList.add("dragging"); }
  }
  if (drag.mode !== "down") return;
  drag.dy = Math.max(0, dy);
  setPull(`${drag.dy}px`, Math.max(0, 1 - drag.dy / Math.max(1, ov.clientHeight)));
}
function onDragEnd(e) {
  if (e.pointerId !== drag.id) return;
  drag.id = null;
  if (drag.mode !== "down") return;
  const ov = $("overlay");
  ov.classList.remove("dragging");
  const flick = drag.dy > 40 && drag.dy / Math.max(1, e.timeStamp - drag.t0) > 0.6; // px per ms
  if (e.type !== "pointercancel" && (drag.dy > ov.clientHeight / 4 || flick)) closeBoxCard();
  else setPull(0, 1); // springs back (CSS transitions)
}

// HP/EXP bars moving to a new value (lib/bars.js). Every render replaces
// the bars, so the state lives here: per bar key (side + pid) its position
// and the move in progress ({ frames, duration, start }), which each new
// bar element picks up where it is. Rules (user, 2026-12-14):
// - a move starts only if, when the new value arrives, a bar of that
//   Pokemon is on the screen (even partly: mid-swipe); one off the screen
//   just takes the new value, so a card scrolled to or a screen opened
//   shows it at once; a move once started goes on wherever its bars are;
// - only bars drawn by this render count (a hidden view keeps old bars, e.g.
//   the party cards during a battle: they would mix old and new values);
// - nothing moves offline, with reduced motion, on the first live snapshot
//   after (re)connecting, or on the first one of a game after something
//   else (e.g. mGBA reset mid-battle: the title screen, then the saved HP)
//   — like opening the card: the data may have changed meanwhile.
let barState = new Map();
let barsQuiet = false, barsQuietNext = false; // set by the connection (onState "open")
const onScreen = (e) => {
  const r = e.getBoundingClientRect?.();
  return !!r && r.width > 0 && r.right > 0 && r.bottom > 0 && r.left < globalThis.innerWidth && r.top < globalThis.innerHeight;
};
function animateBars() {
  const all = document.querySelectorAll?.(".gbar[data-key], .mini[data-key]");
  if (!all) return;
  const now = performance.now();
  const moving = offlineAt == null && !barsQuiet && !globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const fresh = new Map(); // key -> the bars drawn by this render
  for (const bar of all) {
    if (bar.livelevelsSeen) continue; // drawn by an earlier render: not current
    bar.livelevelsSeen = true;
    const key = `${bar.getAttribute("data-key")}:${bar.classList.contains("hp") ? "hp" : "exp"}`;
    if (!fresh.has(key)) fresh.set(key, []);
    fresh.get(key).push(bar);
  }
  for (const [key, bars] of fresh) {
    const pos = Number(bars[0].getAttribute("data-pos"));
    const old = barState.get(key);
    let anim = old?.anim && now - old.anim.start < old.anim.duration ? old.anim : null;
    if (old && old.pos !== pos) {
      const a = moving && bars.some(onScreen) ? barAnimation(key.endsWith(":hp") ? "hp" : "exp", old.pos, pos) : null;
      anim = a ? { ...a, start: now } : null;
    }
    barState.set(key, { pos, anim });
    if (!anim) continue;
    for (const bar of bars) {
      const fill = bar.querySelector?.(".gbar-fill, i");
      if (fill?.animate) fill.animate(anim.frames, { duration: anim.duration, easing: "linear" }).currentTime = now - anim.start;
    }
  }
}

// A link to another site: in the system browser (Neutralino: os.open; the
// Android app hands other sites to the browser by itself)
function externalLink(a) {
  a.target = "_blank";
  a.rel = "noopener";
  if (inNeutralino()) a.addEventListener("click", (e) => { e.preventDefault(); Neutralino.os.open(a.href); });
  return a;
}

// a backend of another contract version: which side to update (a newer backend: the app)
const mismatchKey = (snap) => (snap.v > CONTRACT_VERSION ? "incompatible.newer" : "incompatible.older");

// Settings: the moves' category is a choice per generation, the one of the game shown
function updateCategorySetting() {
  const gen = lastSnap?.game?.generation;
  $("category-row").hidden = gen == null;
  if (gen == null) return;
  $("category").checked = showCategory(settings, gen);
  $("category-gen").textContent = `(Gen ${gen})`;
}

function render() {
  deskEnvNow = null;
  // (the cards are drawn anew: a back scrolled down stays where it was)
  const backs = () => [...(document.querySelectorAll?.(".card-back") ?? [])], tops = backs().map((x) => x.scrollTop);
  renderPage();
  if (tops.some((y) => y > 0)) { const now = backs(); if (now.length === tops.length) now.forEach((x, i) => { if (tops[i]) x.scrollTop = tops[i]; }); }
  updateDesk();
  updateEggDot();
  updateCategorySetting();
  animateBars();
  resumeTurns();
}
// the held-item mark's image for a Pokemon holding an item (null otherwise / while it loads)
const heldMark = (game, m) => (m.heldItemId > 0 && !m.isEgg ? icons.get(game, "item") : null);
function renderPage() {
  const { t } = i18n;
  showConn();
  showTitle(); // (also after a language change)
  // Settings → Connection: the backend answering now
  // (after Connect / Apply: which address failed, like the connect panel; meanwhile Apply spins)
  const failed = connectAsked && (connState === "retrying" || connState === "closed");
  const other = intruder(), startError = bridgePort() && connState !== "open" ? bridge.error() : null;
  $("info").textContent = other ? t("info.intruder", { other, chosen: backendName(settings.backend), port: settings.port })
    : startError ? t("bridge." + startError, { port: settings.port })
    : noEmulator() ? t("info.noEmulator")
    : onPC && connState === "open" && live?.backend?.emulator ? t("info.connected", { name: live.backend.emulator })
    : connState === "open" && live?.backend ? t("info.using", { name: live.backend.name ?? "?", version: live.backend.version ?? "" })
    : failed ? t("connect.failed", { addr: `${settings.host || defaultHost()}:${settings.port}` }) : t("info.none");
  // (a backend of another contract version: said here too, the pill's details can't be hovered on a phone)
  const odd = connState === "open" && live && !isCompatible(live);
  if (odd) $("info").textContent = t(mismatchKey(live));
  $("info").classList.toggle("fail", (failed && connState !== "open") || !!odd || !!other || !!startError);
  $("settings-apply").classList.toggle("busy", connectAsked && connState === "connecting");
  updateApply();
  $("pair-row").hidden = !(onPC && connState === "open" && pairable);
  renderGames();
  const snap = lastSnap;
  syncForms(snap);
  const ids = ["party", "rows", "battle", "box", "atlas"];
  if (screen === "games") { // a page of its own: no notices, no game data
    for (const id of ["status", "loading", "connect", "guide", "nodata"]) $(id).hidden = true;
    $("game").textContent = snap?.game?.name ?? "";
    return;
  }
  if (!snap || !isCompatible(snap)) {
    for (const id of ids) $(id).hidden = true;
    // waiting for the ROM's data: the spinner; failed: a message
    const loading = catalogState === "loading" || !decided; // (startup: waiting for the backend)
    $("loading").hidden = !loading;
    if (loading && !$("loading").children.length) $("loading").replaceChildren(spinner(t("loading")));
    // a backend of another contract version: what to update, in place of Party / Battle / PC
    const odd = !loading && snap && !isCompatible(snap);
    $("status").hidden = !(odd && isDataScreen(screen));
    if (odd) {
      $("status-title").textContent = t("incompatible.title");
      $("status-text").textContent = t(mismatchKey(snap));
      $("status").querySelector?.(".loading-area")?.remove();
    }
    // connected, but the game's data couldn't be fetched: a message with Retry, centered
    // (Party / Battle / PC, in place of the screen)
    // (not connected: the connect panel says so instead)
    $("nodata").hidden = !(catalogState === "failed" && connState === "open" && isDataScreen(screen));
    // the game of the backend answering now (e.g. its data missing), else none
    $("game").textContent = connState === "open" ? live?.game?.name ?? live?.game?.code ?? "" : "";
    renderConnect(loading);
    return;
  }
  if (snap.catalog && (screen === "atlas" || atlasOpen())) renderAtlas(snap);
  $("connect").hidden = true;
  const guide = noEmulator() && offlineAt == null && isDataScreen(screen) ? guideFor() : null;
  renderGuide(guide);
  $("nodata").hidden = true;
  $("loading").hidden = true;
  $("game").textContent = snap.game?.name ?? snap.game?.code ?? "";

  const st = snap.status?.state;
  const notice = snap.status?.reason === "no-emulator" ? "no-emulator" : st;
  // the backend answers but has nothing to show: a message in place of Party / Battle / PC
  // (Settings stays as it is); the recap ends by itself: a spinner under it
  $("status").hidden = st === "ok" || !!guide || !isDataScreen(screen);
  if (st !== "ok") {
    $("status-title").textContent = t(`status.${notice}.title`);
    $("status-text").textContent = t(`status.${notice}.text`, { message: snap.status?.message ?? "" });
    $("status").querySelector?.(".loading-area")?.remove();
    if (st === "replay") $("status").append(spinner(t("loading")));
    for (const id of ids) $(id).hidden = true;
  } else {
    $("atlas").hidden = false;
    const party = snap.party ?? [], foes = snap.opponent?.party ?? [];
    const allies = snap.battle?.ally?.party ?? []; // (someone fighting beside you, with Pokemon of their own)
    const pokerusNote = party.some((m) => m.pokerus?.daysLeft > 0);
    const b = battleSummary(snap);
    const active = b && !b.pending ? activeOnField(snap.battle) : [];
    const activeOf = (side, slot) => active.find((a) => a.side === side && a.slot === slot) ?? null;
    const game = snap.game.romId; // icons come from the ROM
    const iconFor = (id, centered = false) => icons.get(game, id, centered);
    const fold = (group) => ({ analysisGroup: group, analysisOpen: analysisOpen[group],
      onToggleAnalysis: () => toggleAnalysis(group), flipGroup: "party", flipped: flipShown("party", flipped.party), onFlip: () => toggleFlip("party") });
    const trainer = snap.battle?.kind === "trainer"; // a trainer's Pokemon: no IV radar, no analysis
    const inBattle = !!snap.battle; // also while the field isn't set yet (pending)
    const started = inBattle && !wasInBattle, ended = !inBattle && wasInBattle;
    wasInBattle = inBattle;
    if (started) { battleFlipped.clear(); stripPick.clear(); } // a new battle: the cards' fronts
    // where you were when the battle ended (read before the rows get hidden)
    const endIndex = !ended ? null : screen === "party" && currentRow() === "own" ? slideIndex(rowsView.own)
      : battleNav.ownOnField[0] ?? battleNav.before ?? 0;
    const startIndex = started ? slideIndex(carousels.party?.track) : null; // read before the carousel gets hidden
    if (ended && screen === "battle") showScreen("party");
    updateMainButton(); // lit during a battle
    // side: "player", "opponent" or "ally" (theirs: what is shown of a trainer's Pokemon)
    const ctxFor = (m, side) => {
      const own = side === "player", ally = side === "ally", yours = own || ally;
      const theirs = ally || (!own && trainer);
      const a = activeOf(side, m.slot);
      const rival = a && !b.double ? active.find((x) => x.side !== a.side) ?? null : null;
      // the other side's Pokemon on the field, left to right as on the game's screen (the back's
      // × columns; for the ones on the bench too: what their moves would do)
      const targets = active.length ? fieldOrder(active, yours ? "opponent" : "player") : null;
      return { snap, t, own, ally, battle: a, onField: !!a, rival, targets, trainer: theirs, pokerusNote, icons: iconFor,
        baseStats: settings.baseStats, center: settings.radarCenter, onAbout: popup, onForm: openForms, category: showCategory(settings, snap.game?.generation),
        radarHidden: radarHidden[inBattle ? (yours ? "own" : "foe") : "party"],
        ...fold(own ? "own" : "wild"), chart: own ? chartCtx("party") : theirs ? null : chartCtx("wild") };
    };

    // the drawers' Pokemon (the opponent's: with their EV yield)
    const drawerItems = (list, side) => list.map((m) => {
      const a = activeOf(side, m.slot), hp = a?.hp ?? m.hp;
      const y = side === "opponent" && !m.invalid && !m.isEgg ? snap.catalog.species[String(m.speciesId)]?.evYield : null;
      return { pid: m.pid, url: icons.get(game, m.invalid ? 0 : iconName(m), true), mark: heldMark(game, m),
        invalid: !!m.invalid, label: m.invalid ? t("mon.invalid") : m.nickname || speciesName(snap, m.speciesId),
        level: m.invalid || m.isEgg ? null : m.level, yields: y ? STAT_KEYS.filter((k) => y[k] > 0).map((k) => `+${y[k]} ${STAT_LABELS[k]}`) : null,
        fainted: !m.isEgg && hp?.current === 0, onField: !!a };
    });

    // out of battle the party card fills the screen's height (styles.css: .fill);
    // in battle the screen shows the two rows
    $("screen-party").className = "screen " + (inBattle ? "battle" : "fill");
    $("rows").hidden = !inBattle;
    if (inBattle) {
      $("party").hidden = true;
      // each side's teams, left to right as on the game's screen (one, or two in a battle beside
      // an ally / against two trainers: the second trainer's Pokemon stands at the left)
      const theirs = opponentTeams(snap);
      const label = (text) => [el("span", { class: "muted" }, t("drawer.trainer") + " "), el("span", {}, text)];
      const foeName = (x) => trainerName(x.trainer) || t("view.opponent");
      const other = settings.drawerSide === "right" ? "left" : "right";
      const teams = {
        own: [{ side: "player", mons: party, title: t("view.party"), bar: () => drawerTitle(snap, "player"), edge: settings.drawerSide },
          ...(allies.length ? [{ side: "ally", mons: allies, title: snap.battle.ally.trainer?.name || t("view.ally"),
            bar: () => label(snap.battle.ally.trainer?.name || t("view.ally")), edge: other }] : [])],
        foe: theirs.length < 2 ? [{ side: "opponent", mons: foes, bar: () => drawerTitle(snap, "opponent"), edge: settings.drawerSide }]
          : [theirs[1], theirs[0]].map((x, i) => ({ side: "opponent", mons: x.mons, title: foeName(x), bar: () => label(foeName(x)), edge: i ? "right" : "left" })),
      };
      rowsView.teams = teams;
      const slides = (row) => teams[row].flatMap((x) => x.mons.map((m) => slide(monCard(m, "#" + m.slot, ctxFor(m, x.side)), !!activeOf(x.side, m.slot), row)));
      const slotsOf = (row) => teams[row].flatMap((x) => x.mons.map((m) => (x.side === "ally" ? "a" : "") + m.slot));
      battleRows(slides("own"), slides("foe"), slotsOf("own"), slotsOf("foe"));
      // a bar per team (key, key + "2"); more: what differs by view
      const bars = (key, row, host, track, more = () => ({})) => {
        let offset = 0;
        teams[row].forEach((x, i) => {
          fillDrawer(key + (i ? "2" : ""), host, track, { title: x.bar(), items: drawerItems(x.mons, x.side), side: x.edge, offset, ...more(x) });
          offset += x.mons.length;
        });
        if (teams[row].length < 2) dropDrawer(key + "2");
      };
      bars("own", "own", rowsView.ownRow, rowsView.own);
      bars("foe", "foe", rowsView.foeRow, rowsView.foe);
      if (started) {
        // the Party screen shows your row first (below the opponent's), on
        // the card the party carousel was showing
        $("rows").scrollTo?.({ top: rowTop("own", $("rows")), behavior: "auto" });
        showSlide(rowsView.own, startIndex, false);
        battleNav.ownOnField = [];
        battleNav.before = startIndex;
        showBattleChartFirst(); // every battle starts on the default charts
        if (screen === "party") showScreen("battle");
      }
      const ownNow = onFieldIndexes(rowsView.own);
      if (ownNow.length) battleNav.ownOnField = ownNow;
      // the Battle screen: as in the game, the opponent's above, yours below; singles: a
      // stripped-down card each, doubles: compact tiles side by side. Each half swipes
      // through its side's whole party (the ones on the field marked by a dot), so the
      // moves' × of a Pokemon on the bench can be seen too (against the other side's field)
      const benchEntry = (m, side) => ({ side, position: null, slot: m.slot, hp: m.hp, stats: m.stats ?? {},
        stages: { atk: 0, def: 0, spe: 0, spa: 0, spd: 0, acc: 0, eva: 0 }, status: m.status ?? null,
        sleepTurns: m.sleepTurns ?? 0, moves: m.moves ?? [] });
      const tiles = (side) => {
        const own = side === "player";
        const field = fieldOrder(active, side);
        if (!field.length) return [];
        const [left, right] = teams[own ? "own" : "foe"].map((x) => x.mons.map((mon) => ({ side: x.side, slot: mon.slot })));
        const on = (list) => list.filter((x) => activeOf(x.side, x.slot)), bench = (list) => list.filter((x) => !activeOf(x.side, x.slot));
        // doubles: the two on the field first (left to right as in the game), then the rest; two
        // teams: the two on the field in the middle, each one's bench on its side (the next in the party nearest)
        const order = right ? [...bench(left).reverse(), ...on(left), ...on(right), ...bench(right)]
          : !snap.battle.double ? left : [...field, ...bench(left)];
        // (one of the two on the field shows its item on a line of its own: an ally's needs none)
        const itemRoom = snap.battle.double && field.some((x) => x.side !== "ally" && monOf(snap, x)?.heldItemId > 0);
        return order.map((x) => ({ m: monOf(snap, x), whose: x.side })).filter(({ m }) => m && !m.isEgg && !m.invalid).map(({ m, whose }) => {
          const a = activeOf(whose, m.slot);
          const make = snap.battle.double ? battleTile : battleCard;
          const base = ctxFor(m, whose);
          const other = own ? "opponent" : "player";
          const ctx = { ...base, onField: !!a, battle: a ?? benchEntry(m, whose), radarHidden: radarHidden.battle,
            // (singles only: the doubles' tiles have no radar)
            chart: snap.battle.double ? null : own ? chartCtx("battle") : trainer ? null : chartCtx("bwild"),
            rival: base.rival ?? (snap.battle.double ? null : fieldOrder(active, other)[0] ?? null),
            itemRoom: itemRoom && !!a,
            strip: { show: stripPick.get(whose + m.pid) ?? (own ? ["iv", "ev", "dmg", "dmg"][settings.battleChart] : settings.wildChart === 2 ? "dmg" : "iv"),
              onNext: (k) => stripPick.set(whose + m.pid, k) },
            // (one front/back state per side: a swipe keeps it)
            flipGroup: `b-${side}`, flipped: flipShown(`b-${side}`, battleFlipped.has(side)), onFlip: () => toggleBattleFlip(side) };
          const c = make(m, ctx, () => openCard(own ? "own" : "foe", whose === "ally" ? "a" + m.slot : m.slot));
          c.setAttribute("data-pid", String(m.pid));
          if (a) c.setAttribute("data-field", "");
          return c;
        });
      };
      const { foe: foeHalf, own: ownHalf, vs } = battleHalves();
      // nobody of yours on the field: your name in their half, without the party's bar
      const alone = active.length > 0 && !fieldOrder(active, "player").length;
      vs.children[0].textContent = dividerText(snap, t);
      $("battle").hidden = false; // (shown before it is filled: hidden, it can't scroll to the field)
      fillHalf(foeHalf, tiles("opponent"), snap.battle.double, started);
      if (alone) { ownHalf.children[0].className = "btrack"; ownHalf.children[0].replaceChildren(nobody(snap)); dropDrawer("bown"); }
      else fillHalf(ownHalf, tiles("player"), snap.battle.double, started);
      // each half: its teams' bars (a tap swipes the half to that Pokemon; its card opens the Party screen)
      for (const [key, row, half] of [["bfoe", "foe", foeHalf], ...(alone ? [] : [["bown", "own", ownHalf]])]) {
        bars(key, row, half, null, (x) => ({ onPick: (i) => toCard(half.children[0], x.mons[i].pid) }));
      }
      markHalves();
    } else {
      cardSection("party", t("section.party"), party.map((m) => monCard(m, "#" + m.slot, ctxFor(m, "player"))));
      // an empty party (a new game, before the starter): a message in place of the Party screen
      if (!party.length && screen === "party") {
        $("status-title").textContent = t("party.emptyTitle");
        $("status-text").textContent = t("party.empty");
        $("status").querySelector?.(".loading-area")?.remove();
        $("status").hidden = false;
      }
      fillDrawer("party", $("party"), carousels.party.track, { title: drawerTitle(snap, "player"), items: drawerItems(party, "player") });
      $("battle").replaceChildren();
      battleView.halves = null;
      if (ended) showSlide(carousels.party?.track, endIndex, false);
    }

    watchRadarRoom();

    renderBox(snap);
    renderDaycare(snap);
    // the desktop's party view (updateDesk draws it after this render)
    deskEnvNow = { snap, t, settings, party, ally: allies, foes, active, activeOf, fieldOrder, inBattle, trainer, icons: iconFor,
      mark: (m) => heldMark(game, m), ctxFor, spinner: () => spinner(t("loading")),
      setTitle: (k) => { deskTitle = k ?? "view.battle"; showTitle(); } };
  }
}

// Phone app with nothing to show yet: which PC to connect to. No address yet →
// the connect panel (scan / type it); connecting → the spinner; the PC can't
// be reached → the panel again, with what to check. (With data kept from a
// The Games page: every game seen (lib/data.js), most recent first: game
// name, player name and ID, when it was last seen, the live pill.
// A tap views it; the bin asks to confirm in the row, then deletes its kept
// data (not for the live game: it would be kept again at once).
function renderGames() {
  const { t } = i18n;
  const list = data.gamesNow() ?? [];
  const lk = liveKey();
  const when = (ms) => new Date(ms).toLocaleString(i18n.lang, { dateStyle: "medium", timeStyle: "short" });
  const row = (g) => {
    const isLive = g.key === lk;
    const info = (tag, attrs) => el(tag, attrs,
      el("span", { class: "game-name" }, g.name),
      // as a card's OT line: the name in the game's blue / red, then "ID 12345" muted
      el("span", { class: "game-player" },
        el("span", { class: g.playerFemale == null ? null : g.playerFemale ? "ot-f" : "ot-m" }, g.playerName ?? "?"),
        g.trainerId != null ? el("span", { class: "muted" }, `  ID ${String(g.trainerId).padStart(5, "0")}`) : null),
      el("span", { class: "game-seen" }, t("games.seen", { when: when(g.seenAt) }))); // (live too: always there)
    // delete: the row keeps the game's details, the question and its buttons under them
    if (gameToDelete === g.key) {
      return el("div", { class: "game-row confirm" }, info("div", { class: "game-info" }),
        el("div", { class: "game-confirm" },
          el("p", { class: "game-ask" }, t("games.deleteAsk")),
          el("div", { class: "game-actions" },
            button(t("games.cancel"), "", () => { gameToDelete = null; render(); }),
            button(t("games.delete"), "danger", async () => {
              gameToDelete = null;
              await data.deleteGame(g.key);
              if (viewKey === g.key) { viewKey = null; stored = null; pickView(); }
              render();
            }))));
    }
    const open = info("button", { type: "button", class: "game-open" });
    open.addEventListener("click", () => openGame(g.key));
    // top right: the live pill (as in the top bar), else the bin
    let corner;
    if (isLive) corner = el("span", { class: "pill live game-corner" }, t("conn.live"));
    else {
      corner = el("button", { type: "button", class: "game-delete game-corner", "aria-label": t("games.delete") }, BIN_SVG());
      corner.addEventListener("click", () => { gameToDelete = g.key; render(); });
    }
    return el("div", { class: "game-row" + (g.key === viewKey ? " current" : "") }, open, corner);
  };
  $("games").replaceChildren(...(list.length ? list.map(row) : [el("div", { class: "games-empty" },
    el("p", { class: "hint-title" }, t("games.emptyTitle")), el("p", { class: "muted" }, t("games.empty")))]));
}
function button(label, cls, onClick) {
  const b = el("button", { type: "button", class: cls || null }, label);
  b.addEventListener("click", onClick);
  return b;
}
function BIN_SVG() {
  const ns = "http://www.w3.org/2000/svg";
  const s = document.createElementNS(ns, "svg");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6");
  s.append(p);
  return s;
}

// previous session that data shows instead, with the "Offline" pill: a tap
// on it opens Settings, where the address can be changed.)
const addr = () => `${settings.host}:${settings.port}`;
let connectAsked = false; // a connection was asked for by hand (Connect, Apply, QR code, link)
function renderConnect(loading) {
  const { t } = i18n;
  const idle = !loading && connState !== "open"; // (connected but nothing to show, e.g. no catalog: not this panel)
  // Party / Battle / PC (in place of the PC's list and toolbar); not in Settings (it has the fields)
  const guide = idle && isDataScreen(screen) ? guideFor() : null;
  renderGuide(guide);
  const show = idle && !guide && isDataScreen(screen);
  $("connect").hidden = !show;
  if (!show) return;
  // which address failed: only after a connection asked for by hand (Connect,
  // Apply, a QR code), not the automatic one at startup (a first start isn't an error)
  const failed = connectAsked && (connState === "retrying" || connState === "closed");
  // (the line is always there, invisible until then: the form doesn't move when it shows)
  $("connect-fail").classList.toggle("off", !failed);
  $("connect-msg").textContent = t("connect.failed", { addr: `${settings.host || defaultHost()}:${settings.port}` });
  $("connect-first").textContent = t(appMode ? "connect.firstPhone" : "connect.first");
  $("connect-scan").hidden = !appMode || !canScan();
  // a connection asked for by hand in progress: the button shows a spinner (same size) and ignores clicks
  const busy = connectAsked && connState === "connecting";
  $("connect-go").classList.toggle("busy", busy);
  if (busy) $("connect-go").setAttribute("aria-label", t("connect.connecting", { addr: `${settings.host || defaultHost()}:${settings.port}` }));
  else $("connect-go").removeAttribute("aria-label");
}

// On a computer, in place of Party / Battle / PC: the steps to connect the backend chosen in
// Settings. Drawn again only when something changed (its spinner keeps turning).
let guideDrawn = null;
function renderGuide(which) {
  const { t } = i18n;
  $("guide").hidden = !which;
  if (!which) return;
  const name = backendName(which);
  const error = which === "retroarch" && connState !== "open" ? bridge.error() : null;
  const key = [which, i18n.lang, error, settings.port].join();
  if (key === guideDrawn) return;
  guideDrawn = key;
  const link = (text, href) => externalLink(el("a", { href }, text));
  const step = (n, ...text) => el("li", { class: text.length ? null : "bare" }, el("b", {}, t(`guide.${which}.${n}`)),
    text.length ? el("span", {}, ...text) : null);
  const steps = which === "mgba" ? [
    step(1, link(t("guide.mgba.1.link"), `${REPO}/releases`), t("guide.mgba.1.text")),
    step(2), step(3, t("guide.mgba.3.text"))]
    : [step(1, t("guide.retroarch.1.text")), step(2, t("guide.retroarch.2.text")),
      step(3, link(t("guide.retroarch.3.link"), guideUrl("retroarch") + "#supported-games"))];
  const other = el("a", { href: "#" }, t("guide.other"));
  other.addEventListener("click", (e) => { e.preventDefault(); showScreen("settings"); render(); $("backend").focus?.(); });
  $("guide").replaceChildren(
    el("p", { class: "wordmark big", "aria-label": "livelevels" }, "l", el("span", { class: "wm-iv" }, "iv"), "el", el("span", { class: "wm-ev" }, "ev"), "els"),
    el("p", { class: "hint-title" }, t("guide.title", { name })),
    el("ol", { class: "steps" }, ...steps),
    el("p", { class: "wait-line" + (error ? " fail" : "") }, error ? t("bridge." + error, { port: settings.port }) : t("guide.waiting", { name })),
    el("p", { class: "guide-links" }, link(t("guide.setup"), guideUrl(which)), other));
}
// Settings: Apply can be pressed only when a field of Connection differs from what is in use
function updateApply() {
  $("settings-apply").disabled = $("host").value.trim() === hostShown() && Number($("port").value) === settings.port
    && (!onPC || $("backend").value === settings.backend);
}
// Settings: what to do for the backend picked (before Apply too)
function showBackendHelp() {
  const b = $("backend").value;
  $("backend-help").replaceChildren(document.createTextNode(i18n.t("backend." + b) + " "), externalLink(el("a", { href: guideUrl(b) }, i18n.t("guide.setup"))));
}

// The backend's pairing page, in a panel. Asked on connecting: a backend may not have one.
let pairable = false;
const pairPage = async () => {
  const res = await fetch(`${backend()}/pair`, { signal: AbortSignal.timeout(3000) });
  return res.ok ? res.text() : null;
};
function checkPairable() {
  pairable = false;
  if (onPC) pairPage().then((page) => { pairable = !!page; render(); }, () => {});
}
async function openPair() {
  let page = null;
  try { page = await pairPage(); } catch { /* said in the panel */ }
  $("pair-frame").hidden = !page;
  $("pair-error").hidden = !!page;
  $("pair-error").textContent = i18n.t("pair.failed");
  // (its scrollbar in the page's colors: with several addresses it scrolls)
  $("pair-frame").srcdoc = page ? page + "<style>html { background: #16181d; scrollbar-width: thin; scrollbar-color: #2d323c #16181d; }</style>" : "";
  $("pair-panel").hidden = false;
  $("pair-close").focus?.();
}
const closePair = () => { $("pair-panel").hidden = true; };

// Use this PC from now on (connect panel, Settings, QR code, link).
async function usePc({ host, port }) {
  connectAsked = true;
  settings = { ...settings, host, port };
  await saveSettings(settings);
  $("host").value = hostShown();
  $("port").value = port;
  $("connect-host").value = hostShown();
  $("connect-port").value = port;
  showScreen("party");
  start();
}

// The QR scanner, full screen; a pairing code read → use that PC.
let scan = null, scanAimTimer = null;
// a camera that can't be opened: our own words for the browser's error (its text differs per browser)
const cameraError = (e) => (e?.name === "NotAllowedError" || e?.name === "SecurityError" ? "scan.denied"
  : e?.name === "NotFoundError" || e?.name === "OverconstrainedError" ? "scan.noCamera" : "scan.cameraFailed");
async function openScanner() {
  const { t } = i18n;
  $("scanner-msg").textContent = t("scan.aim");
  $("scanner-cancel").textContent = t("scan.cancel");
  $("scanner").classList.remove("failed");
  $("scanner").hidden = false;
  const onText = (text) => {
    const pc = parsePairLink(text);
    if (!pc) { // another QR code: said for a moment, then back to aiming (still scanning)
      $("scanner-msg").textContent = t("scan.notOurs");
      clearTimeout(scanAimTimer);
      scanAimTimer = setTimeout(() => { if (!$("scanner").hidden) $("scanner-msg").textContent = t("scan.aim"); }, 3000);
      return;
    }
    closeScanner();
    usePc(pc);
  };
  try {
    const s = await startScan($("scanner-video"), onText);
    if ($("scanner").hidden) s.stop(); // cancelled while the camera was starting
    else scan = s;
  } catch (e) {
    // no camera: no frame to aim with, the message in the middle, Back
    $("scanner").classList.add("failed");
    $("scanner-msg").textContent = t(cameraError(e));
    $("scanner-cancel").textContent = t("scan.back");
  }
}
function closeScanner() {
  scan?.stop();
  scan = null;
  clearTimeout(scanAimTimer);
  $("scanner").hidden = true;
}

// Phone app: keep the screen on while connected (setting; Android applies it
// only while the app is in the foreground).
let awake = false;
function updateKeepAwake() {
  const want = appMode && settings.keepAwake && connState === "open";
  if (want === awake) return;
  awake = want;
  const k = plugin("KeepAwake");
  (want ? k?.keepAwake?.() : k?.allowSleep?.())?.catch?.(() => {});
}

// the game of a live snapshot (null: no game, unsupported, incompatible…)
const liveKeyOf = (snap) => (snap && isCompatible(snap) && snap.status?.state === "ok" ? gameKey(snap) : null);
// the game live right now (connected), for the Games page
const liveKey = () => (connState === "open" ? liveKeyOf(live) : null);

// A snapshot from the backend: kept (per game), and shown if it is the
// viewed game's, or if no game is viewed (e.g. "no game running").
function onSnapshot(snap) {
  // bars don't move on the first snapshot after (re)connecting, nor on the
  // first one of a game after anything else (a reset: title screen, no save
  // loaded; another save or ROM): like opening the card
  barsQuiet = barsQuietNext || liveKeyOf(snap) !== liveKeyOf(live);
  barsQuietNext = false;
  live = snap;
  const key = liveKeyOf(snap);
  if (key) {
    // first sight of this game since startup: learn its kept boxes (shown
    // while the live PC isn't readable)
    if (!data.boxesOf(key)) data.loadLast(key).then(() => { if (!snap.boxes && data.boxesOf(key)) updateView(); });
    data.saveLast(snap);
    if (!decided) { decided = true; viewKey = key; }
    else if (!viewKey && screen !== "games") viewKey = key; // nothing viewed yet: the live game
    if (key === viewKey) stored = { key, snap, savedAt: Date.now() }; // shown at once if it stops being live
  }
  pickView();
}
// What to show: the viewed game, live if it is, else its kept snapshot; with
// no game viewed, what the backend says (no game, unsupported…).
function pickView() {
  if (viewKey && !liveGone && liveKeyOf(live) === viewKey) { raw = live; offlineAt = null; }
  else if (viewKey) {
    const kept = stored?.key === viewKey ? stored : null;
    raw = kept?.snap ?? null;
    offlineAt = kept?.savedAt ?? null;
  } else if (decided && !liveGone && screen !== "games") { raw = live; offlineAt = null; }
  else { raw = null; offlineAt = null; }
  updateView();
}
// Views a game: live if it is, else its kept snapshot; Games page → Party.
async function openGame(key) {
  viewKey = key;
  if (stored?.key !== key) {
    stored = null;
    const last = await data.loadLast(key);
    if (viewKey !== key) return; // another choice meanwhile
    stored = last ? { key, ...last } : null;
  }
  if (screen === "games") showScreen("party");
  pickView();
}
// Startup with no live game after STARTUP_WAIT_MS: the only game kept, or
// the Games page when there are several.
async function decideOffline() {
  if (decided) return;
  const games = await data.games();
  if (decided) return;
  decided = true;
  if (games.length === 1) openGame(games[0].key);
  else if (games.length > 1) showScreen("games");
  pickView();
}
// Every species' icon, kept for the Atlas away from the host: once per ROM, one at a time, when the
// first things to show have arrived
const ICONS_WAIT_MS = globalThis.livelevelsIconsWaitMs ?? 4000; // (previews: sooner)
const iconsAsked = new Set();
function keepIcons(rom, catalog) {
  if (iconsAsked.has(rom) || !Number.isFinite(ICONS_WAIT_MS)) return;
  iconsAsked.add(rom);
  const ids = Object.keys(catalog.species).filter((id) => catalog.species[id].nationalDex && !catalog.species[id].baseSpecies);
  // (the game gone, or a failure: asked again with the next connection)
  setTimeout(() => icons.keepAll(rom, ids, () => live?.game?.romId === rom && connState === "open").then((all) => { if (!all) iconsAsked.delete(rom); }), ICONS_WAIT_MS);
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
    // (the second callback: only a failed catalog, not an error while drawing)
    data.catalog(s.game.romId).then(() => { catalogState = null; updateView(); },
      (e) => { console.warn("catalog", e); catalogState = "failed"; render(); });
    return;
  }
  catalogState = null;
  // live: a kept catalog older than this GUI is replaced (once), the page redrawn with it
  if (offlineAt == null) data.refreshCatalog(s.game.romId).then((done) => { if (done) updateView(); });
  if (offlineAt == null) keepIcons(s.game.romId, catalog);
  // no boxes in a live snapshot: the PC isn't readable yet (title screen,
  // reset); the boxes kept for this game show meanwhile
  const key = gameKey(s);
  const boxes = s.boxes ?? (key ? data.boxesOf(key) : null);
  lastSnap = offlineAt == null ? { ...s, boxes, catalog }
    : { ...s, boxes, catalog, battle: null, opponent: { lastBattle: true, party: [] } };
  if (offlineAt == null && s.boxes) data.syncBoxes(s);
  else if (key && boxes) data.loadBoxes(key, boxes.hashes.length).then(() => render());
  render();
}

function openConnection() {
  connection?.close();
  connection = null;
  if (appMode && !settings.host) { connState = "closed"; updateKeepAwake(); decideOffline(); render(); return; } // no PC yet
  connection = connect(settings.port, {
    base: backend(),
    onState: (s) => {
      if (s === "open") { barsQuietNext = true; checkPairable(); }
      else if (s !== "connecting" && bridgePort()) bridge.ensure(bridgePort()).then(render); // (whoever answered there left)
      connState = s; watchLiveLoss(); updateKeepAwake(); render();
    },
    onSnapshot: (snap) => onSnapshot(snap),
  });
}
// Counts the time without a connection; past LIVE_LOSS_MS the view goes offline.
function watchLiveLoss() {
  if (connState === "open") {
    clearTimeout(liveLossTimer);
    liveLossTimer = null;
    liveGone = false; // (the next snapshot makes it live again)
  } else if (!liveLossTimer && !liveGone) {
    liveLossTimer = setTimeout(() => { liveLossTimer = null; liveGone = true; pickView(); }, LIVE_LOSS_MS);
  }
}
// (again after Settings → Apply or a new PC: reconnects, the game viewed stays)
let starts = 0;
function start() {
  icons.clear();
  live = null;
  connection?.close();
  connection = null;
  connState = "connecting";
  pickView();
  const mine = ++starts;
  bridge.ensure(bridgePort()).then(() => { if (mine === starts) openConnection(); });
  if (!decided) setTimeout(decideOffline, STARTUP_WAIT_MS);
}

async function main() {
  if (inNeutralino()) {
    Neutralino.init();
    Neutralino.events.on("windowClose", () => Neutralino.app.exit());
    sizeFirstWindow(Neutralino);
  }
  settings = await loadSettings();
  const dicts = await loadDicts();
  i18n = createI18n(dicts, settings.lang);
  document.documentElement.lang = i18n.lang;
  translatePage(document, i18n.t);

  $("port").value = settings.port;
  $("drawer-side").value = settings.drawerSide;
  // phone app only: the PC's address, the QR scanner, keep the screen on
  for (const e of document.querySelectorAll(".app-only")) e.hidden = !appMode;
  $("settings-scan").hidden = !appMode || !canScan(); // (the app's scanner)
  $("host").value = hostShown(); // (outside the app: the page's own host by default)
  $("backend-row").hidden = $("backend-help").hidden = !onPC;
  $("backend").value = settings.backend;
  $("backend").addEventListener("change", () => { showBackendHelp(); updateApply(); });
  for (const id of ["host", "port"]) $(id).addEventListener("input", updateApply);
  const showPlaceholders = () => { if (onPC) $("host").placeholder = $("connect-host").placeholder = i18n.t("settings.hostHere"); };
  showBackendHelp();
  showPlaceholders();
  $("pair-open").addEventListener("click", openPair);
  $("pair-close").addEventListener("click", closePair);
  $("pair-panel").addEventListener("click", (e) => { if (e.target === $("pair-panel")) closePair(); }); // the backdrop
  $("keep-awake").checked = settings.keepAwake;
  $("connect-host").value = hostShown();
  $("connect-port").value = settings.port;
  $("connect-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if ($("connect-go").classList.contains("busy")) return; // already connecting
    const pc = readAddress($("connect-host").value, Number($("connect-port").value));
    $("connect-error").hidden = !!pc;
    if (!pc) { $("connect-error").textContent = i18n.t("connect.badAddress"); return; }
    usePc(pc);
  });
  $("connect-scan").addEventListener("click", openScanner);
  $("nodata-retry").addEventListener("click", () => { catalogState = null; updateView(); }); // fetches the catalog again
  $("settings-scan").addEventListener("click", openScanner);
  $("scanner-cancel").addEventListener("click", closeScanner);
  // the pill: offline or failing in the app → Settings (change the PC)
  $("conn").addEventListener("click", () => { if (appMode) showScreen("settings"); });
  $("conn").classList.toggle("tappable", appMode);
  $("keep-awake").addEventListener("change", async () => {
    settings = { ...settings, keepAwake: $("keep-awake").checked };
    updateKeepAwake();
    await saveSettings(settings);
  });
  // animations: best (default) or normal (lighter: html.anim-normal in styles.css); at once, like the drawer's side
  const applyAnimations = () => document.documentElement.classList?.toggle("anim-normal", settings.animations === "normal" && !onPC);
  document.documentElement.classList?.toggle("pc", onPC);
  $("animations").value = settings.animations;
  applyAnimations();
  $("animations").addEventListener("change", async () => {
    settings = { ...settings, animations: $("animations").value };
    applyAnimations();
    await saveSettings(settings);
  });
  // the cards' base stats row and the default chart in battle: at once, like the animations
  $("base-stats").checked = settings.baseStats;
  $("base-stats").addEventListener("change", async () => {
    settings = { ...settings, baseStats: $("base-stats").checked };
    render();
    await saveSettings(settings);
  });
  $("radar-center").value = settings.radarCenter;
  $("radar-center").addEventListener("change", async () => {
    settings = { ...settings, radarCenter: $("radar-center").value };
    render();
    await saveSettings(settings);
  });
  updateCategorySetting();
  $("category").addEventListener("change", async () => {
    const gen = lastSnap?.game?.generation;
    if (gen == null) return;
    settings = { ...settings, moveCategory: { ...settings.moveCategory, [gen]: $("category").checked } };
    render();
    await saveSettings(settings);
  });
  fillBattleChart();
  $("wild-chart").value = String(settings.wildChart);
  showBattleChartFirst();
  for (const [id, key] of [["battle-chart", "battleChart"], ["wild-chart", "wildChart"]]) {
    $(id).addEventListener("change", async () => {
      settings = { ...settings, [key]: Number($(id).value) };
      showBattleChartFirst();
      render(); // (from Settings: the cards are redrawn, no swap to animate)
      await saveSettings(settings);
    });
  }
  document.addEventListener?.("pointerdown", closeDrawersOutside);
  document.addEventListener?.("click", swallowClosingClick, true); // (capture: before the card's own listener)
  // the drawer's side applies (and is saved) at once, no need for Apply
  $("drawer-side").addEventListener("change", async () => {
    settings = { ...settings, drawerSide: $("drawer-side").value };
    render();
    await saveSettings(settings);
  });
  // each language by its own name (found even in a language you don't read)
  for (const lang of Object.keys(dicts)) $("lang").append(el("option", { value: lang }, dicts[lang]["lang.name"] ?? lang));
  $("lang").value = i18n.lang;
  // the language applies (and is saved) at once
  $("lang").addEventListener("change", async () => {
    settings = { ...settings, lang: $("lang").value };
    await saveSettings(settings);
    i18n = createI18n(dicts, settings.lang);
    document.documentElement.lang = i18n.lang;
    translatePage(document, i18n.t);
    setupBoxTools();
    showBackendHelp();
    showPlaceholders();
    render();
  });
  // Settings → About: links open in the system browser (Neutralino: os.open;
  // the Android app hands other sites to the browser by itself)
  for (const a of document.querySelectorAll?.("a.ext") ?? []) externalLink(a);
  for (const b of $("nav").children) b.addEventListener?.("click", () => onNav(b.dataset.screen));
  $("rows").addEventListener?.("scroll", onRowsScroll, { passive: true });
  // Box screen: filters, sorting, the card overlay
  setupBoxTools();
  // the search: the × inside the field (shown when there is text) empties it
  const onSearch = () => {
    boxView.filters.text = $("box-search").value;
    $("box-search-clear").hidden = !$("box-search").value;
    refreshBox();
  };
  $("box-search").addEventListener("input", onSearch);
  $("box-search-clear").addEventListener("click", () => { $("box-search").value = ""; onSearch(); $("box-search").focus?.(); });
  $("box-sort").addEventListener("click", () => { sheetAnchor = $("box-sort"); openSortSheet(); });
  $("box-filter").addEventListener("click", () => { sheetAnchor = $("box-filter"); openFilterSheet(); });
  $("box-clear").addEventListener("click", clearFilters);
  $("sheet").addEventListener("click", (e) => { if (e.target === $("sheet")) closeSheet(); }); // the backdrop
  atlasSetup({ t: () => i18n.t, lang: () => i18n.lang, snap: () => lastSnap, generation: () => lastSnap?.game?.generation ?? 3, rules: () => lastSnap?.game?.rules,
    icons, onScreen: () => screen === "atlas", show: () => { showScreen("atlas"); render(); }, isDesk, closeSheet, pushBack: pushBackEntry, place: placeOverlay, updateModal,
    openSheet: (content, anchor) => { sheetAnchor = anchor; $("sheet-body").replaceChildren(...[content].flat()); openSheet(); } });
  // a Pokemon's name, wherever it is written: its species (and not what the card or the row around it does)
  document.addEventListener?.("click", (e) => {
    const name = e.target?.closest?.("[data-species]");
    // (the desktop's lists: a click on a row, its name too, picks it)
    if (!name || e.defaultPrevented || (isDesk() && name.closest(".box-row"))) return;
    e.stopPropagation();
    openSpecies(Number(name.dataset.species));
  }, true);
  $("sheet-panel").addEventListener("pointerdown", onSheetDown);
  $("sheet-panel").addEventListener("pointermove", onSheetMove);
  $("sheet-panel").addEventListener("pointerup", onSheetUp);
  $("sheet-panel").addEventListener("pointercancel", onSheetUp);
  $("overlay-track").addEventListener("scroll", onOverlayScroll, { passive: true });
  $("overlay").addEventListener("pointerdown", onDragStart);
  $("overlay").addEventListener("pointermove", onDragMove);
  $("overlay").addEventListener("pointerup", onDragEnd);
  $("overlay").addEventListener("pointercancel", onDragEnd);
  // Chrome/Android WebView: a quick drag starts a scroll "fling" in the
  // browser even where nothing can scroll (touch-action), and the first tap
  // during that fling (about a second) only stops it: no click. Measured on
  // the phone after closing a card or a sheet with a swipe. Our own drags
  // tell the browser the gesture is ours, so no fling starts.
  // (the card: vertical drags are ours, sideways ones scroll the cards; the
  // sheet: everything is ours, scrolling included, except its slider)
  $("overlay").addEventListener("touchmove", (e) => {
    const p = e.touches?.[0];
    const down = drag.mode === "down" || (drag.mode == null && drag.id != null && p
      && p.clientY - drag.y0 > Math.abs(p.clientX - drag.x0));
    if (down && e.cancelable) e.preventDefault();
  }, { passive: false });
  $("sheet-panel").addEventListener("touchmove", (e) => {
    if (e.cancelable && !e.target?.closest?.("input")) e.preventDefault();
  }, { passive: false });
  globalThis.addEventListener?.("resize", placeOverlay);
  // the back button: the entry is already gone; the sheet first, then the card
  // (a species' card can lie over a Pokemon's: that one stays while the history says it is still open)
  globalThis.addEventListener?.("popstate", (e) => {
    if (!$("sheet").hidden) closeSheet();
    else if (!atlasPopState(e?.state) && !e?.state?.livelevelsCard) closeBoxCard();
  });
  globalThis.addEventListener?.("keydown", (e) => {
    if (e.key === "Escape" && !$("pair-panel").hidden) { closePair(); return; }
    if (e.key === "Escape" && !$("scanner").hidden) { closeScanner(); return; }
    if (e.key === "Escape" && !$("sheet").hidden) { closeSheet(); return; }
    if (e.key === "Escape" && !$("more-menu").hidden) { closeMore(); return; }
    if (e.key === "Escape" && atlasBack()) return;
    if (atlasOpen()) { if (e.key === "ArrowRight" || e.key === "ArrowLeft") atlasStep(e.key === "ArrowRight" ? 1 : -1); return; }
    if (isDesk() && (e.key === "ArrowDown" || e.key === "ArrowUp") && $("sheet").hidden && !e.target?.closest?.("input, select, textarea")) {
      const d = e.key === "ArrowDown" ? 1 : -1;
      if (screen === "party" || screen === "battle") { deskStep(d); updateDesk(); e.preventDefault(); return; }
      if (screen === "box" || screen === "daycare") { deskMoveEntry(d); e.preventDefault(); return; }
      if (screen === "atlas") { atlasMove(d); e.preventDefault(); return; }
    }
    if (e.key === "Escape" && screen === "daycare" && !isDesk()) { showPage("box"); return; }
    if ($("overlay").hidden) return;
    if (e.key === "Escape" && screen === "games" && viewKey) { showScreen("party"); render(); return; }
    if (e.key === "Escape") closeBoxCard();
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const k = boxView.index + (e.key === "ArrowRight" ? 1 : -1);
      if (k >= 0 && k < cardList().length) { boxView.index = k; fillOverlay(false); showSlide($("overlay-track"), k, true); }
    }
  });
  applyDesk();
  setupRail();
  deskSetup({ onPick: updateDesk });
  deskMQ?.addEventListener?.("change", () => { applyDesk(); fillBattleChart(); closeBoxCard(false); closeSheet(false); render(); });
  showScreen("party");
  $("settings-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if ($("settings-apply").classList.contains("busy")) return; // already connecting
    const port = Number($("port").value);
    // (in the app an empty address is allowed here: no host set, the connect panel)
    const pc = appMode && !$("host").value.trim() && port >= 1 && port <= 65535 ? { host: "", port }
      : readAddress($("host").value, port);
    $("settings-error").hidden = !!pc;
    if (!pc) { $("settings-error").textContent = i18n.t("connect.badAddress"); return; }
    connectAsked = true;
    settings = { ...settings, host: pc.host, port: pc.port, ...(onPC ? { backend: $("backend").value } : {}) };
    $("host").value = $("connect-host").value = hostShown();
    $("port").value = $("connect-port").value = pc.port;
    await saveSettings(settings);
    start();
  });
  if (appMode) setupApp();
  $("more-btn").addEventListener("click", () => { if ($("more-menu").hidden) openMore(); else closeMore(); });
  $("more-back").addEventListener("click", closeMore);
  for (const b of $("more-menu").children) b.addEventListener("click", () => onMore(b.dataset.more));
  for (const b of $("page-dots").children) b.addEventListener("click", () => showPage(b.dataset.page));
  setupPageSwipe();
  data.dropOldKeys();
  data.games().then(() => render());
  start();
}

// Android app: pairing links (livelevels://connect?…, from the camera app or any
// link) open the app and set the PC; back from the background → reconnect
// at once (Android may have closed the connection meanwhile).
function setupApp() {
  const app = plugin("App");
  if (!app) return;
  const onLink = (url) => {
    const pc = parsePairLink(url);
    if (pc) { closeScanner(); usePc(pc); }
  };
  app.getLaunchUrl?.().then((r) => { if (r?.url) onLink(r.url); }).catch?.(() => {});
  app.addListener?.("appUrlOpen", (e) => onLink(e.url));
  app.addListener?.("resume", () => { if (connState !== "open") openConnection(); });
  // the hardware back button: closes the scanner, the sheet or the card
  // (no history entries in the app, see pushBackEntry), else leaves the app
  app.addListener?.("backButton", ({ canGoBack }) => {
    if (!$("scanner").hidden) closeScanner();
    else if (!$("sheet").hidden) closeSheet();
    else if (!$("more-menu").hidden) closeMore();
    else if (atlasBack()) { /* a species' card, or its popup: one step back */ }
    else if (!$("overlay").hidden) closeBoxCard();
    else if (closeOpenDrawers()) { /* a party bar was open: closed */ }
    else if (screen === "games" && viewKey) { showScreen("party"); render(); }
    else if (screen === "daycare") showPage("box");
    else if (canGoBack) history.back();
    // before leaving the app, the Party screen (from the PC, Settings, Battle…; not from the
    // Games page when no game is viewed yet: nothing to show there): a second press leaves
    else if (screen !== "party" && !(screen === "games" && !viewKey)) { showScreen("party"); render(); }
    else app.exitApp?.();
  });
}

main();
