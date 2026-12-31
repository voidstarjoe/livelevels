// Preview: a fake backend (contract v2) for screenshots, from the dumped files.
// Query: nobattle, trainer, down (backend unreachable), slowbox (the PC never
// arrives), screen=<nav name>, openrow=<n> (open a Box row), filter (sections=<i,j> opens some) / sort (the sheets), search=<text>, drawer (open the party drawer), right (drawer on the right). games (seeds two more kept games, opens the Games page after the index is written; del=<n> then taps a bin). hpdrop (a second snapshot 1.5 s later: less HP, a level up). flip (turns the cards to their back). bopen (opens your Pokemon's card from the Battle screen). analysis (opens the Analysis).
// noemu: the backend answers, RetroArch doesn't. backend=<retroarch|mgba|other>: the one chosen in
// Settings. pair (with screen=settings): the pairing panel open.
// app: as the Android app (a fake Capacitor; with a fresh profile no PC is set,
// so the "Connect to the PC" panel shows). items, double: see below. hang: the
// backend never answers nor fails; with press, Connect is pressed after the
// startup wait (its spinner).
(() => {
  const q = new URLSearchParams(location.search);
  if (q.has("app")) window.Capacitor = { isNativePlatform: () => true, Plugins: {} };
  // host=<address>: the app's PC already set (with down: unreachable)
  if (q.has("host")) localStorage.setItem("livelevels.settings", JSON.stringify({ host: q.get("host") }));
  if (q.has("backend")) localStorage.setItem("livelevels.settings", JSON.stringify({ backend: q.get("backend") }));
  if (q.has("pair")) setTimeout(() => document.getElementById("pair-open").click(), 1500);
  const realFetch = window.fetch.bind(window);
  let icons = null;
  const json = (body) => ({ ok: true, status: 200, json: async () => body });
  window.fetch = async (url, o) => {
    const u = String(url);
    if (q.has("down") && u.startsWith("http://")) throw new TypeError("down");
    if (u.endsWith("/pair")) return { ok: true, status: 200, text: async () => (await realFetch("/pair.html")).text() };
    if (u.endsWith("/catalog")) return realFetch("/catalog.json");
    const bx = u.match(/\/box\/(\d+)$/);
    if (bx) {
      if (q.has("slowbox")) await new Promise((r) => setTimeout(r, 60000));
      const box = (await (await realFetch("/boxes.json")).json())[Number(bx[1])];
      if (q.has("items") && box?.mons?.[0]) box.mons[0].heldItemId = 200;
      if (q.has("eevee")) for (const m of box?.mons?.slice(0, 2) ?? []) Object.assign(m, { speciesId: 133, abilitySlot: 0 });
      return json(box);
    }
    const m = u.match(/\/icon\/([\w-]+)$/);
    if (m) {
      icons ??= await (await realFetch("/icons.json")).json();
      return icons[m[1]] ? json(icons[m[1]]) : { ok: false, status: 404 };
    }
    return realFetch(url, o);
  };
  window.EventSource = class {
    static CLOSED = 2;
    constructor() {
      this.readyState = 0; this.h = {};
      if (q.has("hang")) { // never answers, never fails (a connection in progress)
        if (q.has("press")) setTimeout(() => document.getElementById("connect-form")?.requestSubmit(), 2400);
        return;
      }
      if (!q.has("down")) setTimeout(() => this.go(), 50);
      else {
        setTimeout(() => this.onerror?.(), 300); // unreachable: an error, then retrying
        const scr = q.get("screen"); // (no snapshot to wait for: after the startup wait)
        if (scr) setTimeout(() => document.querySelector(`#nav [data-screen="${scr}"], #page-dots [data-page="${scr}"], #more-menu [data-more="${scr}"]`)?.click(), 2300);
      }
    }
    addEventListener(e, f) { this.h[e] = f; }
    close() {}
    async go() {
      const snap = await (await realFetch("/snap.json")).json();
      if (q.has("nobattle")) snap.battle = null;
      // eevee: the party's first Pokemon as an Eevee
      if (q.has("eevee")) Object.assign(snap.party[0], { speciesId: 133, abilitySlot: 0, nickname: "EEVEE" });
      if (q.has("noemu")) Object.assign(snap, { status: { state: "no-game", message: null, reason: "no-emulator" }, game: {}, save: null, party: [], battle: null, boxes: null });
      // status=<psn|par|slp|brn|frz>: every party Pokemon (and yours on the field) has it
      if (q.has("status")) for (const m of [...snap.party, ...(snap.battle?.active ?? []).filter((a) => a.side === "player")]) m.status = q.get("status");
      // daycare: the party's first two Pokemon left at the Day Cares (Route 5, Four Island)
      if (q.has("daycare")) snap.daycare = [0, 1].map((i) => ({ place: i ? "fourIsland" : "route5",
        mons: [{ ...snap.party[i], stats: undefined, hp: undefined, status: undefined, slot: 1, steps: i ? 208 : 23456, levelLeft: snap.party[i].level - 1 }] }));
      if (q.has("items")) for (const [i, item] of [[0, 13], [2, 200]]) if (snap.party[i]) snap.party[i].heldItemId = item;
      if (q.has("pending") && snap.battle) snap.battle = { ...snap.battle, pending: true, active: [] };
      if (q.has("trainer") && snap.battle) snap.battle = { ...snap.battle, kind: "trainer",
        trainer: { id: 414, classId: 84, className: "LEADER", name: "BROCK" } };
      // a double battle: each Pokemon on the field also at position + 2 (the next party slot)
      if (q.has("double") && snap.battle) snap.battle = { ...snap.battle, double: true,
        active: [...snap.battle.active, ...snap.battle.active.map((a) => ({ ...a, position: a.position + 2, slot: a.slot + 1, moves: undefined }))] };
      this.readyState = 1; this.onopen?.();
      const hpIdx = Number(q.get("hpdrop")) || 0; // which party Pokemon (hpdrop=N)
      if (q.has("hpdrop")) { // starts full (party and field)
        snap.party[hpIdx].hp.current = snap.party[hpIdx].hp.max;
        for (const a of snap.battle?.active ?? []) if (a.side === "player" && a.slot === snap.party[hpIdx].slot) a.hp.current = a.hp.max;
      }
      this.h.snapshot?.({ data: JSON.stringify({ ...snap, seq: 1 }) });
      // hpdrop: 1.5 s later the first party Pokemon loses most of its HP and gains a level and a half of EXP
      if (q.has("hpdrop")) setTimeout(() => {
        const s2 = structuredClone(snap), m = s2.party[hpIdx];
        m.hp.current = Math.max(1, Math.round(m.hp.max * 0.15));
        for (const a of s2.battle?.active ?? []) if (a.side === "player" && a.slot === m.slot) a.hp.current = m.hp.current;
        const need = m.exp.nextLevel - m.exp.levelStart;
        m.level += 1; m.exp.levelStart = m.exp.nextLevel; m.exp.nextLevel += need; m.exp.total = m.exp.levelStart + need / 2;
        this.h.snapshot?.({ data: JSON.stringify({ ...s2, seq: 2 }) });
      }, 1500);
      // goto=N: at 1.7 s the party carousel jumps to card N (a swipe right after a change)
      if (q.has("goto")) setTimeout(() => { const tr = document.querySelector("#party .carousel");
        tr.scrollTo({ left: tr.clientWidth * Number(q.get("goto")), behavior: "instant" }); }, 1700);
      if (q.has("games")) setTimeout(() => document.querySelector('#more-menu [data-more="games"]')?.click(), 2600);
      // del=<n> (with games): the bin of the n-th row with one (0-based) is tapped: the confirmation
      if (q.has("del")) setTimeout(() => document.querySelectorAll("#games .game-delete")[Number(q.get("del")) || 0]?.click(), 2800);
      const scr = q.get("screen");
      if (scr) setTimeout(() => document.querySelector(`#nav [data-screen="${scr}"], #page-dots [data-page="${scr}"], #more-menu [data-more="${scr}"]`)?.click(), 100);
      // page=daycare (with screen=box): the PC section's other page, by a swipe left
      if (q.get("page") === "daycare") setTimeout(() => { const e = document.getElementById("screen-box");
        e.dispatchEvent(new PointerEvent("pointerdown", { clientX: 300, clientY: 300 }));
        e.dispatchEvent(new PointerEvent("pointerup", { clientX: 100, clientY: 300 })); }, 300);
      // the first Day Care card (dcopen=<n>: the n-th row's)
      if (q.has("dcopen")) setTimeout(() => document.querySelectorAll("#daycare .box-row")[Number(q.get("dcopen")) || 0]?.click(), 700);
      // drawer: opens the first party bar on screen (drawer=<n>: the n-th, e.g. on the Battle screen 0 = the opponent's, 1 = yours)
      if (q.has("drawer")) setTimeout(() => [...document.querySelectorAll(".drawer-tab")].filter((b) => b.offsetParent)[Number(q.get("drawer")) || 0]?.click(), 500);
      if (q.has("right")) { const s = document.getElementById("drawer-side"); s.value = "right"; s.dispatchEvent(new Event("change")); }
      // evs: the first IV radar on screen swapped for the EV histogram (a tap)
      if (q.has("evs")) setTimeout(() => [...document.querySelectorAll(".radar-wrap.swap")].find((w) => w.offsetParent)?.click(), Number(q.get("evs")) || 700);
      // bscroll=<half>:<n> (Battle screen): that half's track (0 = the opponent's, 1 = yours) moved to its n-th card
      if (q.has("bscroll")) setTimeout(() => { const [h, n] = q.get("bscroll").split(":").map(Number);
        const t = document.querySelectorAll("#battle .btrack")[h], c = t?.children[n];
        if (c) t.scrollTo({ left: c.offsetLeft - t.children[0].offsetLeft, behavior: "auto" }); }, 600);
      if (q.has("openrow")) setTimeout(() => document.querySelectorAll(".box-row")[Number(q.get("openrow")) || 0]?.click(), 500);
      if (q.has("search")) setTimeout(() => { const i = document.getElementById("box-search");
        i.value = q.get("search"); i.dispatchEvent(new Event("input")); }, 500);
      if (q.has("filter")) setTimeout(() => {
        document.getElementById("box-filter")?.click();
        // sections=<i,j>: open those Filter sections (0-based)
        for (const i of (q.get("sections") ?? "").split(",").filter(Boolean)) {
          document.querySelectorAll("#sheet-body .sec-head")[Number(i)]?.click();
        }
      }, 500);
      if (q.has("sort")) setTimeout(() => document.getElementById("box-sort")?.click(), 500);
      // analysis (opens the Analysis of the visible cards)
      if (q.has("analysis")) setTimeout(() => [...document.querySelectorAll(".an-header")].find((b) => b.offsetParent)?.click(), 800);
      // bopen (the Battle screen: tap your Pokemon's card → its full card on Party)
      if (q.has("bopen")) setTimeout(() => [...document.querySelectorAll("#battle .bcard, #battle .btile")].at(q.get("bopen") === "foe" ? 0 : -1)?.click(), 600);
      // flip (turn the cards to their back; flip=<ms> later than the default 1 s)
      if (q.get("anim") === "normal") document.documentElement.classList.add("anim-normal"); // (Settings → Animations)
      if (q.has("flip")) setTimeout(() => {
        // (flipn=<i>: the i-th visible arrow, else the first)
        const btn = [...document.querySelectorAll(".flip-btn")].filter((b) => b.offsetParent)[Number(q.get("flipn")) || 0];
        btn?.click();
        // redraw: a changed snapshot 100 ms into the turn (the cards are drawn again)
        if (q.has("redraw")) setTimeout(() => {
          const s2 = structuredClone(snap); s2.party[0].hp.current = Math.max(1, s2.party[0].hp.current - 1);
          this.h.snapshot?.({ data: JSON.stringify({ ...s2, seq: 3 }) });
        }, 100);
        // fliptrace: the turning parts' computed transform during the turn
        if (q.has("fliptrace")) {
          let card = btn?.closest(".card, .btile"); const log = [];
          const sample = (ms) => {
            // (a redraw replaces the card: follow the new one)
            if (!card?.isConnected) card = [...document.querySelectorAll(".flip-btn")].find((x) => x.offsetParent)?.closest(".card, .btile");
            const front = card?.querySelector(".viz, .stages"), back = card?.querySelector(".card-back, .bc-back, .bt-back");
            log.push(`${ms}ms ${card?.isConnected ? "" : "?"} front ${getComputedStyle(front).transform} back ${getComputedStyle(back).transform}`);
          };
          for (const ms of [0, 60, 150, 300, 600]) setTimeout(() => sample(ms), ms);
          setTimeout(() => { const pre = document.createElement("pre");
            pre.style.cssText = "position:fixed;left:0;top:20%;z-index:99;background:#000;color:#0f0;font-size:10px;white-space:pre-wrap;margin:0";
            pre.textContent = card?.className + "\n" + log.join("\n"); document.body.append(pre); }, 700);
        }
      }, Number(q.get("flip")) || 1000);
    }
  };
})();

// games: two more kept games in the page's IndexedDB (before the page reads its index)
if (new URLSearchParams(location.search).has("games")) {
  const r = indexedDB.open("livelevels", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = async () => {
    const snap = await (await fetch("/snap.json")).json();
    const day = 86400000;
    const entry = (id, name, ago, n) => ({ key: "frlgplus_" + id, family: "frlgplus", saveId: id, name: snap.game.name,
      playerName: name, trainerId: 4242, romId: snap.game.romId, boxCount: 14, seenAt: Date.now() - ago });
    r.result.transaction("kv", "readwrite").objectStore("kv").put(
      [entry("0000aaaa", "RED", 3 * day, 3), entry("0000bbbb", "LEAF", 40 * day, 6)], "games");
  };
}

// measure: a box with the page's sizes (overflow checks)
// cardbottoms: each visible card's bottom vs its row's visible bottom (cut cards)
if (new URLSearchParams(location.search).has("cardbottoms")) setTimeout(() => {
  const out = [];
  for (const c of document.querySelectorAll(".card")) {
    const b = c.getBoundingClientRect();
    if (!b.width || b.left < 0 || b.left >= innerWidth) continue;
    let clip = c.parentElement;
    while (clip && getComputedStyle(clip).overflowY === "visible") clip = clip.parentElement;
    const cb = clip?.getBoundingClientRect();
    out.push(`${c.querySelector(".card-head")?.textContent.slice(0, 10)} top ${b.top.toFixed(2)} bottom ${b.bottom.toFixed(2)} h ${b.height.toFixed(2)} | clip ${clip?.className} ${cb?.top.toFixed(2)}-${cb?.bottom.toFixed(2)} sh ${clip?.scrollHeight} ch ${clip?.clientHeight}`);
  }
  for (const car of document.querySelectorAll(".rows .carousel, #party .carousel")) {
    if (car.scrollHeight <= car.clientHeight) continue;
    const cb = car.getBoundingClientRect(), lim = cb.top + car.clientHeight + 1;
    for (const e of car.querySelectorAll("*")) {
      const r = e.getBoundingClientRect();
      if (r.width && r.bottom - car.scrollTop > lim - (cb.top - car.getBoundingClientRect().top)) {
        if (r.bottom > cb.top + car.clientHeight + 1) out.push(`over: ${e.tagName}.${e.className?.baseVal ?? e.className} bottom ${r.bottom.toFixed(1)} > ${(cb.top + car.clientHeight).toFixed(1)}`);
      }
    }
  }
  const box = document.createElement("pre");
  box.style.cssText = "position:fixed;left:0;top:30%;z-index:99;background:#000;color:#0f0;font-size:11px;margin:0;padding:4px;white-space:pre-wrap";
  box.textContent = out.join("\n");
  document.body.append(box);
}, 3000);
if (new URLSearchParams(location.search).has("measure")) setTimeout(() => {
  const d = document.documentElement, r = (id) => { const b = document.getElementById(id)?.getBoundingClientRect(); return b ? `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}` : "-"; };
  const box = document.createElement("pre");
  box.style.cssText = "position:fixed;left:0;top:40%;z-index:99;background:#000;color:#0f0;font-size:11px;margin:0;padding:4px";
  box.textContent = `inner ${innerWidth}x${innerHeight} scroll ${d.scrollWidth}x${d.scrollHeight}\nvv ${visualViewport.width}x${visualViewport.height} s${visualViewport.scale}\nnav ${r("nav")}\ntopbar ${r("topbar")}\nfilter ${r("box-filter")}`;
  document.body.append(box);
}, 3200);
