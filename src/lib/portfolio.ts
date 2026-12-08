// Model portfolios across asset classes, built only from things this project
// has shown to be predictable: how much each asset swings, and whether it is
// above its own trend. Nothing here forecasts returns. Pure arithmetic, shared
// by the scoring script and the live page.

export const PORTFOLIO_ASSETS: Array<[string, string]> = [
  ["SPY", "US large stocks"], ["IWM", "US small stocks"], ["EFA", "Developed markets"], ["EEM", "Emerging markets"],
  ["VNQ", "Real estate"], ["TLT", "Long Treasuries"], ["IEF", "7-10 year Treasuries"], ["GLD", "Gold"], ["DBC", "Commodities"],
];

export type RuleId = "sixty" | "equal" | "parity" | "trend" | "parityTrend";
export const RULES: Array<{ id: RuleId; label: string; blurb: string }> = [
  { id: "sixty", label: "60/40", blurb: "Sixty percent US stocks, forty percent Treasuries. The yardstick." },
  { id: "equal", label: "Equal weight", blurb: "The same amount in each of the nine funds." },
  { id: "parity", label: "Equal risk", blurb: "Less in what swings more, so each fund carries about the same risk." },
  { id: "trend", label: "Equal weight, uptrends only", blurb: "Equal amounts, but a fund below its ten-month average is held as cash." },
  { id: "parityTrend", label: "Equal risk, uptrends only", blurb: "Equal risk, and a fund below its ten-month average is held as cash." },
];

export type AssetState = { symbol: string; vol: number | null; up: boolean | null };

/** Target weights under a rule. They sum to one or less; what is left is cash. */
export function weightsFor(rule: RuleId, assets: AssetState[]): Record<string, number> {
  const out: Record<string, number> = {};
  if (rule === "sixty") {
    for (const a of assets) out[a.symbol] = a.symbol === "SPY" ? 0.6 : a.symbol === "IEF" ? 0.4 : 0;
    return out;
  }
  const byRisk = rule === "parity" || rule === "parityTrend";
  const filter = rule === "trend" || rule === "parityTrend";
  const raw = assets.map((a) => (byRisk ? (a.vol && a.vol > 0 ? 1 / a.vol : 0) : 1));
  const total = raw.reduce((x, y) => x + y, 0);
  assets.forEach((a, i) => {
    const base = total > 0 ? raw[i] / total : 0;
    // A fund with no trend reading yet is held, so a new fund is not punished for being new.
    out[a.symbol] = filter && a.up === false ? 0 : base;
  });
  return out;
}

/** Standard deviation of the last `n` daily returns ending at `end`. It sizes the equal-risk weights (1 / swing), so only
 * the ratio between funds matters; the divide-by-n (population) form differs from n - 1 by under 1% at n = 60. */
export function dailySwing(closes: number[], end: number, n = 60): number | null {
  if (end < n) return null;
  let sum = 0;
  let sumSq = 0;
  for (let i = end - n + 1; i <= end; i++) {
    const r = closes[i] / closes[i - 1] - 1;
    sum += r;
    sumSq += r * r;
  }
  const variance = sumSq / n - (sum / n) ** 2;
  return variance > 0 ? Math.sqrt(variance) : null;
}

/** Whether the newest month-end close is above the average of the last ten. */
export function aboveTenMonth(monthCloses: number[]): boolean | null {
  if (monthCloses.length < 10) return null;
  const last = monthCloses.slice(-10);
  return last[last.length - 1] > last.reduce((a, b) => a + b, 0) / 10;
}

/** The average of the last ten month-end closes: the line a fund must close above to be held. null with fewer than ten. */
export function tenMonthLine(monthCloses: number[]): number | null {
  if (monthCloses.length < 10) return null;
  return monthCloses.slice(-10).reduce((a, b) => a + b, 0) / 10;
}

/**
 * The portfolio's expected daily swing from its weights and the last `n` days
 * of each fund's returns, allowing for how the funds move together.
 * `returns[k]` is fund k's daily returns over the same days.
 */
export function portfolioSwing(weights: number[], returns: number[][]): number | null {
  const days = returns[0]?.length ?? 0;
  if (days < 20) return null;
  const blended: number[] = [];
  for (let d = 0; d < days; d++) {
    let r = 0;
    for (let k = 0; k < weights.length; k++) r += weights[k] * (returns[k][d] ?? 0);
    blended.push(r);
  }
  const mean = blended.reduce((a, b) => a + b, 0) / days;
  const variance = blended.reduce((a, b) => a + (b - mean) ** 2, 0) / (days - 1);
  return Math.sqrt(variance);
}

export type RuleScore = {
  id: RuleId;
  /** Whole history, then each half: yearly return, yearly swing, return per unit of swing, worst fall. */
  all: { yearly: number; swing: number; ratio: number; worstFall: number };
  first: { yearly: number; swing: number; ratio: number; worstFall: number };
  second: { yearly: number; swing: number; ratio: number; worstFall: number };
  /** Average share of the portfolio held in funds rather than cash. */
  invested: number;
  verdict: "better than 60/40 in both halves" | "not better" | "yardstick";
};

/**
 * The level the NEXT month-end check uses. At that check the fund is held if its close is above the average of
 * the last ten month-end closes, that close included; that is the same as closing above the average of the nine
 * finished month-end closes before it. null with fewer than nine.
 */
export function nextExitLevel(finishedMonthCloses: number[]): number | null {
  if (finishedMonthCloses.length < 9) return null;
  return finishedMonthCloses.slice(-9).reduce((a, b) => a + b, 0) / 9;
}

/** The last weekday of the month a day falls in, as YYYY-MM-DD. The check is read at that day's close (a market holiday moves it a session earlier). */
export function monthEndCheck(day: string): string {
  const [y, m] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0));
  while (last.getUTCDay() === 0 || last.getUTCDay() === 6) last.setUTCDate(last.getUTCDate() - 1);
  return last.toISOString().slice(0, 10);
}
