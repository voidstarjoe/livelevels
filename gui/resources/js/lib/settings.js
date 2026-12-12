// GUI settings (port, language), persisted with Neutralino.storage when running
// in Neutralino, otherwise with localStorage (useful when opening the page in a
// normal browser during development).

const KEY = "settings";
export const DEFAULTS = { port: 8642, lang: "en" };

// True inside the Neutralino app. neutralino.js also loads in a normal browser
// (`mise run gui-web`), but only the app injects the NL_* globals.
export function inNeutralino() {
  return typeof Neutralino !== "undefined" && typeof NL_PORT !== "undefined";
}
const hasNeutralino = () => inNeutralino() && Neutralino.storage;

export async function loadSettings() {
  try {
    const raw = hasNeutralino()
      ? await Neutralino.storage.getData(KEY)
      : localStorage.getItem("ivev." + KEY);
    return { ...DEFAULTS, ...(raw ? JSON.parse(raw) : {}) };
  } catch {
    return { ...DEFAULTS }; // no data yet
  }
}

export async function saveSettings(s) {
  const raw = JSON.stringify(s);
  if (hasNeutralino()) await Neutralino.storage.setData(KEY, raw);
  else localStorage.setItem("ivev." + KEY, raw);
}
