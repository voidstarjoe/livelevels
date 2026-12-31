// Small texts, through i18n.
import { STAT_KEYS, STAT_LABELS } from "./mechanics.js";

// "+1 Spe, +2 Atk" / none
export function evYieldText(evYield, t) {
  const parts = STAT_KEYS.filter((k) => evYield[k] > 0).map((k) => `+${evYield[k]} ${STAT_LABELS[k]}`);
  return parts.length ? parts.join(", ") : t("yield.none");
}

// A count kept short (the Day Care's steps): 999, then 1.0K … 999.9K, 1.0M …
// One decimal, cut (not rounded): never more than the real count.
export function shortCount(n) {
  if (n < 1000) return String(n);
  if (n < 1e6) return (Math.floor(n / 100) / 10).toFixed(1) + "K";
  return (Math.floor(n / 1e5) / 10).toFixed(1) + "M";
}
