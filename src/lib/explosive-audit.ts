// Reading the stored audit and volatility re-score (register 2026-12-13-explosive4-audit-and-volatility-rescore;
// written by scripts/explosive-audit.mjs into explosive-audit-results.ts). Pure. Descriptive, published either way;
// nothing is shown when the re-run did not reproduce the stored history result.
export const AUDIT_ID = "2026-12-13-explosive4-audit-and-volatility-rescore";

export type AuditResult = {
  reproduces: boolean;
  audit: { rows: number; big: number; splitLikeInFeatureWindow: number; splitLikeInLabelWindow: number; bigWithSplitLikeInLabelWindow: number; rowsUsingEarningsDate: number; symbolsInCache: number; symbolsWithBars: number; symbolsEndingEarly: number };
  rescore: {
    within: { model: number | null; vol: number | null };
    relative: { rows: number; hits: number; model: number | null; vol: number | null };
    top: { model10: { dates: number; rate: number | null }; vol10: { dates: number; rate: number | null }; model50: { dates: number; rate: number | null }; vol50: { dates: number; rate: number | null }; all: number | null };
    shared10: number | null;
    wording: string | null;
  };
};

const hund = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)} in 100`);
const n = (x: number) => x.toLocaleString("en-US");

/** The plain lines for the page, or null when there is nothing to show (not run, or the re-run did not reproduce). */
export function auditLines(a: AuditResult | null | undefined): { volatility: string; topTen: string; relative: string; audit: string } | null {
  if (!a || !a.reproduces || !a.rescore.wording) return null;
  const r = a.rescore;
  const t = r.top;
  return {
    volatility: `Compared only with stocks that were swinging about as much, the model still ranked big movers ahead of the rest with an AUC of ${r.within.model?.toFixed(2) ?? "–"} (0.5 is a coin toss; recent swings alone, ${r.within.vol?.toFixed(2) ?? "–"}): ${r.wording}.`,
    topTen: `On the same history, the model's 10 highest chances a date moved 25% ${hund(t.model10.rate)} times, the 10 most volatile stocks ${hund(t.vol10.rate)} (50s: ${hund(t.model50.rate)} and ${hund(t.vol50.rate)}; every stock ${hund(t.all)}; ${n(t.model10.dates)} dates). The two top-10 lists shared ${r.shared10?.toFixed(1) ?? "–"} names a date.`,
    relative: `Judged on a move of twice each stock's own usual size instead of a flat 25%, the model's AUC was ${r.relative.model?.toFixed(2) ?? "–"} and recent swings alone ${r.relative.vol?.toFixed(2) ?? "–"} (${n(r.relative.hits)} such moves in ${n(r.relative.rows)} rows; 0.5 is a coin toss)${r.relative.model != null && r.relative.model < 0.55 ? ": it does little to pick out the stocks about to move more than their own usual" : ""}.`,
    audit: `Audit of the history test's ${n(a.audit.rows)} rows: ${n(a.audit.splitLikeInLabelWindow)} had a split-like day (a close 5 times the one before, or a fifth of it) inside the 10 days judged, ${n(a.audit.bigWithSplitLikeInLabelWindow)} of them counted as big moves (of ${n(a.audit.big)}); ${n(a.audit.splitLikeInFeatureWindow)} had one in the 140 days read. ${n(a.audit.rowsUsingEarningsDate)} rows used an earnings date; the history cannot say whether each date was known at the time. ${n(a.audit.symbolsWithBars)} of ${n(a.audit.symbolsInCache)} cached stocks had usable bars, ${n(a.audit.symbolsEndingEarly)} stop before the end; companies that failed before the data was gathered are missing and cannot be counted.`,
  };
}

// ------------------------------------------------------------------ the contraction ablation
// Register 2026-12-13-explosive4-contraction-ablation (written before scripts/explosive-contraction.mjs; its result in
// explosive-contraction-results.ts). Its display rule: unless the three tight-range inputs HELP, Today's 10 stops
// giving them as a reason and the method fold says why. explosive4's own list and reasons are not changed.
export const CONTRACTION_ID = "2026-12-13-explosive4-contraction-ablation";

export type ContractionResult = {
  reproduces: boolean;
  verdict: string;
  judged: { rows: number; dates: number; big: number };
  full: { auc: number | null; brier: number | null };
  ablated: { auc: number | null; brier: number | null };
  brierGain: { mean: number | null; t: number | null; firstHalf: number | null; secondHalf: number | null; datesPositive: number };
};

/**
 * The reason words of the three tight-range inputs (explosive4 STOCK_FEATURE_WORDS for atrRatio, bbPct and nr7, both
 * directions). Kept as literals so this file stays free of the model's code; a test checks they match.
 */
export const CONTRACTION_REASONS: readonly string[] = [
  "Daily ranges widening fast", "Daily ranges squeezed tight",
  "Bands wide open", "Bands at their narrowest in months",
  "Narrowest range of the last 7 days", "Normal range today",
];

/** True when the registered ablation ran, reproduced, and did not find that the inputs help. */
export function dropContraction(c: ContractionResult | null | undefined): boolean {
  return !!c && c.reproduces && c.verdict !== "helps" && c.verdict !== "void" && c.verdict !== "too few to tell";
}

/** A row's reasons with the tight-range ones removed when the ablation says they add nothing. */
export function reasonsShown(reasons: readonly string[], c: ContractionResult | null | undefined): string[] {
  if (!dropContraction(c)) return reasons.slice();
  const drop = new Set(CONTRACTION_REASONS);
  return reasons.filter((r) => !drop.has(r));
}

/** The method fold's line, or null when the ablation has not run or did not reproduce. */
export function contractionLine(c: ContractionResult | null | undefined): string | null {
  if (!c || !c.reproduces) return null;
  const g = c.brierGain;
  const f = (x: number | null, d = 6) => (x == null ? "–" : x.toFixed(d));
  const head =
    c.verdict === "helps" ? "Tight trading ranges before a move: removing them made the model measurably worse, so they stay among the reasons."
    : c.verdict === "hurts" ? "Tight trading ranges before a move: the model did better without them, so they are not given as a reason here."
    : c.verdict === "too few to tell" ? "Tight trading ranges before a move: too few dates to tell whether they help."
    : "Tight trading ranges before a move: removing them changed nothing measurable, so they are not given as a reason here.";
  return `${head} Same history test with and without the three tight-range inputs (${n(c.judged.rows)} rows, ${n(c.judged.dates)} dates, ${n(c.judged.big)} big moves): AUC ${c.full.auc?.toFixed(4) ?? "–"} with, ${c.ablated.auc?.toFixed(4) ?? "–"} without; miss score ${f(c.full.brier)} with, ${f(c.ablated.brier)} without (per-date gain ${f(g.mean)}, t ${g.t?.toFixed(2) ?? "–"}; ${g.firstHalf != null && g.secondHalf != null && g.firstHalf * g.secondHalf < 0 ? "the two halves of the dates disagree" : "both halves agree"}). Register ${CONTRACTION_ID}.`;
}
