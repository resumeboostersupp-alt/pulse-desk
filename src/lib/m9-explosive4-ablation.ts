// models9 H8 (register 2026-12-14-m9-explosive4-earnings-short-ablation; result in m9-explosive4-ablation-results.ts,
// Actions run 49266351961). Its display rule: the Today's 10 method fold gets one line per input set; unless the
// short-selling inputs HELP, Today's 10 stops giving them as a reason (as the contraction ablation did for tight
// ranges); EARN HELPS adds that part of the history skill rests on earnings dates whose known-since time the history
// cannot check. explosive4's own list, chance, record and verdict are not changed.
import type { M9Explosive4Ablation } from "./m9-explosive4-ablation-results.ts";

export const M9_ABLATION_ID = "2026-12-14-m9-explosive4-earnings-short-ablation";

/**
 * The reason words of the five short-selling inputs (explosive4 STOCK_FEATURE_WORDS for shortVolRise, shortVolMissing,
 * dtcRank, siChange and siMissing, both directions). Literals so this file stays free of the model's code; a test
 * checks they match.
 */
export const SHORT_REASONS: readonly string[] = [
  "Short sellers more active this week", "Short sellers less active this week",
  "No FINRA short-volume rows", "Short volume read",
  "Among the most heavily shorted by days to cover", "Lightly shorted",
  "Shorts held rose since the last report", "Shorts held fell since the last report",
  "No earlier FINRA report to compare", "Earlier report read",
];

const settled = (v: string) => v !== "void" && v !== "too few to tell";

/** True when the run reproduced and did not find that the short-selling inputs help. */
export function dropShort(r: M9Explosive4Ablation | null | undefined): boolean {
  return !!r && r.reproduces && settled(r.sets.short.verdict) && r.sets.short.verdict !== "helps";
}

/** A row's reasons with the short-selling ones removed when the ablation says they add nothing. */
export function reasonsWithoutShort(reasons: readonly string[], r: M9Explosive4Ablation | null | undefined): string[] {
  if (!dropShort(r)) return reasons.slice();
  const drop = new Set(SHORT_REASONS);
  return reasons.filter((x) => !drop.has(x));
}

const f6 = (x: number | null | undefined) => (x == null ? "–" : x.toFixed(6));
const f4 = (x: number | null | undefined) => (x == null ? "–" : x.toFixed(4));
const n = (x: number) => x.toLocaleString("en-US");

/** The method fold's two lines, or null when the run did not reproduce the history test. */
export function ablationLines(r: M9Explosive4Ablation | null | undefined): { earn: string; short: string } | null {
  if (!r || !r.reproduces) return null;
  const e = r.sets.earn, s = r.sets.short;
  const fig = (x: typeof e) => `AUC ${f4(r.full.auc)} with, ${f4(x.ablated.auc)} without; miss score ${f6(r.full.brier)} with, ${f6(x.ablated.brier)} without (per-date gain ${f6(x.brierGain.mean)}, t ${x.brierGain.t?.toFixed(2) ?? "–"}, ${x.brierGain.firstHalf != null && x.brierGain.secondHalf != null && x.brierGain.firstHalf * x.brierGain.secondHalf > 0 ? "both halves agree" : "the two halves of the dates disagree"})`;
  const scope = `same history test, ${n(r.judged.rows)} rows, ${n(r.judged.dates)} dates, ${n(r.judged.big)} big moves`;
  const earnHead =
    e.verdict === "helps" ? "Earnings dates: removing them made the model measurably worse, so part of the history skill comes from earnings dates whose known-since time the history cannot check (the calendar was saved after the fact; most report dates are announced weeks ahead, a few are confirmed late)."
    : e.verdict === "hurts" ? "Earnings dates: the model did better without them."
    : e.verdict === "too few to tell" ? "Earnings dates: too few dates to tell whether they help."
    : "Earnings dates: removing them changed nothing measurable, so late-confirmed dates cannot be what earned the model its pass.";
  const shortHead =
    s.verdict === "helps" ? "Short selling (FINRA short interest and daily short volume): removing it made the model measurably worse, so it stays among the reasons."
    : s.verdict === "hurts" ? "Short selling (FINRA short interest and daily short volume): the model did better without it, so it is not given as a reason here."
    : s.verdict === "too few to tell" ? "Short selling (FINRA short interest and daily short volume): too few dates to tell whether it helps."
    : "Short selling (FINRA short interest and daily short volume): removing it changed nothing measurable, so it is not given as a reason here.";
  return {
    earn: `${earnHead} ${fig(e)}; ${scope}. Register ${M9_ABLATION_ID}.`,
    short: `${shortHead} ${fig(s)}; ${scope}. Register ${M9_ABLATION_ID}.`,
  };
}
