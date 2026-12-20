// The dividend safety score, version 1: a transparent sum of points from figures the site already stores. Fixed here
// together with its two register entries (research/register.json, ids below) BEFORE any mark was written, so no
// threshold or weight was chosen after seeing which payers went on to cut. UNTESTED until those entries are judged:
// every place that shows the score says so.
//
// What it uses: dividends over profit and over free cash flow for the same twelve months (SEC filings), net debt over
// operating income (SEC), complete years without a cut and the latest payments (the stored payment history).
// What it lacks, and says it lacks: interest cover and EBITDA (not stored), funds from operations for property trusts
// and distributable cash flow for partnerships (not stored, so their payout parts are left out, not guessed), analyst
// estimates, credit ratings, and any payer that has already been delisted. Pure: no imports with side effects.
import type { DivSummary, ListingInfo } from "./dividends.ts";
import { payoutNotComparable } from "./dividends.ts";

export const SAFETY_VERSION = 1;
export const SAFETY_CUT_TEST = "2026-12-12-dividend-safety-cut-forward";
export const SAFETY_PORTFOLIO_TEST = "2026-12-12-dividend-portfolios-forward";
export const SAFETY_UNTESTED = `Untested: whether this score says anything about a dividend being cut is a registered forward test (${SAFETY_CUT_TEST}) that has not been judged.`;
export const SAFETY_LACKS = "Not in the score because the site does not store them: interest cover, EBITDA, funds from operations (property trusts), distributable cash flow (partnerships), analyst estimates and credit ratings.";

export type SafetyKey = "earnings" | "cash" | "debt" | "record" | "recent";
export type SafetyPart = { key: SafetyKey; label: string; points: number | null; max: number; said: string };
export type Safety = {
  /** 0 to 100: points earned over the points that could be judged; null when it cannot be scored (see `why`). */
  score: number | null;
  /** How many of the five parts had a figure. */
  judged: number;
  parts: SafetyPart[];
  why: string | null;
};

export const SAFETY_MAX: Readonly<Record<SafetyKey, number>> = { earnings: 30, cash: 25, debt: 15, record: 20, recent: 10 };
/** A score needs the two history parts and at least this many of the three SEC parts, or it says "not enough figures". */
export const SAFETY_MIN_SEC_PARTS = 1;

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Points for dividends as a share of a base (profit or free cash flow): the lower the share, the more room. */
export function coverPoints(payout: number | null, loss: boolean, max: number): number | null {
  if (loss) return 0;
  if (payout == null) return null;
  if (payout <= 0.5) return max;
  if (payout <= 0.75) return Math.round(max * (2 / 3));
  if (payout <= 1) return Math.round(max / 3);
  return 0;
}

export function safety(s: DivSummary, info: ListingInfo): Safety {
  const none = (why: string): Safety => ({ score: null, judged: 0, parts: [], why });
  if (!s.payer) return none("No payment in the last two years.");
  if (info.kind === "Fund") return none("A fund passes on what its holdings pay: there is no dividend policy to score.");
  if (s.gap) return none("Source gap: figures withheld until a second source agrees.");
  const nc = payoutNotComparable(info);
  const sec = s.sec;
  const parts: SafetyPart[] = [];
  const add = (key: SafetyKey, label: string, points: number | null, said: string) => parts.push({ key, label, points, max: SAFETY_MAX[key], said });

  add("earnings", "Covered by profit", nc || !sec ? null : coverPoints(sec.payoutEarnings, sec.lossEarnings, SAFETY_MAX.earnings),
    nc ? "Left out: not comparable for this structure." : !sec ? "No SEC figures on file." : sec.lossEarnings ? "Paid in a twelve months with no profit." : sec.payoutEarnings == null ? "No profit figure for the same twelve months." : `Dividends were ${pct(sec.payoutEarnings)} of profit (50% or less scores full, over 100% scores nothing).`);
  add("cash", "Covered by free cash flow", nc || !sec ? null : coverPoints(sec.payoutFcf, sec.lossFcf, SAFETY_MAX.cash),
    nc ? "Left out: not comparable for this structure." : !sec ? "No SEC figures on file." : sec.lossFcf ? "Paid in a twelve months with no free cash flow." : sec.payoutFcf == null ? "No free cash flow figure for the same twelve months." : `Dividends were ${pct(sec.payoutFcf)} of free cash flow (50% or less scores full, over 100% scores nothing).`);
  const lev = sec?.netDebtToOperatingIncome ?? null;
  const netCash = sec?.netDebt != null && sec.netDebt <= 0;
  add("debt", "Debt against operating profit", !sec ? null : netCash ? SAFETY_MAX.debt : lev == null ? null : lev <= 1.5 ? SAFETY_MAX.debt : lev <= 3 ? 8 : 0,
    !sec ? "No SEC figures on file." : netCash ? "More cash than debt." : lev == null ? "No net debt or operating profit figure." : `Net debt is ${lev.toFixed(1)} times a year's operating profit (1.5 or less scores full, over 3 scores nothing).`);
  const nc0 = s.g.noCut;
  add("record", "Years without a cut", nc0 >= 10 ? 20 : nc0 >= 5 ? 14 : nc0 >= 3 ? 8 : nc0 >= 1 ? 4 : 0,
    `${nc0}${s.g.noCutCapped ? "+" : ""} complete calendar years without a lower regular dividend (10 or more scores full).`);
  add("recent", "Latest payments", s.cutPct != null || s.late ? 0 : s.variable ? 5 : 10,
    s.cutPct != null ? "The latest regular payment was lower than the one before." : s.late ? "A payment is overdue against the usual rhythm." : s.variable ? "Amounts vary from payment to payment, so there is no set rate to hold." : "On rhythm and not lower than the payment before.");

  const secJudged = parts.filter((p) => (p.key === "earnings" || p.key === "cash" || p.key === "debt") && p.points != null).length;
  const judged = parts.filter((p) => p.points != null);
  if (secJudged < SAFETY_MIN_SEC_PARTS) return { score: null, judged: judged.length, parts, why: nc ? "Not scored: the payout figures are not comparable for this structure and no debt figure is on file." : "Not scored: no SEC figures on file for this listing yet." };
  const got = judged.reduce((t, p) => t + p.points!, 0);
  const of = judged.reduce((t, p) => t + p.max, 0);
  return { score: Math.round((100 * got) / of), judged: judged.length, parts, why: null };
}

/** The fixed fifths of the cut test: 1 is the lowest-scored fifth of a month's scored payers, 5 the highest. Ties go to the lower fifth. */
export function fifths(scores: ReadonlyArray<{ symbol: string; score: number }>): Map<string, number> {
  const sorted = [...scores].sort((a, b) => a.score - b.score || (a.symbol < b.symbol ? -1 : 1));
  const out = new Map<string, number>();
  sorted.forEach((r, i) => out.set(r.symbol, Math.min(5, Math.floor((5 * i) / sorted.length) + 1)));
  return out;
}

// ------------------------------------------------------------------ the table's columns and the monthly marks

/** The five parts' points in a fixed order (earnings, cash, debt, record, recent), null where a part had no figure. */
export const PART_ORDER: readonly SafetyKey[] = ["earnings", "cash", "debt", "record", "recent"];
/**
 * Why a part has no points (tabs13: the table showed a bare dash in 14 of 38 Cash flow and 31 of 38 Debt cells), as a
 * short code in the same order: "nc" not comparable for the structure, "nosec" no SEC figures, "nofig" the filings hold
 * no figure for it (free cash flow, or net debt and operating profit); null where the part has points.
 */
export type PartWhy = "nc" | "nosec" | "nofig";
export type SafetyCols = { sc: number | null; scp: Array<number | null> | null; scw?: Array<PartWhy | null> | null };
export function safetyCols(sf: Safety): SafetyCols {
  if (!sf.parts.length) return { sc: null, scp: null };
  const by = new Map(sf.parts.map((p) => [p.key, p]));
  const scp = PART_ORDER.map((k) => by.get(k)?.points ?? null);
  const whyOf = (k: SafetyKey): PartWhy | null => {
    const p = by.get(k);
    if (!p || p.points != null) return null;
    return p.said.startsWith("Left out") ? "nc" : p.said.startsWith("No SEC figures") ? "nosec" : "nofig";
  };
  const scw = PART_ORDER.map(whyOf);
  return scw.some((w) => w != null) ? { sc: sf.score, scp, scw } : { sc: sf.score, scp };
}
/** The words for a part's missing points, by part. */
export function partWhyWords(key: SafetyKey, why: PartWhy | null | undefined): { short: string; long: string } {
  if (why === "nc") return { short: "left out", long: "Left out: not comparable for this structure (not counted as zero)." };
  if (why === "nosec") return { short: "no filings", long: "No SEC figures on file for this listing, so this part is left out (not counted as zero)." };
  if (why === "nofig") return key === "debt"
    ? { short: "not filed", long: "The filings give no net debt or no operating profit for the same year (banks and insurers usually file no operating profit line), so this part is left out (not counted as zero)." }
    : key === "cash"
      ? { short: "not filed", long: "The filings give no free cash flow for the same twelve months (operating cash flow or capital spending is not filed), so this part is left out (not counted as zero)." }
      : { short: "not filed", long: "The filings give no profit figure for the same twelve months, so this part is left out (not counted as zero)." };
  return { short: "–", long: "No figure for this part: left out of the score, not counted as zero" };
}

/**
 * One row of dividend_marks (migration 0127), the record both register entries above are judged on: written once per
 * payer per calendar month of the stored closes, never rewritten. Everything the two tests read at judging time is
 * here as it stood at the mark, so no later re-read of the payer can change what was written down.
 */
export type DividendMark = {
  month: string; symbol: string; day: string; close: number;
  kind: string; sector: string;
  ttm: number; fwd: number | null; yield_t: number | null; yield_f: number | null;
  freq: string; variable: boolean; streak: number; no_cut: number; g5: number | null;
  years_on_file: number; gap: boolean; flags: string[];
  score: number | null; parts: SafetyPart[]; why: string | null; version: number;
};

export function markRow(
  row: { s: string; kind: string; sec: string; p: number; pDay: string; ttm: number; fwd: number | null; yT: number | null; yF: number | null; freq: string; variable: boolean; streak: number; noCut: number; g5: number | null; gap: unknown; traps: readonly string[] },
  s: Pick<DivSummary, "years">,
  sf: Safety,
): DividendMark {
  return {
    month: row.pDay.slice(0, 7), symbol: row.s, day: row.pDay, close: row.p,
    kind: row.kind, sector: row.sec,
    ttm: row.ttm, fwd: row.fwd, yield_t: row.yT, yield_f: row.yF,
    freq: row.freq, variable: row.variable, streak: row.streak, no_cut: row.noCut, g5: row.g5,
    years_on_file: s.years.length, gap: row.gap != null, flags: [...row.traps],
    score: sf.score, parts: sf.parts, why: sf.why, version: SAFETY_VERSION,
  };
}
