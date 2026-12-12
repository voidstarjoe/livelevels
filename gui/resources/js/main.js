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
// Analysis sections: closed at start; opening/closing one does it on every card
// (also the ones swiped to later). Toggled in place so the CSS animation runs.
let analysisOpen = false;
function toggleAnalysis() {
  analysisOpen = !analysisOpen;
  for (const a of document.querySelectorAll(".analysis")) {
    a.classList.toggle("open", analysisOpen);
    a.querySelector(".an-header")?.setAttribute("aria-expanded", String(analysisOpen));
  }
}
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

function section(id, title, ...content) {
  const s = $(id);
  s.replaceChildren(el("h2", {}, title), ...content);
  s.hidden = false;
}

function render() {
  const { t } = i18n;
  showConn();
  const snap = lastSnap;
  const ids = ["battle", "party", "opponent", "box"];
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
    for (const id of ["battle", "party", "opponent", "box"]) $(id).hidden = true;
  } else {
    const party = snap.party ?? [], foes = snap.opponent?.party ?? [];
    const pokerusNote = party.some((m) => m.pokerus?.daysLeft > 0);
    const b = battleSummary(snap);
    const active = b && !b.pending ? snap.battle.active : [];
    const activeOf = (side, slot) => active.find((a) => a.side === side && a.slot === slot) ?? null;
    const game = `${snap.game?.code}/${snap.game?.profile}`;
    const iconFor = (id) => icons.get(game, id);
    const fold = { analysisOpen, onToggleAnalysis: toggleAnalysis };
    const trainer = snap.battle?.kind === "trainer"; // a trainer's Pokemon: no IV radar, no analysis
    // side + position index: on wide screens CSS puts the i-th card of each side on the same rows
    const sideCard = (side, i, card) => { card.className += " " + side; card.style.setProperty?.("--i", i); return card; };

    // out of battle the party card fills the screen's height (styles.css: .fill)
    $("screen-party").className = "screen" + (active.length ? "" : " fill");
    if (active.length) {
      const title = [t("section.battle"), t("battle." + b.kind), b.double ? t("battle.double") : null].filter(Boolean).join(" · ");
      // one grid for both sides (titles + cards as direct children), so the
      // cards' sections line up across the two columns (subgrid)
      const items = ["player", "opponent"].flatMap((side) => [
        el("h3", { class: `side-title ${side}` }, t(side === "player" ? "side.yours" : "side.foe")),
        ...active.filter((a) => a.side === side).map((a, i) => {
          const mon = (side === "player" ? party : foes).find((m) => m.slot === a.slot);
          const rival = b.double ? null : active.find((x) => x.side !== side) ?? null;
          return mon ? sideCard(side, i, monCard(mon, `#${a.slot}`, { snap, t, own: side === "player", battle: a,
            rival, trainer, pokerusNote, icons: iconFor, ...fold })) : null;
        })]);
      section("battle", title, el("div", { class: "battle-grid" }, items));
    } else $("battle").hidden = true;

    const bench = party.filter((m) => !activeOf("player", m.slot));
    cardSection("party", t(active.length ? "section.partyBench" : "section.party"),
      (bench.length ? bench.map((m) => monCard(m, "#" + m.slot, { snap, t, own: true, pokerusNote, icons: iconFor, ...fold })) : [el("p", { class: "muted" }, t("empty"))]));

    // the opponent's other Pokemon, only during a battle (no "last battle" box)
    const foeBench = active.length ? foes.filter((m) => !activeOf("opponent", m.slot)) : [];
    if (foeBench.length) {
      section("opponent", t("section.opponentBench"), ...foeBench.map((m) => monCard(m, "#" + m.slot, { snap, t, own: false, trainer, pokerusNote, icons: iconFor, ...fold })));
    } else $("opponent").hidden = true;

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
