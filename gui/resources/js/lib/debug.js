// DEBUG (temporary): URL query options to force the GUI's empty/default
// states in a normal browser (`mise run gui-web`), e.g.
// http://127.0.0.1:8650/?app&fresh. Without options nothing changes.
//   app          as the Android app (the PC address, the connect panel)
//   host=<addr>  the app's PC for this load (not saved; default: none set)
//   fresh        nothing kept on this device (no games, no catalog: memory only)
//   down         the backend never answers (unreachable)
//   hang         the backend neither answers nor fails (a connection in progress)
//   press        Connect is pressed after the startup wait (with hang: its spinner)
//   wait         the startup wait never ends (the startup spinner stays)
//   status=<s>   the live snapshot says: no-game | unsupported | error | replay | incompatible
//   party=empty  an empty party (a new game, before the starter)
//   invalid      the second party slot fails the checksum
//   pending      a battle that is starting (the field not known yet)
//   emptypc      every PC box empty
//   nocatalog    the ROM's data can't be fetched (with fresh: none kept either)
const q = new URLSearchParams(globalThis.location?.search ?? "");

export const debug = {
  app: q.has("app"),
  host: q.get("host") ?? "",
  fresh: q.has("fresh"),
  down: q.has("down"),
  hang: q.has("hang"),
  press: q.has("press"),
  wait: q.has("wait"),
  emptyPc: q.has("emptypc"),
  noCatalog: q.has("nocatalog"),
  // the live snapshot as the options want it
  snapshot(snap) {
    if (!snap) return snap;
    let s = snap;
    const status = q.get("status");
    if (status === "incompatible") s = { ...s, v: 99 };
    else if (status) {
      const message = { unsupported: "AGB-AXVE (Pokemon Ruby)", error: "attempt to index a nil value" }[status] ?? null;
      s = { ...s, status: { state: status, message } };
      if (status === "no-game") s = { ...s, game: { code: null }, party: undefined, save: null, boxes: null, battle: null };
    }
    if (q.get("party") === "empty") s = { ...s, party: [] };
    if (q.has("invalid") && s.party?.length > 1) s = { ...s, party: s.party.map((m, i) => (i === 1 ? { slot: m.slot, invalid: true } : m)) };
    if (q.has("pending")) s = { ...s, battle: { kind: "wild", double: false, pending: true, active: [], trainer: null } };
    return s;
  },
};
