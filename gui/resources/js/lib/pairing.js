// Pairing the phone app with a PC (docs/dev/README.md, "Pairing"): the link in
// the backend's QR code, `livelevels://connect?host=<ip>&port=<port>`, and the
// address typed by hand. Pure functions, no DOM.

// A host name or an IPv4 address: letters, digits, dots, hyphens (no scheme,
// no port, no path).
const HOST = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
export const validHost = (h) => typeof h === "string" && HOST.test(h);
export const validPort = (p) => Number.isInteger(p) && p >= 1 && p <= 65535;

// The QR's text → { host, port }, or null if it is not a livelevels pairing link.
// Extra parameters are ignored (more may come, e.g. a token).
export function parsePairLink(text) {
  const m = /^livelevels:\/\/connect\?(.*)$/i.exec(String(text ?? "").trim());
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const host = q.get("host"), port = Number(q.get("port"));
  return validHost(host) && validPort(port) ? { host, port } : null;
}

// What the user typed in the address field: "192.168.1.20", "192.168.1.20:8642",
// "http://192.168.1.20:8642/" all work; the port typed in the address wins over
// `port`. → { host, port } or null.
export function parseAddress(text, port) {
  let s = String(text ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const m = /^(.*):(\d+)$/.exec(s);
  if (m) { s = m[1]; port = Number(m[2]); }
  return validHost(s) && validPort(port) ? { host: s, port } : null;
}
