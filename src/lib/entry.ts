// Entry levels: prices below the market with a stated chance of trading in
// the next few sessions.
//
// This does not say which way a market will go. Nothing scored in this project
// does. It answers a narrower question that volatility makes answerable: if a
// buy order rests at this price, how often does it fill, and what does waiting
// cost on the occasions the market leaves without you?
//
// The shape is learned per asset class on the older 60% of history and every
// number shown is scored on the newer 40% (scripts/backtest-entry.mjs).

export const ENTRY_HORIZON = 5;
/** Chances of a fill that a level is quoted for. */
export const ENTRY_ODDS = [0.75, 0.5, 0.25] as const;

export type Tally = { hits: number; n: number };

export type EntryRow = {
  odds: number;
  /** How often the level really traded, on history the shape never saw. */
  fills: Tally;
  /** Average discount to the starting price when it filled, as a fraction. */
  discount: number;
  /**
   * Average change in entry price against simply buying at the start, when an
   * unfilled order is bought at the close of the last session instead.
   * Positive means waiting got a better price on average.
   */
  improvement: number;
  /** Standard error of that average. */
  improvementSe: number;
};

export type EntryClass = {
  kind: string;
  names: number;
  cases: number;
  from: string;
  to: string;
  /** 101 sorted quantiles of the deepest dip over the horizon, in units of expected spread. */
  grid: number[];
  rows: EntryRow[];
};

/** Standard deviation of the last `n` daily log returns ending at `end`. */
export function dailyVol(closes: number[], end: number, n = 20): number | null {
  if (end < n) return null;
  let sum = 0;
  let sumSq = 0;
  for (let i = end - n + 1; i <= end; i++) {
    const r = Math.log(closes[i] / closes[i - 1]);
    sum += r;
    sumSq += r * r;
  }
  const variance = sumSq / n - (sum / n) ** 2;
  return variance > 0 ? Math.sqrt(variance) : null;
}

export const gridAt = (grid: number[], p: number) => grid[Math.round(p * (grid.length - 1))];

/** The dip, in units of spread, that is reached with probability `odds`. Never above the market. */
export function dipFor(grid: number[], odds: number): number {
  return Math.min(0, gridAt(grid, odds));
}

export type EntryLevel = { odds: number; price: number; below: number };

/** Buy levels for a market trading at `last` with daily volatility `vol`. */
export function entryLevels(grid: number[], last: number, vol: number): EntryLevel[] {
  const spread = vol * Math.sqrt(ENTRY_HORIZON);
  return ENTRY_ODDS.map((odds) => {
    const price = last * Math.exp(dipFor(grid, odds) * spread);
    return { odds, price, below: 1 - price / last };
  });
}

/** "pays", "costs" or "no difference": whether waiting at a level beat buying at once, beyond noise. */
export function entryVerdict(row: EntryRow): "pays" | "costs" | "no difference" {
  if (row.improvementSe <= 0 || Math.abs(row.improvement) < 2 * row.improvementSe) return "no difference";
  return row.improvement > 0 ? "pays" : "costs";
}
