// Connection to an livelevels backend: Server-Sent Events on http://<host>:<port>/events.
// EventSource reconnects by itself; we only report the state.
//   onState(state): "connecting" | "open" | "retrying"
//   onSnapshot(snapshot object)

// The backend runs on the PC with mGBA. The Neutralino app runs there too
// (127.0.0.1); a page served over the network (`mise run gui-lan`, opened on a
// phone) finds it on the host it was loaded from; the phone app is told the
// PC's address (`host`: settings, typed or from the pairing QR code).
export function backendBase(port, loc = globalThis.location, app = false, host = "") {
  if (host) return `http://${host}:${port}`;
  host = !app && loc?.protocol?.startsWith("http") && loc.hostname ? loc.hostname : "127.0.0.1";
  return `http://${host}:${port}`;
}

export function connect(port, { onState, onSnapshot, base = backendBase(port) }) {
  const url = `${base}/events`;
  onState("connecting");
  const es = new EventSource(url);
  es.onopen = () => onState("open");
  es.onerror = () => onState(es.readyState === EventSource.CLOSED ? "closed" : "retrying");
  es.addEventListener("snapshot", (ev) => {
    try {
      onSnapshot(JSON.parse(ev.data));
    } catch (e) {
      console.error("bad snapshot", e);
    }
  });
  return { url, close: () => es.close() };
}
