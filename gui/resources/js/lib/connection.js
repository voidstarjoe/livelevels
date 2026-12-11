// Connection to an ivev backend: Server-Sent Events on http://127.0.0.1:<port>/events.
// EventSource reconnects by itself; we only report the state.
//   onState(state): "connecting" | "open" | "retrying"
//   onSnapshot(snapshot object)

export function connect(port, { onState, onSnapshot }) {
  const url = `http://127.0.0.1:${port}/events`;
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
