// Desktop app (Neutralino): starts and stops the RetroArch backend shipped beside the app
// (backends/retroarch). `-child`: it stops by itself when the app ends, however it ends
// (its standard input closes). In a browser nothing is started (`mise run retroarch`).
import { inNeutralino } from "./settings.js";

const PORT_BUSY = 3; // its exit code (main.go)
const START_MS = 3000, ANSWER_MS = 1000;

// "" = the default host: this computer
export const isLocalHost = (host) => ["", "127.0.0.1", "localhost"].includes(host ?? "");

export function bridgeCommand(folder, port, windows) {
  const args = ` -child -port ${Number(port)}`;
  if (windows) return `"${folder}/livelevels-retroarch.exe"${args}`.replace(/\//g, "\\");
  // (exec: no shell left between the app and the program)
  return `exec '${`${folder}/livelevels-retroarch`.replace(/'/g, "'\\''")}'${args}`;
}

// Somebody serves the port: any answer will do (a backend without a game says 503)
async function answers(port) {
  try {
    await fetch(`http://127.0.0.1:${port}/snapshot`, { signal: AbortSignal.timeout(ANSWER_MS) });
    return true;
  } catch { return false; }
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// ensure(port): the backend runs on that port, or somebody else already answers there (e.g. the
// mGBA script: used as it is); ensure(null): ours is stopped. Calls are done one after another.
// error(): null | "busy" | "failed", why the last start didn't work.
export function createBridge() {
  let proc = null; // { id, port, gone }
  let error = null, queue = Promise.resolve();
  if (inNeutralino()) Neutralino.events.on("spawnedProcess", ({ detail }) => {
    if (detail.id !== proc?.id || detail.action !== "exit") return;
    if (!proc.stopping) error = detail.data === PORT_BUSY ? "busy" : "failed";
    proc.gone();
    proc = null;
  });
  async function stop() {
    if (!proc) return;
    const { id, ended } = proc;
    proc.stopping = true;
    try { await Neutralino.os.updateSpawnedProcess(id, "stdInEnd"); } catch { /* already gone */ }
    await Promise.race([ended, pause(START_MS)]);
    if (proc?.id === id) proc = null;
  }
  async function run(port) {
    if (proc && proc.port === port) return;
    await stop();
    error = null;
    if (port == null || await answers(port)) return;
    try {
      const p = await Neutralino.os.spawnProcess(bridgeCommand(NL_PATH, port, NL_OS === "Windows"));
      let gone;
      const ended = new Promise((r) => { gone = r; });
      proc = { id: p.id, port, gone, ended };
    } catch (e) {
      console.warn("bridge", e);
      error = "failed";
      return;
    }
    for (const end = Date.now() + START_MS; proc && Date.now() < end && !(await answers(port));) await pause(50);
  }
  return {
    ensure: (port) => (inNeutralino() ? (queue = queue.then(() => run(port)).catch((e) => console.warn("bridge", e))) : Promise.resolve()),
    error: () => error,
  };
}
