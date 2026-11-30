// A live estimate of where Bitcoin closes the 15-minute window that is running.
//
// It is built from 5-minute bars. The shape of the spread is learned on the
// older 60% of windows and every claim it makes is scored on the newer 40%.
// It is an estimate of a range and a probability, not an entry: most of what
// it knows is where price already sits against the window's open.

export type Tally = { hits: number; n: number };

export type BtcModel = {
  /** Standard deviation of a 5-minute log return over the last day. */
  vol5: number;
  /** 101 sorted quantiles (0%..100%) of the standardized move left in a window. */
  grid: number[];
  /** How often the 80% range held the close, on windows the shape never saw. */
  cover80: Tally;
  /** When the estimate said 70% or more for one side, how often that side won. */
  conf70: Tally;
  /** Mean squared error of the probability, and of always saying 50%. Lower is better. */
  brier: number;
  brierFlat: number;
  windows: number;
  testWindows: number;
  /**
   * How much livelier each stretch of the day is than the day as a whole.
   * Bitcoin moves about half again as much around the US stock open as
   * overnight, so one all-day figure makes the range too narrow at the open
   * and too wide at night. The stretches are read on `clock`.
   */
  hourScale: number[];
  /**
   * The clock the stretches are counted on. The busy stretch follows the US
   * stock session, which moves an hour against UTC when US clocks change, so
   * New York time keeps it in place across that change.
   */
  clock: BtcClock;
  /** The 80% range's record in the liveliest and quietest quarter of the day, on unseen windows. Both should be near 80%. */
  coverBusy: Tally;
  coverQuiet: Tally;
};

export type Bar5 = { t: number; o: number; c: number };

const WINDOW = 900;
const STEP = 300;
const DAY_BARS = 288;

/** Share of the learned moves at or below `x`, kept away from 0 and 1. */
export function cdf(grid: number[], x: number): number {
  const last = grid.length - 1;
  if (last < 1) return 0.5;
  if (x <= grid[0]) return 0.005;
  if (x >= grid[last]) return 0.995;
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (grid[mid] <= x) lo = mid;
    else hi = mid;
  }
  const span = grid[hi] - grid[lo];
  const p = (lo + (span > 0 ? (x - grid[lo]) / span : 0)) / last;
  return Math.min(0.995, Math.max(0.005, p));
}

const quantile = (grid: number[], p: number) => grid[Math.round(p * (grid.length - 1))];

export type BtcClock = "utc" | "newyork" | "newyork30";
/** The clock in use. Chosen by scripts/compare-btc.mjs. */
export const BTC_CLOCK: BtcClock = "newyork";

/** The nth Sunday of a month, as a day of the month. `month` is 0-based. */
const nthSunday = (year: number, month: number, n: number) => {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((7 - first) % 7) + 7 * (n - 1);
};
/** Seconds New York is behind UTC at Unix time `t`: four hours in summer time, five otherwise. */
export function newYorkLag(t: number): number {
  const year = new Date(t * 1000).getUTCFullYear();
  // Summer time runs from 2am on the second Sunday of March to 2am on the first Sunday of November.
  const start = Date.UTC(year, 2, nthSunday(year, 2, 2), 7) / 1000;
  const end = Date.UTC(year, 10, nthSunday(year, 10, 1), 6) / 1000;
  return t >= start && t < end ? 4 * 3600 : 5 * 3600;
}
const SLOTS: Record<BtcClock, number> = { utc: 24, newyork: 24, newyork30: 48 };
/** Which stretch of the day Unix time `t` falls in, on the given clock. */
export function slotOf(t: number, clock: BtcClock): number {
  const local = clock === "utc" ? t : t - newYorkLag(t);
  const inDay = ((local % 86400) + 86400) % 86400;
  return Math.floor(inDay / (86400 / SLOTS[clock]));
}

/**
 * Fits the spread and scores it. `bars` are finished 5-minute bars, oldest first.
 * With `hourly` off, every hour is treated alike, which is how it used to work.
 */
export function fitBtc(bars: Bar5[], options: { hourly?: boolean; clock?: BtcClock } = {}): BtcModel | null {
  const hourly = options.hourly !== false;
  const clock = options.clock ?? BTC_CLOCK;
  const slots = SLOTS[clock];
  if (bars.length < DAY_BARS * 4) return null;
  const ret: number[] = [0];
  for (let i = 1; i < bars.length; i++) ret.push(Math.log(bars[i].c / bars[i - 1].c));
  // vol[i] is the spread of the day of returns ending at bar i.
  const vol: Array<number | null> = new Array(bars.length).fill(null);
  let sum = 0;
  let sumSq = 0;
  for (let i = 1; i < bars.length; i++) {
    sum += ret[i];
    sumSq += ret[i] * ret[i];
    if (i > DAY_BARS) {
      sum -= ret[i - DAY_BARS];
      sumSq -= ret[i - DAY_BARS] * ret[i - DAY_BARS];
    }
    if (i >= DAY_BARS) {
      const mean = sum / DAY_BARS;
      const variance = sumSq / DAY_BARS - mean * mean;
      vol[i] = variance > 0 ? Math.sqrt(variance) : null;
    }
  }

  type Win = { open: number; close: number; after: number[]; vol: number; hour: number };
  const wins: Win[] = [];
  for (let i = DAY_BARS + 1; i + 2 < bars.length; i++) {
    if (bars[i].t % WINDOW !== 0) continue;
    if (bars[i + 1].t !== bars[i].t + STEP || bars[i + 2].t !== bars[i].t + 2 * STEP) continue;
    const v = vol[i - 1];
    if (v == null) continue;
    // Price after 0, 1 and 2 of the window's three bars.
    wins.push({ open: bars[i].o, close: bars[i + 2].c, after: [bars[i].o, bars[i].c, bars[i + 1].c], vol: v, hour: slotOf(bars[i].t, clock) });
  }
  if (wins.length < 400) return null;

  const cut = Math.floor(wins.length * 0.6);
  // Each hour's liveliness is learned on the older windows only: the size of
  // its moves against the day's figure in force at the time.
  const hourScale: number[] = new Array(slots).fill(1);
  if (hourly) {
    const sums = new Array(slots).fill(0);
    const counts = new Array(slots).fill(0);
    let total = 0;
    for (const w of wins.slice(0, cut)) {
      const z = Math.log(w.close / w.open) / (w.vol * Math.sqrt(3));
      sums[w.hour] += z * z;
      counts[w.hour] += 1;
      total += z * z;
    }
    const overall = total / cut;
    for (let h = 0; h < slots; h++) {
      if (counts[h] >= 30 && overall > 0) {
        const raw = Math.sqrt(sums[h] / counts[h] / overall);
        // Believed in proportion to the windows behind it, and kept within sensible bounds.
        const trust = counts[h] / (counts[h] + 60);
        hourScale[h] = Math.min(2, Math.max(0.5, 1 + trust * (raw - 1)));
      }
    }
  }
  for (const w of wins) w.vol *= hourScale[w.hour];
  const learned: number[] = [];
  for (const w of wins.slice(0, cut)) {
    for (let k = 0; k < 3; k++) learned.push(Math.log(w.close / w.after[k]) / (w.vol * Math.sqrt(3 - k)));
  }
  learned.sort((a, b) => a - b);
  const grid: number[] = [];
  for (let q = 0; q <= 100; q++) grid.push(learned[Math.min(learned.length - 1, Math.round((q / 100) * (learned.length - 1)))]);

  const cover80: Tally = { hits: 0, n: 0 };
  const coverBusy: Tally = { hits: 0, n: 0 };
  const coverQuiet: Tally = { hits: 0, n: 0 };
  // Liveliness is ranked from the raw data, not from the adjustment, so the
  // same hours are compared whether the adjustment is on or off.
  const liveliness = new Array(slots).fill(0).map((_, h) => {
    const mine = wins.slice(0, cut).filter((w) => w.hour === h);
    return mine.length ? mine.reduce((sum, w) => sum + Math.abs(Math.log(w.close / w.open)), 0) / mine.length : 0;
  });
  const ranked = liveliness.map((v, h) => ({ v, h })).sort((a, b) => b.v - a.v).map((x) => x.h);
  const busy = new Set(ranked.slice(0, slots / 4));
  const quiet = new Set(ranked.slice(-slots / 4));
  const conf70: Tally = { hits: 0, n: 0 };
  let brier = 0;
  let brierN = 0;
  const q10 = quantile(grid, 0.1);
  const q90 = quantile(grid, 0.9);
  const test = wins.slice(cut);
  for (const w of test) {
    const above = w.close > w.open;
    for (let k = 0; k < 3; k++) {
      const s = w.vol * Math.sqrt(3 - k);
      const left = Math.log(w.close / w.after[k]);
      const inside = left >= q10 * s && left <= q90 * s;
      cover80.n += 1;
      if (inside) cover80.hits += 1;
      const group = busy.has(w.hour) ? coverBusy : quiet.has(w.hour) ? coverQuiet : null;
      if (group) {
        group.n += 1;
        if (inside) group.hits += 1;
      }
      if (k === 0) continue;
      const p = 1 - cdf(grid, -Math.log(w.after[k] / w.open) / s);
      brier += (p - (above ? 1 : 0)) ** 2;
      brierN += 1;
      if (p >= 0.7 || p <= 0.3) {
        conf70.n += 1;
        if (p >= 0.7 === above) conf70.hits += 1;
      }
    }
  }
  const liveVol = vol[bars.length - 1];
  if (liveVol == null || !brierN) return null;
  return { vol5: liveVol, grid, cover80, conf70, brier: brier / brierN, brierFlat: 0.25, windows: wins.length, testWindows: test.length, hourScale, clock, coverBusy, coverQuiet };
}

export type BtcEstimate = {
  /** Chance the window closes above where it opened. */
  pAbove: number;
  mid: number;
  low: number;
  high: number;
};

/** The estimate for a window that opened at `open`, with `price` now and `secondsLeft` to run. */
export function estimateBtc(model: BtcModel, open: number, price: number, secondsLeft: number, now = Date.now()): BtcEstimate {
  const lively = model.hourScale?.[slotOf(Math.floor(now / 1000), model.clock ?? "utc")] ?? 1;
  const spread = model.vol5 * lively * Math.sqrt(Math.max(secondsLeft, 1) / STEP);
  const pAbove = 1 - cdf(model.grid, -Math.log(price / open) / spread);
  return {
    pAbove,
    mid: price * Math.exp(quantile(model.grid, 0.5) * spread),
    low: price * Math.exp(quantile(model.grid, 0.1) * spread),
    high: price * Math.exp(quantile(model.grid, 0.9) * spread),
  };
}
