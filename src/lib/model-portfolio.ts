// The model stock portfolio (register 2026-12-02-model-stock-portfolio): one
// fixed rule that holds 20 stocks, shared by the history test
// (scripts/backtest-model-portfolio.mjs) and the live site
// (src/lib/model-portfolio.server.ts). Pure: no database, no network.
//
// The registered rule, followed to the letter:
//   - At each month-end every stock is ranked by its return over the twelve
//     months ending one month earlier: the factor test's own ranking
//     (FACTORS[0] in src/lib/factors.ts, with the same "all 13 month-ends
//     present" eligibility as topTenth).
//   - 20 slots. A holding is SOLD at a month-end only when it is no longer in
//     the top fifth of that ranking.
//   - Each free slot is filled with the highest-ranked stock not already held,
//     skipping any stock that would make more than 5 holdings in one sector.
//   - Holdings are brought back to equal amounts only when a slot changes hands.
//   - Cost: 0.10% of the amount traded on every buy and every sell.
//   - Yardstick: every stock in the list in equal amounts, rebalanced monthly,
//     no cost.
//   - PASS only if the monthly gap (portfolio minus yardstick, after costs)
//     averages above zero by at least 2 standard errors in BOTH halves.
//   - Placebo: 500 portfolios with the same mechanics on a random ranking.
//     The real whole-period gap must exceed 95% of them; if more than 10% of
//     them clear the pass rule, the result is VOID.
//
// Every remaining choice, fixed here before anything was run:
//   1. Top fifth = the best floor(N x 0.2) of the N ranked stocks (at least 1),
//      top tenth = floor(N x 0.1), the same flooring as topTenth.
//   2. Ties in score are broken by symbol, A before Z, so a run is repeatable.
//   3. A held stock that cannot be ranked (a gap in its last 13 month-ends) has
//      left the top fifth and is sold, with that reason.
//   4. "Brought back to equal amounts": when any slot changes hands, every
//      holding is set to 1/k of the portfolio (k = stocks held after the
//      change, 20 whenever 20 can be filled). The cost is charged on every
//      amount traded, the trims and top-ups of kept holdings included:
//      turnover = sum of |new weight - old weight| over all stocks, and the
//      month's return is reduced by 0.10% x turnover. In a month with no change
//      nothing is traded and the weights drift with prices.
//   5. The first month-end fills all 20 slots from cash, which costs 0.10% of
//      the whole portfolio. Trades a year and turnover a year leave that first
//      fill out.
//   6. A stock with no sector in the list counts in the sector "Other", which
//      is capped at 5 like any other.
//   7. A held stock with no price at either end of a month earns 0 that month
//      (carried at its last price). The yardstick that month is the plain
//      average of every stock with both prices, as in the factor test.
//   8. History starts at the first month-end with at least 12 earlier months
//      and at least 200 ranked stocks, and runs to the last finished month.
//      No month after the start is skipped.
//   9. Halves split by date at the middle month (the first half gets the
//      smaller share when the count is odd), like the factor test. Each half
//      needs 24 months or the result is VOID.
//  10. Standard error of a mean gap: sample standard deviation / sqrt(months).
//  11. Placebo: at every month-end a fresh random order of the same stocks the
//      real ranking ranked, drawn with mulberry32 seeded 20261202, one stream
//      for all 500 portfolios in order. "Exceed 95% of them": the real
//      whole-period gap is above at least 475 of the 500 placebo gaps.
//  12. Holding time: month-ends from the one it was bought at to the one it was
//      sold at, counted for completed holdings only. Quarter marks and median
//      by linear interpolation between sorted values. "Under 3 months" means
//      held 1 or 2 month-ends.
//  13. Yearly return = 12 x the average monthly return, swing = monthly
//      standard deviation x sqrt(12), worst fall = deepest drop from a peak of
//      the compounded monthly returns: the same arithmetic as curveOf in trend.ts.
//  14. Latest 5 years = the last 60 months.
//  15. Forward record: one row per month-end written before the next month's
//      prices exist, scored on the next month's return against the yardstick.
//      VOID before 24 scored months; judged with the same bar (2 standard
//      errors in both halves, each half 18 months or more) once 36 are in;
//      collecting in between.
import { FACTORS } from "./factors.ts";

export const MODEL_RULE = {
  registerId: "2026-12-02-model-stock-portfolio",
  slots: 20,
  keepShare: 0.2,
  nearShare: 0.1,
  maxPerSector: 5,
  cost: 0.001,
  doubleCost: 0.002,
  placeboDraws: 500,
  seed: 20261202,
  minHalfMonths: 24,
  passT: 2,
  placeboBeat: 0.95,
  placeboVoidShare: 0.1,
  minRanked: 200,
  firstIndex: 12,
  recentMonths: 60,
  shortHold: 3,
  forwardVoidBelow: 24,
  forwardJudgeAt: 36,
  otherSector: "Other",
} as const;

export type Ranked = { symbol: string; sector: string; score: number };
export type Holding = { symbol: string; sector: string; /** Month-end it was bought at, "YYYY-MM". */ bought: string; weight: number };
export type Sell = { symbol: string; sector: string; bought: string; monthsHeld: number; rank: number | null; reason: string };
export type Buy = { symbol: string; sector: string; rank: number; reason: string };
export type Skip = { symbol: string; sector: string; rank: number; reason: string };
export type StepResult = {
  month: string;
  holdings: Holding[];
  sells: Sell[];
  buys: Buy[];
  skipped: Skip[];
  changed: boolean;
  /** Sum of |new weight - old weight|, as a share of the portfolio. */
  turnover: number;
  /** The cost charged, as a share of the portfolio. */
  cost: number;
  ranked: number;
  topFifth: number;
  topTenth: number;
};

const sectorName = (s: string | null | undefined) => (s && s.trim() ? s : MODEL_RULE.otherSector);

/** Whole months from month label a to month label b ("YYYY-MM"). */
export function monthsBetween(a: string, b: string): number {
  const [ya, ma] = a.split("-").map(Number);
  const [yb, mb] = b.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma);
}

/** The month label one after `m`. */
export function nextMonth(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo, 1));
  return d.toISOString().slice(0, 7);
}

/** The next review: the last calendar day of the month after the ranking month `asOf`, "YYYY-MM-DD". */
export function nextReview(asOf: string): string {
  const [y, mo] = asOf.split("-").map(Number);
  return new Date(Date.UTC(y, mo + 1, 0)).toISOString().slice(0, 10);
}

/** How many ranked stocks make the top fifth and the top tenth. */
export function cutoffs(n: number): { topFifth: number; topTenth: number } {
  return { topFifth: Math.max(1, Math.floor(n * MODEL_RULE.keepShare)), topTenth: Math.max(1, Math.floor(n * MODEL_RULE.nearShare)) };
}

/** Every stock ranked at month index `i`, best first: the factor test's ranking with its eligibility. */
export function rankAll(series: Map<string, Array<number | null>>, i: number, sectorOf: (symbol: string) => string | null | undefined): Ranked[] {
  const factor = FACTORS[0];
  const out: Ranked[] = [];
  for (const [symbol, closes] of series) {
    const from = Math.max(0, i - 12);
    let whole = true;
    for (let k = from; k <= i; k++) if (closes[k] == null) whole = false;
    if (!whole) continue;
    const score = factor.score(closes as number[], i);
    if (score != null && Number.isFinite(score)) out.push({ symbol, sector: sectorName(sectorOf(symbol)), score });
  }
  out.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0));
  return out;
}

/**
 * One month-end of the rule. `prev` is the holdings with their weights as they
 * stand at this month-end (after the month's price moves); `ranking` is this
 * month-end's ranking, best first. Returns the new holdings and what changed.
 */
export function stepPortfolio(prev: Holding[], ranking: Ranked[], month: string, costRate: number = MODEL_RULE.cost): StepResult {
  const rankOf = new Map<string, number>();
  ranking.forEach((r, k) => rankOf.set(r.symbol, k + 1));
  const { topFifth, topTenth } = cutoffs(ranking.length);
  const kept: Holding[] = [];
  const sells: Sell[] = [];
  for (const h of prev) {
    const rank = rankOf.get(h.symbol) ?? null;
    if (rank != null && rank <= topFifth) kept.push(h);
    else
      sells.push({
        symbol: h.symbol,
        sector: h.sector,
        bought: h.bought,
        monthsHeld: monthsBetween(h.bought, month),
        rank,
        reason: rank == null ? "Could not be ranked (a gap in its prices), so it no longer counts as in the top fifth." : `Left the top fifth: ranked ${rank} of ${ranking.length}, and the top fifth ends at ${topFifth}.`,
      });
  }
  const perSector = new Map<string, number>();
  for (const h of kept) perSector.set(h.sector, (perSector.get(h.sector) ?? 0) + 1);
  const held = new Set(kept.map((h) => h.symbol));
  const buys: Buy[] = [];
  const skipped: Skip[] = [];
  let free = MODEL_RULE.slots - kept.length;
  for (let k = 0; k < ranking.length && free > 0; k++) {
    const r = ranking[k];
    if (held.has(r.symbol)) continue;
    const n = perSector.get(r.sector) ?? 0;
    if (n >= MODEL_RULE.maxPerSector) {
      skipped.push({ symbol: r.symbol, sector: r.sector, rank: k + 1, reason: `Skipped: it would have made ${n + 1} holdings in ${r.sector}, and the cap is ${MODEL_RULE.maxPerSector}.` });
      continue;
    }
    perSector.set(r.sector, n + 1);
    held.add(r.symbol);
    buys.push({ symbol: r.symbol, sector: r.sector, rank: k + 1, reason: `Filled a free slot: the highest-ranked stock not already held (rank ${k + 1}).` });
    free -= 1;
  }
  const changed = sells.length > 0 || buys.length > 0;
  const next: Holding[] = [...kept.map((h) => ({ ...h })), ...buys.map((b) => ({ symbol: b.symbol, sector: b.sector, bought: month, weight: 0 }))];
  const old = new Map(prev.map((h) => [h.symbol, h.weight]));
  if (changed && next.length) for (const h of next) h.weight = 1 / next.length;
  let turnover = 0;
  if (changed) {
    const all = new Set([...old.keys(), ...next.map((h) => h.symbol)]);
    const now = new Map(next.map((h) => [h.symbol, h.weight]));
    for (const s of all) turnover += Math.abs((now.get(s) ?? 0) - (old.get(s) ?? 0));
  }
  return { month, holdings: next, sells, buys, skipped, changed, turnover, cost: costRate * turnover, ranked: ranking.length, topFifth, topTenth };
}

/** A month of price moves: the portfolio's return before cost and the weights it ends the month with. A missing return counts as 0. */
export function drift(holdings: Holding[], returnOf: (symbol: string) => number | null | undefined): { gross: number; holdings: Holding[] } {
  const total = holdings.reduce((a, h) => a + h.weight, 0);
  if (!holdings.length || total <= 0) return { gross: 0, holdings: holdings.map((h) => ({ ...h })) };
  let grown = 0;
  const values = holdings.map((h) => {
    const r = returnOf(h.symbol);
    const v = (h.weight / total) * (1 + (r != null && Number.isFinite(r) ? r : 0));
    grown += v;
    return v;
  });
  return { gross: grown - 1, holdings: holdings.map((h, k) => ({ ...h, weight: values[k] / grown })) };
}

export type MonthCase = { month: string; port: number; yard: number; gross: number; cost: number };

export type SimInput = {
  /** Number of month-ends at which the rule acts; each is followed by one month of returns. */
  length: number;
  /** The month-end label of step k. */
  monthAt: (k: number) => string;
  /** The label of the month whose return follows step k. */
  nextAt: (k: number) => string;
  rankingAt: (k: number) => Ranked[];
  returnOf: (k: number, symbol: string) => number | null | undefined;
  yardAt: (k: number) => number;
  cost: number;
};

export type SimResult = {
  cases: MonthCase[];
  /** Months held, for every completed holding. */
  completed: number[];
  /** Holdings still open at the end. */
  open: number;
  /** Buys and sells after the first fill. */
  trades: number;
  /** Sum of turnover after the first fill. */
  turnover: number;
  last: StepResult | null;
};

/** The rule run month by month. The cost of step k comes out of the return of the month after it. */
export function simulate(input: SimInput): SimResult {
  let holdings: Holding[] = [];
  const cases: MonthCase[] = [];
  const completed: number[] = [];
  let trades = 0;
  let turnover = 0;
  let last: StepResult | null = null;
  for (let k = 0; k < input.length; k++) {
    const step = stepPortfolio(holdings, input.rankingAt(k), input.monthAt(k), input.cost);
    for (const s of step.sells) completed.push(s.monthsHeld);
    if (k > 0) {
      trades += step.sells.length + step.buys.length;
      turnover += step.turnover;
    }
    const moved = drift(step.holdings, (symbol) => input.returnOf(k, symbol));
    cases.push({ month: input.nextAt(k), port: moved.gross - step.cost, yard: input.yardAt(k), gross: moved.gross, cost: step.cost });
    holdings = moved.holdings;
    last = step;
  }
  return { cases, completed, open: holdings.length, trades, turnover, last };
}

// ---------------------------------------------------------------- scoring

export type Curve = { yearly: number; swing: number; worstFall: number };
export type GapStats = { months: number; mean: number; se: number; t: number };
export type Block = { months: number; from: string | null; to: string | null; portfolio: Curve; yardstick: Curve; gap: GapStats; ahead: number };

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Yearly return, yearly swing and worst fall of monthly returns; the arithmetic of curveOf in trend.ts. */
export function curve(returns: number[]): Curve {
  if (!returns.length) return { yearly: 0, swing: 0, worstFall: 0 };
  const m = mean(returns);
  const variance = returns.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, returns.length - 1);
  let level = 1;
  let peak = 1;
  let worst = 0;
  for (const r of returns) {
    level *= 1 + r;
    peak = Math.max(peak, level);
    worst = Math.min(worst, level / peak - 1);
  }
  return { yearly: m * 12, swing: Math.sqrt(variance * 12), worstFall: worst };
}

/**
 * dataaudit7 A3 (dataaudit6 left open): "a year" here is the registered arithmetic, 12 x the average month (rule 13),
 * not a compounded rate. With swings this size the compounded rate is several points lower, so every place that shows
 * the figure says which it is. The scorer itself is not changed (a scored register entry is never re-scored).
 */
export const YEARLY_BASIS = "the average month × 12, not compounded";

/** A stored headline with the basis said once after its first "a year after costs". */
export function yearlyBasisHeadline(headline: string): string {
  if (headline.includes(YEARLY_BASIS)) return headline;
  if (/ a year after costs/.test(headline)) return headline.replace(/ a year after costs/, ` a year after costs (${YEARLY_BASIS})`);
  // dataaudit8 A3: a list that is not traded (the lowest-ranked stocks) says "returned N% a year from ...".
  return headline.replace(/(returned [−+-]?[\d.]+% a year)(?= from )/, `$1 (${YEARLY_BASIS})`);
}

/** Mean, standard error and t of monthly gaps. */
export function gapStats(gaps: number[]): GapStats {
  const m = mean(gaps);
  const variance = gaps.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, gaps.length - 1);
  const se = Math.sqrt(variance / Math.max(1, gaps.length));
  return { months: gaps.length, mean: m, se, t: se > 0 ? m / se : 0 };
}

export function block(cases: MonthCase[]): Block {
  return {
    months: cases.length,
    from: cases[0]?.month ?? null,
    to: cases.at(-1)?.month ?? null,
    portfolio: curve(cases.map((c) => c.port)),
    yardstick: curve(cases.map((c) => c.yard)),
    gap: gapStats(cases.map((c) => c.port - c.yard)),
    ahead: cases.length ? cases.filter((c) => c.port > c.yard).length / cases.length : 0,
  };
}

/** The two halves by date: the first gets floor(n / 2) months. */
export function halves<T>(cases: T[]): [T[], T[]] {
  const cut = Math.floor(cases.length / 2);
  return [cases.slice(0, cut), cases.slice(cut)];
}

/** The registered bar: at least 2 standard errors above zero in both halves, each half long enough. */
export function clearsBar(first: GapStats, second: GapStats, minHalf: number = MODEL_RULE.minHalfMonths): boolean {
  return first.months >= minHalf && second.months >= minHalf && first.t >= MODEL_RULE.passT && second.t >= MODEL_RULE.passT;
}

/** Linear-interpolation quantile of sorted values. */
export function quantile(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * p;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

export type HoldingStats = { completed: number; open: number; median: number | null; q25: number | null; q75: number | null; longest: number | null; under3: number | null; mean: number | null };

export function holdingStats(months: number[], open = 0): HoldingStats {
  const s = [...months].sort((a, b) => a - b);
  return {
    completed: s.length,
    open,
    median: quantile(s, 0.5),
    q25: quantile(s, 0.25),
    q75: quantile(s, 0.75),
    longest: s.length ? s[s.length - 1] : null,
    under3: s.length ? s.filter((m) => m < MODEL_RULE.shortHold).length / s.length : null,
    mean: s.length ? mean(s) : null,
  };
}

export type PlaceboSummary = { draws: number; beaten: number; p95: number | null; cleared: number; clearedShare: number; broken: boolean; realAbove95: boolean };

/** How the real whole-period gap sits among the placebo gaps, and how many placebos cleared the bar. */
export function placeboSummary(realGap: number, gaps: number[], cleared: number): PlaceboSummary {
  const s = [...gaps].sort((a, b) => a - b);
  const below = gaps.filter((g) => g < realGap).length;
  const beaten = gaps.length ? below / gaps.length : 0;
  const clearedShare = gaps.length ? cleared / gaps.length : 0;
  return { draws: gaps.length, beaten, p95: quantile(s, 0.95), cleared, clearedShare, broken: clearedShare > MODEL_RULE.placeboVoidShare, realAbove95: gaps.length > 0 && beaten >= MODEL_RULE.placeboBeat };
}

export type ModelVerdict = "PASS" | "NO EDGE" | "VOID";

export function verdictOf(first: GapStats, second: GapStats, placebo: PlaceboSummary | null, voidReason: string | null = null): { verdict: ModelVerdict; why: string } {
  if (voidReason) return { verdict: "VOID", why: voidReason };
  if (first.months < MODEL_RULE.minHalfMonths || second.months < MODEL_RULE.minHalfMonths) return { verdict: "VOID", why: "too few months in a half" };
  if (!placebo || !placebo.draws) return { verdict: "VOID", why: "the placebo did not run" };
  if (placebo.broken) return { verdict: "VOID", why: `${(placebo.clearedShare * 100).toFixed(1)}% of random-ranking portfolios cleared the bar, more than the 10% allowed` };
  if (!clearsBar(first, second)) return { verdict: "NO EDGE", why: "the gap was not 2 standard errors above zero in both halves after costs" };
  if (!placebo.realAbove95) return { verdict: "NO EDGE", why: "the gap did not beat 95% of the random-ranking portfolios" };
  return { verdict: "PASS", why: "2 standard errors above the yardstick in both halves after costs, and above 95% of random-ranking portfolios" };
}

/** mulberry32: a small seeded random number stream, so the placebo is the same on every run. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The same stocks in a random order (Fisher-Yates). */
export function shuffled<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let k = out.length - 1; k > 0; k--) {
    const j = Math.floor(rand() * (k + 1));
    const tmp = out[k];
    out[k] = out[j];
    out[j] = tmp;
  }
  return out;
}

// ---------------------------------------------------------------- the forward record

export type ForwardMonth = { month: string; port: number; yard: number };
export type ForwardTally = {
  graded: number;
  pending: number;
  ahead: number;
  portfolio: number | null;
  yardstick: number | null;
  gap: GapStats | null;
  status: "too few" | "collecting" | ModelVerdict;
  note: string;
};

export function forwardTally(rows: ForwardMonth[], pending = 0): ForwardTally {
  const sorted = [...rows].sort((a, b) => (a.month < b.month ? -1 : 1));
  const n = sorted.length;
  const gaps = sorted.map((r) => r.port - r.yard);
  const base = {
    graded: n,
    pending,
    ahead: sorted.filter((r) => r.port > r.yard).length,
    portfolio: n ? mean(sorted.map((r) => r.port)) : null,
    yardstick: n ? mean(sorted.map((r) => r.yard)) : null,
    gap: n ? gapStats(gaps) : null,
  };
  if (n < MODEL_RULE.forwardVoidBelow) return { ...base, status: "too few", note: `${n} of the ${MODEL_RULE.forwardVoidBelow} scored months needed before the forward record counts at all; it is judged once ${MODEL_RULE.forwardJudgeAt} are in` };
  if (n < MODEL_RULE.forwardJudgeAt) return { ...base, status: "collecting", note: `${n} scored months; judged once ${MODEL_RULE.forwardJudgeAt} are in` };
  const [a, b] = halves(sorted);
  // The forward record is gated on its total (36 months), so each half needs no minimum of its own.
  const pass = clearsBar(gapStats(a.map((r) => r.port - r.yard)), gapStats(b.map((r) => r.port - r.yard)), 0);
  return { ...base, status: pass ? "PASS" : "NO EDGE", note: pass ? "2 standard errors above the yardstick in both halves of the forward record" : "not 2 standard errors above the yardstick in both halves of the forward record" };
}

// ---------------------------------------------------------------- the results file

export type ModelRun = { whole: Block; first: Block; second: Block; recent: Block; tradesPerYear: number; turnoverPerYear: number; costPerYear: number };

export type ModelPortfolioResults = {
  registerId: string;
  generatedAt: string;
  verdict: ModelVerdict;
  why: string;
  headline: string;
  void: string | null;
  source: string;
  stocks: number;
  from: string | null;
  to: string | null;
  split: string | null;
  seed: number;
  cost: number;
  run: ModelRun | null;
  doubleCost: (ModelRun & { clearsBar: boolean }) | null;
  holding: HoldingStats | null;
  placebo: (PlaceboSummary & { medianGap: number | null }) | null;
  /** The holdings the rule ended history with, best-ranked first. */
  lastHoldings: Array<{ symbol: string; sector: string; bought: string }>;
  survivorNote: string;
  notes: string[];
};
