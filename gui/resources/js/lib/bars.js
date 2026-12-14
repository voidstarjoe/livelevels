// HP/EXP bars moving to a new value, more or less like the game's. Pure:
// the keyframes (fill width in %, HP color) of the move from one position
// to another, played by main.js with the Web Animations API.
// Positions: HP = pixels / 48 (0..1, the game's bar); EXP = level + the
// fraction of the level done (a level up passes 100% and starts again at 0%).

// the HP colors (same as .hp-green/.hp-yellow/.hp-red in styles.css)
export const HP_COLORS = { green: "#58d080", yellow: "#e8c830", red: "#f85838" };
const HP_FULL_MS = 1000;  // a whole HP bar
const EXP_LEVEL_MS = 1200; // a whole EXP bar
const MIN_MS = 250, EXP_MAX_MS = 3000;

// the game's color for a bar position (pixels > 24 green, > 9 yellow, else red)
function hpColor(pos) {
  const px = Math.round(pos * 48);
  return px > 24 ? HP_COLORS.green : px > 9 ? HP_COLORS.yellow : HP_COLORS.red;
}
const pct = (f) => `${(f * 100).toFixed(2)}%`;

// → { frames, duration } or null (no move)
export function barAnimation(kind, from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) return null;
  return kind === "hp" ? hpFrames(from, to) : kind === "exp" ? expFrames(from, to) : null;
}

// HP: one straight move; the color changes where the bar crosses 24.5 and
// 9.5 pixels (two keyframes at the same offset: a sharp change)
function hpFrames(from, to) {
  const dist = Math.abs(to - from);
  const at = (pos) => Math.abs(pos - from) / dist; // offset of a position
  const cuts = [24.5 / 48, 9.5 / 48].filter((c) => (c - from) * (c - to) < 0).sort((a, b) => at(a) - at(b));
  const frames = [{ offset: 0, width: pct(from), backgroundColor: hpColor(from) }];
  for (const c of cuts) {
    const before = hpColor(from + (c - from) * 0.999), after = hpColor(c + (to - c) * 0.001);
    frames.push({ offset: at(c), width: pct(c), backgroundColor: before },
      { offset: at(c), width: pct(c), backgroundColor: after });
  }
  frames.push({ offset: 1, width: pct(to), backgroundColor: hpColor(to) });
  return { frames, duration: Math.max(MIN_MS, dist * HP_FULL_MS) };
}

// EXP: only upwards (a lower value just shows); each level up fills the bar
// to 100% and starts again from 0%
function expFrames(from, to) {
  if (to < from) return null;
  const dist = to - from;
  const frames = [{ offset: 0, width: pct(from - Math.floor(from)) }];
  for (let level = Math.floor(from) + 1; level <= to; level++) {
    const offset = (level - from) / dist;
    frames.push({ offset, width: "100%" });
    if (level < to) frames.push({ offset, width: "0%" });
  }
  if (frames.at(-1).offset < 1) frames.push({ offset: 1, width: pct(to - Math.floor(to)) });
  return { frames, duration: Math.min(EXP_MAX_MS, Math.max(MIN_MS, dist * EXP_LEVEL_MS)) };
}
