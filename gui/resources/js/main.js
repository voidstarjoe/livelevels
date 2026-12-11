// ivev GUI, first version: connects to the backend and shows the received data
// in plain tables. Page structure and visuals come later.
import { createI18n, translatePage, LANGUAGES } from "./lib/i18n.js";
import { isCompatible, monSummary, battleSummary, CONTRACT_VERSION } from "./lib/model.js";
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

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v; else e.setAttribute(k, v);
  }
  for (const c of children) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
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

function monTable(snap, mons, { level = true } = {}) {
  const { t } = i18n;
  if (!mons?.length) return el("p", { class: "muted" }, t("empty"));
  const head = el("tr", {}, el("th", { class: "num" }, t("col.slot")), el("th", {}, t("col.name")),
    el("th", {}, t("col.species")), ...(level ? [el("th", { class: "num" }, t("col.level"))] : []),
    el("th", { class: "num" }, t("col.hp")), el("th", { class: "num" }, t("col.ivTotal")),
    el("th", { class: "num" }, t("col.evTotal")));
  const rows = mons.map((m) => {
    const s = monSummary(snap, m);
    if (s.invalid) return el("tr", {}, el("td", { class: "num" }, s.slot), el("td", { colspan: 6 }, t("mon.invalid")));
    return el("tr", {}, el("td", { class: "num" }, s.slot), el("td", {}, s.nickname), el("td", {}, s.species),
      ...(level ? [el("td", { class: "num" }, s.level ?? "")] : []),
      el("td", { class: "num" }, s.hp ? `${s.hp.current}/${s.hp.max}` : ""),
      el("td", { class: "num" }, s.ivTotal), el("td", { class: "num" }, s.evTotal));
  });
  return el("table", {}, el("thead", {}, head), el("tbody", {}, ...rows));
}

function section(id, title, content) {
  const s = $(id);
  s.replaceChildren(el("h2", {}, title), content);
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
    const b = battleSummary(snap);
    if (b) {
      const title = [t("section.battle"), t("battle." + b.kind), b.double ? t("battle.double") : null,
        b.pending ? t("battle.pending") : null].filter(Boolean).join(" · ");
      const rows = b.active.map((a) => el("tr", {}, el("td", {}, t("side." + a.side)), el("td", {}, a.nickname),
        el("td", {}, a.species), el("td", { class: "num" }, `${a.hp.current}/${a.hp.max}`),
        el("td", {}, Object.entries(a.stages).filter(([, v]) => v !== 0).map(([k, v]) => `${k} ${v > 0 ? "+" : ""}${v}`).join(", ") || "-")));
      section("battle", title, el("table", {}, el("tbody", {}, ...rows)));
    } else $("battle").hidden = true;
    section("party", t("section.party"), monTable(snap, snap.party));
    section("opponent", t(snap.opponent?.lastBattle ? "section.lastBattle" : "section.opponent"),
      monTable(snap, snap.opponent?.party));
    if (snap.box) section("box", t("section.box", { n: snap.box.index + 1 }), monTable(snap, snap.box.mons));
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
