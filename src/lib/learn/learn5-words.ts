// learn5 stage b in plain words, for Sources > Research and the Best buys view. Read from the results file of
// scripts/learn5.mjs only (src/lib/learn/learn5-results.ts); no figure is typed here. Null results: "not yet run".

import { tiesNote } from "./learn8-words.ts";

export type Learn5Line = { id: string; title: string; verdict: string; said: string };
const num = (x: number | null | undefined, d = 2) => (x == null ? "–" : Number(x.toFixed(d)) === 0 ? (0).toFixed(d) : x.toFixed(d));
const pc = (x: number | null | undefined, d = 2) => (x == null ? "–" : `${num(x * 100, d)}%`);

export const LEARN5_IDS = {
  refit: "2026-12-20-learn5-wl-refit-repaired-history",
  promotion: "2026-12-20-learn5-wl-promotion-rule",
  recal: "2026-12-20-learn5-chance-recalibration-history",
  formula: "2026-12-20-learn5-best-buy-formula",
} as const;

/** The four lines, each with its register id and the verdict its own pass rule gives. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function learn5Lines(r: Record<string, any> | null): Learn5Line[] {
  if (!r || r.smoke) {
    const nyr = (id: string, title: string) => ({ id, title, verdict: "not yet run", said: "Written down in advance; not yet run." });
    return [
      nyr(LEARN5_IDS.refit, "The stock model refitted on the split-repaired prices"),
      nyr(LEARN5_IDS.promotion, "Whether the refit replaces the champion"),
      nyr(LEARN5_IDS.recal, "A recalibration of the chance the Signal card shows"),
      nyr(LEARN5_IDS.formula, "One combined best-buy formula"),
    ];
  }
  const ref = r.refit.horizons as Array<Record<string, any>>;
  const refitSaid = ref.map((h) => `${h.h} sessions, held out ${h.report.from} to ${h.report.to}: AUC ${num(h.report.auc, 3)} (champion ${num(h.champion.report.auc, 3)}), top minus bottom tenth ${pc(h.report.spreadAfterCosts?.mean)} after costs (t ${num(h.report.spreadAfterCosts?.t, 1)}); on ${Number(h.headToHead.rows).toLocaleString("en-US")} shared rows its log loss is ${h.headToHead.gain > 0 ? "lower" : "not lower"} than the champion's (t ${num(h.headToHead.t, 1)})`).join("; ");
  const anyPass = ref.some((h) => h.passes);
  const promo = r.promotion.cells as Array<Record<string, any>>;
  const promoted = promo.filter((c) => c.promoted);
  const rec = r.recalibration.horizons as Array<Record<string, any>>;
  const f = r.formula as Record<string, any>;
  const fh = (f.horizons ?? []) as Array<Record<string, any>>;
  return [
    { id: LEARN5_IDS.refit, title: "The stock model refitted on the split-repaired prices", verdict: ref.every((h) => h.passes) ? "passed on survivors" : anyPass ? "passed in part" : "did not pass", said: `${r.data.clean.stocks.toLocaleString("en-US")} stocks, ${Number(r.data.clean.rows).toLocaleString("en-US")} stock-dates. ${refitSaid}.` },
    { id: LEARN5_IDS.promotion, title: "Whether the refit replaces the champion", verdict: promoted.length ? `promoted at ${promoted.map((c) => c.h).join(" and ")} sessions, not live` : "champion kept", said: promo.map((c) => `${c.h} sessions: ${c.why}`).join("; ") + "." },
    { id: LEARN5_IDS.recal, title: "A recalibration of the chance the Signal card shows", verdict: r.recalibration.shipped ? "passed; shipped" : rec.some((x) => x.passes) ? "passed in part; not shipped" : "did not pass; the chance stays as it is", said: rec.map((x) => `${x.h} sessions: Brier ${num(x.brierShown, 4)} as shown, ${num(x.brierRecal, 4)} recalibrated (t ${num(x.t, 1)}); calibration gap ${pc(x.eceShown, 1)} shown, ${pc(x.eceRecal, 1)} recalibrated`).join("; ") + "." },
    { id: LEARN5_IDS.formula, title: "One combined best-buy formula", verdict: formulaVerdict(f, fh), said: `Weights chosen on ${f.selection.dates} earlier dates (BUY strength ${f.weights?.wS ?? "–"}, insider buying ${f.weights?.wI ?? "–"}); held out ${f.report.from ?? "–"} to ${f.report.to ?? "–"}, ${f.report.dates} dates: ${fh.map((x) => `${x.h} sessions ${pc(x.mean)} against SPY after costs (t ${num(x.t, 1)}; random picks from the same BUYs ${pc(x.placebo?.mean)}${x.void ? ", which voids it" : ""})`).join("; ")}.` },
  ];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function formulaVerdict(f: Record<string, any>, fh: Array<Record<string, any>>): string {
  const passed = fh.filter((x) => x.passes).map((x) => x.h);
  const not = fh.filter((x) => !x.passes).map((x) => x.h);
  if (f.verdict === "too few to tell" || f.verdict === "void") return f.verdict;
  if (!passed.length) return "did not pass; Best buys stays ranked by evidence alone";
  return `passed on the held-out years at ${passed.join(" and ")} sessions${not.length ? `, not at ${not.join(" and ")}` : ""} (today's listings only); ${f.forwardStarts ? "tested forward, not yet proven" : "no forward record"}`;
}

/** The Best buys view's one line on the formula: never an order from it unless its held-out backtest passed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function bestBuysFormulaNote(r: Record<string, any> | null, ties: Record<string, any> | null = null): string {
  if (!r || r.smoke) return "A combined best-buy formula is registered and not yet run; this list is ranked by evidence alone.";
  // signals1: the pass was at 20 sessions only (not at 60), on today's listings; say so where it is shown.
  if (r.formula?.forwardStarts) return "A combined best-buy formula passed its held-out test at 20 sessions (not at 60, and on today's listings only) and is now tested forward, not yet proven; this list is still ranked by evidence alone until its forward record passes (challenger 2026-12-21-signals1-best-buys-formula-challenger)." + (ties ? ` ${tiesNote(ties)}` : "");
  return `The combined best-buy formula did not pass its held-out test (${r.formula?.verdict ?? "no result"}), so this list stays ranked by evidence alone.`;
}

/** The descriptive robustness check (2026-12-20-learn5-formula-robustness), or null before its file is in. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function robustLine(r: Record<string, any> | null): Learn5Line | null {
  if (!r || r.smoke) return null;
  const hs = (r.formula?.horizons ?? []) as Array<Record<string, any>>;
  return {
    id: "2026-12-20-learn5-formula-robustness", title: "Check: do a few extreme moves drive these results", verdict: "described only, changes no verdict",
    said: `In the held-out years, ${Number(r.labels20.above100).toLocaleString("en-US")} of ${Number(r.labels20.rows).toLocaleString("en-US")} stock-dates in the repaired prices beat SPY by over 100% in 20 sessions (the largest by ${Math.round(r.labels20.max * 100).toLocaleString("en-US")}%, a price error the repair left in), and that is what sank the refit's spread. With each name capped to -90%..+100% the formula's 20-session result holds up and its 60-session one stays short of the bar: ${hs.map((h) => `${h.h} sessions ${pc(h.capped.mean)} (t ${num(h.capped.t, 1)}), without its best date ${pc(h.withoutBestDate.mean)} (t ${num(h.withoutBestDate.t, 1)})`).join("; ")}.`,
  };
}
