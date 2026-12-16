// Texts for the analysis and the small per-Pokemon facts, through i18n.
// With the English dictionary the analysis lines are identical to the ones of
// ivev/panes.lua (checked by gui/tests/parity.test.js).
import { STAT_KEYS, STAT_LABELS } from "./mechanics.js";

const IMPORTANCE = (w) => Math.min(w, 3);

// Judgement words are marked in the texts as [[kind:text]] (kind = best |
// good | warn | bad), in the dictionaries or here, so the colors don't depend on the
// language. The view turns them into colored spans; plain() drops the marks.
const MARK = /\[\[(best|good|warn|bad):([^\]]*)\]\]/g;
const mark = (kind, text) => (kind ? `[[${kind}:${text}]]` : text);
const VERDICT_KIND = { ideal: "best", good: "good", neutral: null, poor: "warn", harmful: "bad" };
const verdictWord = (t, v) => mark(VERDICT_KIND[v], t("verdict." + v));

export function plain(text) { return text.replace(MARK, "$2"); }

// [{ text, kind }] pieces of a marked text (kind null = plain)
export function markedParts(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(MARK)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index), kind: null });
    out.push({ text: m[2], kind: m[1] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), kind: null });
  return out;
}

// [{ label, text }] for the "Analysis" block (texts with [[kind:...]] marks);
// null if there is no analysis
export function analysisLines(a, t, typeNames) {
  if (!a) return null;
  const as = a.branched ? t("an.branched", { name: a.finalName }) : a.finalName;
  const n = a.nature;
  let nature = n.neutralNature
    ? t("an.nature.none", { name: n.name, verdict: verdictWord(t, n.verdict) })
    : t("an.nature", { name: n.name, up: STAT_LABELS[n.up], upImp: t("imp." + IMPORTANCE(n.upWeight)),
      down: STAT_LABELS[n.down], downImp: t("imp." + IMPORTANCE(n.downWeight)), verdict: verdictWord(t, n.verdict) });
  if (n.verdict !== "ideal" && n.best.length) nature = t("an.nature.best", { text: nature, list: n.best.join(", ") });

  const list = (xs) => (xs.length ? xs.map((x) => `${STAT_LABELS[x.stat]} ${x.iv}`).join(", ") : t("an.none"));
  const hp = a.hiddenPower;
  const usefulness = hp.usefulness === "notUseful"
    ? t("an.hp.notUseful", { stat: STAT_LABELS[hp.attacksWith] })
    : t("an.hp." + hp.usefulness);
  const step = a.verdict.step > 0 ? `+${a.verdict.step}` : a.verdict.step < 0 ? String(a.verdict.step) : "+0";

  return [
    { header: true, text: t("an.header", { as, role: t("role." + a.role) }) },
    { label: t("an.l.nature"), text: nature },
    { label: t("an.l.ivs"), text: t("an.ivs", { good: list(a.ivs.good), poor: list(a.ivs.poor), wasted: list(a.ivs.wasted) }) },
    { label: t("an.l.hidpow"), text: t("an.hp", { type: typeNames[hp.typeId] ?? `#${hp.typeId}`, power: hp.power,
      category: t("cat." + (hp.special ? "special" : "physical")), stat: STAT_LABELS[hp.usesStat], usefulness }) },
    { label: t("an.l.verdict"), tier: a.verdict.tier, text: t("an.verdict", { tier: a.verdict.tier, ivTier: a.verdict.ivTier,
      verdict: verdictWord(t, a.verdict.natureVerdict), step }) },
    { label: t("an.l.evs"), text: t("an.evs", { evs: t("evs." + a.role) }) },
  ];
}

// The same lines as plain text, laid out like the mGBA panes (for parity tests)
export function analysisPlain(lines) {
  return lines.map((l) => (l.header ? plain(l.text) : `${l.label.padEnd(9)}${plain(l.text)}`));
}

// "+1 Spe, +2 Atk" / none
export function evYieldText(evYield, t) {
  const parts = STAT_KEYS.filter((k) => evYield[k] > 0).map((k) => `+${evYield[k]} ${STAT_LABELS[k]}`);
  return parts.length ? parts.join(", ") : t("an.none");
}

// A count kept short (the Day Care's steps): 999, then 1.0K … 999.9K, 1.0M …
// One decimal, cut (not rounded): never more than the real count.
export function shortCount(n) {
  if (n < 1000) return String(n);
  if (n < 1e6) return (Math.floor(n / 100) / 10).toFixed(1) + "K";
  return (Math.floor(n / 1e5) / 10).toFixed(1) + "M";
}
