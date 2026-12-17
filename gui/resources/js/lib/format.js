// Texts for the analysis and the small per-Pokemon facts, through i18n.
// The analysis lines are checked against gui/tests/fixtures/analysis-golden.json.
import { STAT_KEYS, STAT_LABELS } from "./mechanics.js";

// a weight (0-3, fractional) as a word: unused, minor, key, main
const IMPORTANCE = (w) => (w >= 2.5 ? 3 : w >= 1.5 ? 2 : w >= 0.5 ? 1 : 0);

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
  const others = a.others?.length ? a.others.map((o) => `${o.name} ${o.tier}`).join(", ") : null;
  const n = a.nature;
  let nature = n.neutralNature
    ? t("an.nature.none", { name: n.name, verdict: verdictWord(t, n.verdict) })
    : t("an.nature", { name: n.name, up: STAT_LABELS[n.up], upImp: t("imp." + IMPORTANCE(n.upWeight)),
      down: STAT_LABELS[n.down], downImp: t("imp." + IMPORTANCE(n.downWeight)), verdict: verdictWord(t, n.verdict) });
  if (n.verdict !== "ideal" && n.best.length) nature = t("an.nature.best", { text: nature, list: n.best.join(", ") });

  const list = (xs) => (xs.length ? xs.map((x) => `${STAT_LABELS[x.stat]} ${x.iv}`).join(", ") : t("an.none"));
  const hp = a.hiddenPower;
  let usefulness = hp.usefulness === "notUseful"
    ? t("an.hp.notUseful", { stat: STAT_LABELS[hp.attacksWith] })
    : t("an.hp." + hp.usefulness);
  if (hp.usefulness === "strong" || hp.usefulness === "decent" || hp.usefulness === "weak") {
    usefulness += t(hp.stab ? "an.hp.stab" : "an.hp.coverage");
  }
  // the EV plan, short: the two stats getting the full amount, and where the rest goes
  const [first, second, rest] = a.evs.order;
  const evText = t(rest ? "an.evs.rest" : "an.evs", { a: STAT_LABELS[first], b: STAT_LABELS[second], rest: rest ? STAT_LABELS[rest] : "" });

  return [
    { header: true, text: t("an.header", { as, role: t("role." + a.role) }) },
    { label: t("an.l.nature"), text: nature },
    { label: t("an.l.ivs"), text: t("an.ivs", { good: list(a.ivs.good), poor: list(a.ivs.poor), wasted: list(a.ivs.wasted) }) },
    { label: t("an.l.hidpow"), text: t("an.hp", { type: typeNames[hp.typeId] ?? `#${hp.typeId}`, power: hp.power,
      category: t("cat." + (hp.special ? "special" : "physical")), stat: STAT_LABELS[hp.usesStat], usefulness }) },
    { label: t("an.l.verdict"), tier: a.verdict.tier, text: t("an.verdict", { tier: a.verdict.tier, ivTier: a.verdict.ivTier,
      verdict: verdictWord(t, a.verdict.natureVerdict) }) },
    others ? { label: t("an.l.others"), text: others } : null,
    { label: t("an.l.evs"), text: evText },
  ].filter(Boolean);
}

// The same lines as plain text, laid out like the old mGBA panes (the reference tests, explain.mjs)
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
