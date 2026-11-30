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

/** A stop and a target, each a number of expected spreads away from the price paid. */
export type PlanDef = { id: string; label: string; stop: number; target: number };

export const PLANS: PlanDef[] = [
  { id: "tight", label: "Tight", stop: 0.5, target: 0.5 },
  { id: "reach", label: "Reach", stop: 0.5, target: 1 },
  { id: "wide", label: "Wide", stop: 1, target: 1 },
];

export type PlanRow = {
  id: string;
  /** How often each side came first on the history the shape was learned from. */
  learned: { target: number; stop: number };
  /** The same counts on history it never saw. Whatever is left ended with neither touched. */
  target: Tally;
  stop: Tally;
  /** Average result per attempt as a fraction of price, and its standard error. */
  average: number;
  averageSe: number;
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
  /** The same for the highest rise, which is where a resting sell order would trade. */
  riseGrid: number[];
  exits: EntryRow[];
  plans: PlanRow[];
  /** Average move over the horizon from simply holding, the yardstick for every plan. */
  hold: number;
  /** How often the 50% level filled in each market's calm, middling and wild thirds. All three should be near half. */
  regimes: { calm: Tally; middle: Tally; wild: Tally };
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

/** Ways of measuring how much a market moves in a day. Compared by scripts/compare-vol.mjs. */
export const VOL_METHODS = ["flat20", "ewma", "range", "blend"] as const;
export type VolMethod = (typeof VOL_METHODS)[number];
export type DayBar = { c: number; h?: number; l?: number };

/**
 * A market's daily volatility at bar `end`.
 *  flat20  every one of the last 20 closes counts the same.
 *  ewma    recent days count more: each day back counts 6% less.
 *  range   uses each day's high and low, which see moves the close hides.
 *  blend   the average of ewma and range.
 */
export function volBy(method: VolMethod, bars: DayBar[], end: number): number | null {
  if (end < 60) return null;
  const closeVol = () => {
    let sum = 0;
    let sumSq = 0;
    for (let i = end - 19; i <= end; i++) {
      const r = Math.log(bars[i].c / bars[i - 1].c);
      sum += r;
      sumSq += r * r;
    }
    const variance = sumSq / 20 - (sum / 20) ** 2;
    return variance > 0 ? Math.sqrt(variance) : null;
  };
  const ewma = () => {
    let variance = 0;
    let weight = 0;
    for (let i = end - 59; i <= end; i++) {
      const r = Math.log(bars[i].c / bars[i - 1].c);
      const w = 0.94 ** (end - i);
      variance += w * r * r;
      weight += w;
    }
    return variance > 0 ? Math.sqrt(variance / weight) : null;
  };
  const range = () => {
    // Parkinson's estimate from the day's range, weighted toward recent days.
    let total = 0;
    let weight = 0;
    for (let i = end - 59; i <= end; i++) {
      const h = bars[i].h;
      const l = bars[i].l;
      if (!h || !l || h <= 0 || l <= 0) return null;
      const span = Math.log(h / l);
      const w = 0.94 ** (end - i);
      total += (w * span * span) / (4 * Math.LN2);
      weight += w;
    }
    return total > 0 ? Math.sqrt(total / weight) : null;
  };
  if (method === "flat20") return closeVol();
  if (method === "ewma") return ewma();
  if (method === "range") return range();
  const a = ewma();
  const b = range();
  return a && b ? (a + b) / 2 : (a ?? b);
}

/** The measure the levels use. It scored best in every asset class; see scripts/compare-vol.mjs. */
export const ENTRY_VOL: VolMethod = "range";

/** Volatility for the levels: the chosen measure, or the close-only one when a feed has no highs and lows. */
export function entryVol(bars: DayBar[], end: number): number | null {
  return volBy(ENTRY_VOL, bars, end) ?? volBy("ewma", bars, end);
}

/**
 * Whether today is calm (0), middling (1) or wild (2) for this market: where
 * its volatility sits among its own earlier readings. null with fewer than
 * twenty earlier readings to compare against.
 */
export function regimeOf(vol: number, earlier: number[]): 0 | 1 | 2 | null {
  if (earlier.length < 20) return null;
  const below = earlier.filter((v) => v < vol).length / earlier.length;
  return below < 1 / 3 ? 0 : below < 2 / 3 ? 1 : 2;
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

/** The rise, in units of spread, that is reached with probability `odds`. Never below the market. */
export function riseFor(riseGrid: number[], odds: number): number {
  return Math.max(0, gridAt(riseGrid, 1 - odds));
}

/** Sell levels for a market trading at `last` with daily volatility `vol`. `below` is negative: they sit above. */
export function exitLevels(riseGrid: number[], last: number, vol: number): EntryLevel[] {
  const spread = vol * Math.sqrt(ENTRY_HORIZON);
  return ENTRY_ODDS.map((odds) => {
    const price = last * Math.exp(riseFor(riseGrid, odds) * spread);
    return { odds, price, below: 1 - price / last };
  });
}

export type PlanLevel = PlanDef & { stopPrice: number; targetPrice: number };

/** Stop and target prices for each plan, for a position taken at `last`. */
export function planLevels(last: number, vol: number): PlanLevel[] {
  const spread = vol * Math.sqrt(ENTRY_HORIZON);
  return PLANS.map((plan) => ({ ...plan, stopPrice: last * Math.exp(-plan.stop * spread), targetPrice: last * Math.exp(plan.target * spread) }));
}

/**
 * Which side a path touches first. Each step is one session's low and high as
 * log moves from the entry, in units of spread. A session that touches both is
 * counted as the stop, because the order inside a day is unknown.
 */
export function planOutcome(path: Array<{ lo: number; hi: number }>, plan: PlanDef): "target" | "stop" | "none" {
  for (const bar of path) {
    if (bar.lo <= -plan.stop) return "stop";
    if (bar.hi >= plan.target) return "target";
  }
  return "none";
}

/** "pays", "costs" or "no difference": whether waiting at a level beat buying at once, beyond noise. */
export function entryVerdict(row: EntryRow): "pays" | "costs" | "no difference" {
  if (row.improvementSe <= 0 || Math.abs(row.improvement) < 2 * row.improvementSe) return "no difference";
  return row.improvement > 0 ? "pays" : "costs";
}
