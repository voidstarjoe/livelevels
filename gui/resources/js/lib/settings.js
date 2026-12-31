// GUI settings (port, language, drawer side), persisted with Neutralino.storage when running
// in Neutralino, otherwise with localStorage (useful when opening the page in a
// normal browser during development).

const KEY = "settings";
// drawerSide: the Party screen's drawer (list of icons) on the "left" or "right" edge.
// host: the PC running the backend ("": this computer; the phone app has none until it is told).
// backend: on a computer, where the data come from: "retroarch" (the app starts its backend by itself,
// lib/bridge.js), "mgba" or "other" (started by the user).
// keepAwake: phone app, keep the screen on while connected (in the foreground only).
// animations: "best" (smooth, heavier) or "normal" (lighter, for slower phones; styles.css)
// (only on phones: a computer always has "best", main.js onPC).
// baseStats: a "Base" row in the cards' stats table. battleChart: the chart your Pokemon's cards
// show first on the Battle screen (singles), a state of the tap's cycle (main.js): 0 the IVs, 1 the
// EVs, 2 damage taken + the EVs, 3 damage taken + the IVs
// (the desktop has no strip with them: 2 and 3 are the same there). wildChart: the same for a wild
// Pokemon's card there: 0 the IVs, 2 damage taken
// radarCenter: the verdict in the middle of the IV radar: "percent" (how many of its species it beats), "grade" or "both"
// moveCategory: the moves' Cat column, per generation ({ 5: false }): only what the user chose, see showCategory
export const DEFAULTS = { port: 8642, lang: "en", drawerSide: "left", host: "", backend: "retroarch", keepAwake: true, animations: "best",
  baseStats: false, battleChart: 0, wildChart: 0, radarCenter: "percent", moveCategory: {} };

// The moves' category (physical or special): each move's own from Gen 4 on, so shown there; before,
// the type says it, so hidden. Unless the user chose otherwise for that generation.
export const showCategory = (settings, generation) => settings.moveCategory?.[generation] ?? (generation ?? 3) >= 4;

// True inside the Neutralino app. neutralino.js also loads in a normal browser
// (`mise run gui-web`), but only the app injects the NL_* globals.
export function inNeutralino() {
  return typeof Neutralino !== "undefined" && typeof NL_PORT !== "undefined";
}
// True inside the Android app (Capacitor injects its bridge into the page).
export function inApp() {
  return globalThis.Capacitor?.isNativePlatform?.() === true;
}
const hasNeutralino = () => inNeutralino() && Neutralino.storage;

export async function loadSettings() {
  try {
    const raw = hasNeutralino()
      ? await Neutralino.storage.getData(KEY)
      : localStorage.getItem("livelevels." + KEY);
    const saved = raw ? JSON.parse(raw) : null;
    // (settings from before there was a choice: they were for the mGBA script)
    return { ...DEFAULTS, ...(saved && !saved.backend ? { backend: "mgba" } : {}), ...saved };
  } catch {
    return { ...DEFAULTS }; // no data yet
  }
}

export async function saveSettings(s) {
  const raw = JSON.stringify(s);
  if (hasNeutralino()) await Neutralino.storage.setData(KEY, raw);
  else localStorage.setItem("livelevels." + KEY, raw);
}
