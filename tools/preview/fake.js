// Preview: a fake backend (contract v2) for screenshots, from the dumped files.
// Query: nobattle, trainer, down (backend unreachable), slowbox (the PC never
// arrives), screen=<nav name>, openrow=<n> (open a Box row), filter (sections=<i,j> opens some) / sort (the sheets), search=<text>, drawer (open the party drawer), right (drawer on the right).
(() => {
  const q = new URLSearchParams(location.search);
  const realFetch = window.fetch.bind(window);
  let icons = null;
  const json = (body) => ({ ok: true, status: 200, json: async () => body });
  window.fetch = async (url, o) => {
    const u = String(url);
    if (q.has("down") && u.startsWith("http://")) throw new TypeError("down");
    if (u.endsWith("/catalog")) return realFetch("/catalog.json");
    const bx = u.match(/\/box\/(\d+)$/);
    if (bx) {
      if (q.has("slowbox")) await new Promise((r) => setTimeout(r, 60000));
      return json((await (await realFetch("/boxes.json")).json())[Number(bx[1])]);
    }
    const m = u.match(/\/icon\/(\w+)$/);
    if (m) {
      icons ??= await (await realFetch("/icons.json")).json();
      return icons[m[1]] ? json(icons[m[1]]) : { ok: false, status: 404 };
    }
    return realFetch(url, o);
  };
  window.EventSource = class {
    static CLOSED = 2;
    constructor() { this.readyState = 0; this.h = {}; if (!q.has("down")) setTimeout(() => this.go(), 50); }
    addEventListener(e, f) { this.h[e] = f; }
    close() {}
    async go() {
      const snap = await (await realFetch("/snap.json")).json();
      if (q.has("nobattle")) snap.battle = null;
      if (q.has("pending") && snap.battle) snap.battle = { ...snap.battle, pending: true, active: [] };
      if (q.has("trainer") && snap.battle) snap.battle = { ...snap.battle, kind: "trainer",
        trainer: { id: 414, classId: 84, className: "LEADER", name: "BROCK" } };
      this.readyState = 1; this.onopen?.();
      this.h.snapshot?.({ data: JSON.stringify({ ...snap, seq: 1 }) });
      const scr = q.get("screen");
      if (scr) setTimeout(() => document.querySelector(`#nav [data-screen="${scr}"]`)?.click(), 100);
      if (q.has("drawer")) setTimeout(() => document.querySelector(".drawer:not([hidden]) .drawer-tab")?.click(), 500);
      if (q.has("right")) document.documentElement.classList.add("drawer-right");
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
    }
  };
})();
