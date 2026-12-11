// ivev GUI: connects to the backend and shows every Pokemon with the same
// information as the mGBA panes (cards from view.js). Page structure and
// visuals come later.
import { createI18n, translatePage, LANGUAGES } from "./lib/i18n.js";
import { isCompatible, battleSummary, CONTRACT_VERSION } from "./lib/model.js";
import { el, monCard, boxTable } from "./view.js";
import { loadSettings, saveSettings } from "./lib/settings.js";
import { connect } from "./lib/connection.js";

const $ = (id) => document.getElementById(id);
let i18n, settings, connection, lastSnap = null, connState = "connecting";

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

function section(id, title, ...content) {
  const s = $(id);
  s.replaceChildren(el("h2", {}, title), ...content);
  s.hidden = false;
}

function render() {
  const { t } = i18n;
  showConn();
  const snap = lastSnap;
  const ids = ["battle", "party", "opponent", "box", "raw"];
  if (!snap || !isCompatible(snap)) {
    for (const id of ids) $(id).hidden = true;
    $("status").hidden = true;
    $("hint").hidden = false;
    return;
  }
  $("hint").hidden = true;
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

    if (active.length) {
      const title = [t("section.battle"), t("battle." + b.kind), b.double ? t("battle.double") : null].filter(Boolean).join(" · ");
      const cards = ["player", "opponent"].map((side) => el("div", { class: "side" },
        active.filter((a) => a.side === side).map((a) => {
          const mon = (side === "player" ? party : foes).find((m) => m.slot === a.slot);
          return mon ? monCard(mon, `${t(side === "player" ? "side.yours" : "side.foe")} #${a.slot}`,
            { snap, t, own: side === "player", battle: a, pokerusNote }) : null;
        })));
      section("battle", title, el("div", { class: "battle-grid" }, cards));
    } else $("battle").hidden = true;

    const bench = party.filter((m) => !activeOf("player", m.slot));
    section("party", t(active.length ? "section.partyBench" : "section.party"),
      ...(bench.length ? bench.map((m) => monCard(m, "#" + m.slot, { snap, t, own: true, pokerusNote })) : [el("p", { class: "muted" }, t("empty"))]));

    const foeBench = foes.filter((m) => !activeOf("opponent", m.slot));
    if (foeBench.length) {
      const title = active.length ? "section.opponentBench" : snap.opponent?.lastBattle ? "section.lastBattle" : "section.opponent";
      section("opponent", t(title), ...foeBench.map((m) => monCard(m, "#" + m.slot, { snap, t, own: false, pokerusNote })));
    } else $("opponent").hidden = true;

    if (snap.box) section("box", t("section.box", { n: snap.box.index + 1 }), boxTable(snap, snap.box.mons, t));
    else $("box").hidden = true;
  }
  $("raw").hidden = false;
  $("raw-json").textContent = JSON.stringify(snap, null, 2);
}

function start() {
  connection?.close();
  lastSnap = null;
  connection = connect(settings.port, {
    onState: (s) => { connState = s; render(); },
    onSnapshot: (snap) => { lastSnap = snap; render(); },
  });
}

async function main() {
  if (typeof Neutralino !== "undefined") {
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
