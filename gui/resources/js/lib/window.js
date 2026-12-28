// The desktop app's window at its very first start: half the screen wide, all its height (the
// tablet layout), centered. Later starts: Neutralino itself opens it as it was left.
const KEY = "window-sized";
const DESK_MIN = 910; // (a little over the desktop layout's 900: a small screen's half would be the phone's)
const TITLE_BAR = 40; // (the size asked is the page's: the title bar comes on top)

// screen: { availWidth, availHeight, availLeft, availTop } → { width, height, x, y }
export function firstWindow({ availWidth, availHeight, availLeft = 0, availTop = 0 }) {
  const width = Math.min(availWidth, Math.max(DESK_MIN, Math.round(availWidth / 2)));
  return { width, height: Math.max(400, availHeight - TITLE_BAR), x: availLeft + Math.round((availWidth - width) / 2), y: availTop };
}

// neu: Neutralino. Anything already stored = not the first start (an older version's window stays as it is)
export async function sizeFirstWindow(neu, win = globalThis) {
  try {
    if ((await neu.storage.getKeys().catch(() => [])).length) return false; // (no folder yet: an error)
    await neu.storage.setData(KEY, "1");
    if (!win.screen?.availWidth) return false;
    const w = firstWindow(win.screen);
    const place = async (k) => {
      await neu.window.setSize({ width: Math.round(w.width * k), height: Math.round(w.height * k) });
      await neu.window.move(Math.round(w.x * k), Math.round(w.y * k));
    };
    await place(1);
    // (a scaled screen where sizes are in real pixels: the window came out smaller by the scale)
    await new Promise((r) => setTimeout(r, 150));
    const k = win.devicePixelRatio ?? 1;
    if (k > 1 && win.innerWidth < w.width * 0.95) await place(k);
    return true;
  } catch { return false; } // (never in the way of the app's start)
}
