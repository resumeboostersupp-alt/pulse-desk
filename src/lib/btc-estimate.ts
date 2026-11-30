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
  /**
   * How much of the move so far tends to be given back (negative) or added to
   * (positive) by the close, after one and after two of the window's three
   * bars. Index 0 is the window's start, where there is no move yet. All zero
   * when the adjustment is off.
   */
  pull: number[];
  /**
   * One shape per bar of the window (at its start, after one bar, after two),
   * when the shapes are learned apart. What is left after one bar is spread
   * differently from what is left after two, and one pooled shape blurs them.
   */
  grids?: number[][];
  /** The favored side's record at each point in the window, on unseen windows: what was quoted on average and how often it won. */
  sideBy: Array<{ quoted: number; hits: number; n: number }>;
  /**
   * How much the spread listens to the window's own move so far, from 0 (not
   * at all) upward. A window that starts with a large move tends to keep
   * moving more than the day's figure says, so the spread is widened for it.
   */
  fresh: number;
  /**
   * How far the side probability is pulled toward 50% after one and after two
   * bars: 1 leaves it alone, less than 1 makes it less sure. Index 0 is unused.
   */
  temper: number[];
  /**
   * How lively each stretch of the week is by its 5-minute moves alone, when the
   * day's figure is measured with that rhythm taken out. Without this, a
   * Monday is sized from Sunday's quiet trading and comes out too narrow.
   * Absent when the adjustment is off.
   */
  barScale?: number[];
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

export type BtcClock = "utc" | "newyork" | "newyork30" | "newyorkweek";
/** The clock in use. Chosen by scripts/compare-btc.mjs. */
export const BTC_CLOCK: BtcClock = "newyorkweek";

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
const SLOTS: Record<BtcClock, number> = { utc: 24, newyork: 24, newyork30: 48, newyorkweek: 48 };
/** Which stretch of the day Unix time `t` falls in, on the given clock. */
export function slotOf(t: number, clock: BtcClock): number {
  const local = clock === "utc" ? t : t - newYorkLag(t);
  const inDay = ((local % 86400) + 86400) % 86400;
  if (clock === "newyorkweek") {
    // Hours 0 to 23 on a weekday, 24 to 47 on a Saturday or Sunday. 1970-01-01 was a Thursday.
    const weekday = (((Math.floor(local / 86400) + 4) % 7) + 7) % 7;
    return Math.floor(inDay / 3600) + (weekday === 0 || weekday === 6 ? 24 : 0);
  }
  return Math.floor(inDay / (86400 / SLOTS[clock]));
}

/**
 * Fits the spread and scores it. `bars` are finished 5-minute bars, oldest first.
 * With `hourly` off, every hour is treated alike, which is how it used to work.
 */
/** Whether the estimate leans on the move so far being partly given back. Chosen by scripts/compare-btc.mjs. */
export const BTC_PULL = false;
/** Whether each bar of the window gets its own shape. Chosen by scripts/compare-btc.mjs. */
export const BTC_BY_BAR = false;
/** Whether the spread listens to the window's own move so far. Chosen by scripts/compare-btc.mjs. */
export const BTC_FRESH = false;
/** Whether the side probability is tempered per bar. Chosen by scripts/compare-btc.mjs. */
export const BTC_TEMPER = true;
/** Whether the day's figure is measured with the weekly rhythm taken out. Chosen by scripts/compare-btc.mjs. */
export const BTC_DESEASON = false;
/**
 * Whether the estimate in use learns from every window. Scoring needs a split:
 * shapes learned on the older 60%, judged on the newer 40%. But an estimate
 * made now should not ignore the newest 40% of what is known. With this on,
 * the record shown is still the split one, and the shapes in use are refitted
 * on everything. Chosen by scripts/compare-btc.mjs, which replays it forward.
 */
export const BTC_WHOLE = true;
/**
 * How each stretch's liveliness is measured. "spread" compares the average
 * squared move, which a few huge windows can dominate. "reach" compares how
 * far four moves in five get, which is the very thing the 80% range claims.
 * Chosen by scripts/compare-btc.mjs.
 */
export const BTC_SCALE: "spread" | "reach" = "reach";

/** Pulls a probability toward 50% (`by` below 1) or away from it (above 1), on the log-odds scale. */
export function temperP(p: number, by: number): number {
  if (by === 1) return p;
  const odds = Math.log(p / (1 - p)) * by;
  return 1 / (1 + Math.exp(-odds));
}
const FRESH_CHOICES = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4];

/** The spread per 5-minute bar once `elapsed` bars of the window have produced a log move of `soFar`. */
export function freshVol(vol: number, soFar: number, elapsed: number, fresh: number): number {
  if (!(fresh > 0) || !(elapsed > 0)) return vol;
  const weight = fresh * Math.min(1, elapsed);
  return Math.sqrt((1 - weight) * vol * vol + (weight * soFar * soFar) / Math.max(elapsed, 1));
}

export type BtcOptions = { hourly?: boolean; clock?: BtcClock; pull?: boolean; byBar?: boolean; fresh?: boolean; temper?: boolean; deseason?: boolean; volBars?: number; whole?: boolean; scale?: "spread" | "reach" };

export function fitBtc(bars: Bar5[], options: BtcOptions = {}): BtcModel | null {
  const scored = fitCore(bars, options, 0.6);
  if (!scored || !(options.whole ?? BTC_WHOLE)) return scored;
  const all = fitCore(bars, options, 1);
  if (!all) return scored;
  // The record is the split one; the shapes are the ones learned from everything.
  return { ...scored, grid: all.grid, grids: all.grids, hourScale: all.hourScale, barScale: all.barScale, pull: all.pull, fresh: all.fresh, temper: all.temper };
}

/** `learnShare` is the share of windows, oldest first, that the shapes are learned from. The rest are scored. */
function fitCore(bars: Bar5[], options: BtcOptions, learnShare: number): BtcModel | null {
  const hourly = options.hourly !== false;
  const usePull = options.pull ?? BTC_PULL;
  const byBar = options.byBar ?? BTC_BY_BAR;
  const useFresh = options.fresh ?? BTC_FRESH;
  const useTemper = options.temper ?? BTC_TEMPER;
  const deseason = options.deseason ?? BTC_DESEASON;
  // How many 5-minute bars the day's figure looks back over.
  const span = options.volBars ?? DAY_BARS;
  const clock = options.clock ?? BTC_CLOCK;
  const slots = SLOTS[clock];
  if (bars.length < DAY_BARS * 4) return null;
  const ret: number[] = [0];
  for (let i = 1; i < bars.length; i++) ret.push(Math.log(bars[i].c / bars[i - 1].c));
  // With the rhythm taken out, each bar's move is first divided by how lively
  // its stretch of the week usually is, learned on the older 60% of bars.
  let barScale: number[] | undefined;
  if (deseason) {
    const upTo = Math.floor(bars.length * learnShare);
    const sums = new Array(slots).fill(0);
    const counts = new Array(slots).fill(0);
    let total = 0;
    for (let i = 1; i < upTo; i++) {
      const slot = slotOf(bars[i].t, clock);
      sums[slot] += ret[i] * ret[i];
      counts[slot] += 1;
      total += ret[i] * ret[i];
    }
    const overall = total / Math.max(1, upTo - 1);
    barScale = new Array(slots).fill(1);
    for (let h = 0; h < slots; h++) {
      if (counts[h] >= 60 && overall > 0) {
        const raw = Math.sqrt(sums[h] / counts[h] / overall);
        const trust = counts[h] / (counts[h] + 200);
        barScale[h] = Math.min(2.5, Math.max(0.4, 1 + trust * (raw - 1)));
      }
    }
    for (let i = 1; i < bars.length; i++) ret[i] /= barScale[slotOf(bars[i].t, clock)];
  }
  // vol[i] is the spread of the returns over the look-back ending at bar i.
  const vol: Array<number | null> = new Array(bars.length).fill(null);
  let sum = 0;
  let sumSq = 0;
  for (let i = 1; i < bars.length; i++) {
    sum += ret[i];
    sumSq += ret[i] * ret[i];
    if (i > span) {
      sum -= ret[i - span];
      sumSq -= ret[i - span] * ret[i - span];
    }
    if (i >= span) {
      const mean = sum / span;
      const variance = sumSq / span - mean * mean;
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
    const hour = slotOf(bars[i].t, clock);
    // The rhythm that was taken out of the day's figure is put back for this window's own stretch.
    wins.push({ open: bars[i].o, close: bars[i + 2].c, after: [bars[i].o, bars[i].c, bars[i + 1].c], vol: v * (barScale?.[hour] ?? 1), hour });
  }
  if (wins.length < 400) return null;

  const cut = Math.floor(wins.length * learnShare);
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
    // For "reach": the size that four moves in five stay within, overall and in each stretch.
    const sizes: number[][] = Array.from({ length: slots }, () => []);
    const everySize: number[] = [];
    if ((options.scale ?? BTC_SCALE) === "reach") {
      for (const w of wins.slice(0, cut)) {
        const size = Math.abs(Math.log(w.close / w.open) / (w.vol * Math.sqrt(3)));
        sizes[w.hour].push(size);
        everySize.push(size);
      }
    }
    const fourInFive = (list: number[]) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * 0.8))];
    const overallReach = everySize.length ? fourInFive(everySize) : 0;
    for (let h = 0; h < slots; h++) {
      if (counts[h] >= 30 && overall > 0) {
        const reach = overallReach > 0 && sizes[h].length >= 30;
        const raw = reach ? fourInFive(sizes[h]) / overallReach : Math.sqrt(sums[h] / counts[h] / overall);
        // Believed in proportion to the windows behind it, and kept within sensible bounds.
        const trust = counts[h] / (counts[h] + (reach ? 20 : 60));
        hourScale[h] = Math.min(reach ? 3 : 2, Math.max(reach ? 0.4 : 0.5, 1 + trust * (raw - 1)));
      }
    }
  }
  for (const w of wins) w.vol *= hourScale[w.hour];
  // The slope of what is left of the window on what has happened so far, on the older windows only.
  const pull = [0, 0, 0];
  if (usePull) {
    for (let k = 1; k < 3; k++) {
      let xy = 0;
      let xx = 0;
      for (const w of wins.slice(0, cut)) {
        const soFar = Math.log(w.after[k] / w.open);
        xy += soFar * Math.log(w.close / w.after[k]);
        xx += soFar * soFar;
      }
      pull[k] = xx > 0 ? xy / xx : 0;
    }
  }
  /** What is left of the window after bar `k`, less the part the move so far predicts. */
  const rest = (w: Win, k: number) => Math.log(w.close / w.after[k]) - pull[k] * Math.log(w.after[k] / w.open);
  const spreadOf = (w: Win, k: number, fresh: number) => freshVol(w.vol, Math.log(w.after[k] / w.open), k, fresh) * Math.sqrt(3 - k);
  const gridOf = (values: number[]) => {
    values.sort((a, b) => a - b);
    const out: number[] = [];
    for (let q = 0; q <= 100; q++) out.push(values[Math.min(values.length - 1, Math.round((q / 100) * (values.length - 1)))]);
    return out;
  };
  const shapesFor = (fresh: number) => {
    const all: number[] = [];
    const by: number[][] = [[], [], []];
    for (const w of wins.slice(0, cut)) {
      for (let k = 0; k < 3; k++) {
        const z = rest(w, k) / spreadOf(w, k, fresh);
        all.push(z);
        by[k].push(z);
      }
    }
    return { grid: gridOf(all), grids: byBar ? by.map(gridOf) : undefined };
  };
  // The weight is picked on the older windows only: whichever gives the side probability its lowest miss there.
  let fresh = 0;
  if (useFresh) {
    let best = Infinity;
    for (const choice of FRESH_CHOICES) {
      const shapes = shapesFor(choice);
      let miss = 0;
      for (const w of wins.slice(0, cut)) {
        for (let k = 1; k < 3; k++) {
          const p = 1 - cdf(shapes.grids?.[k] ?? shapes.grid, (-(1 + pull[k]) * Math.log(w.after[k] / w.open)) / spreadOf(w, k, choice));
          miss += (p - (w.close > w.open ? 1 : 0)) ** 2;
        }
      }
      if (miss < best - 1e-9) {
        best = miss;
        fresh = choice;
      }
    }
  }
  const { grid, grids } = shapesFor(fresh);
  const rawSide = (w: Win, k: number) => 1 - cdf(grids?.[k] ?? grid, (-(1 + pull[k]) * Math.log(w.after[k] / w.open)) / spreadOf(w, k, fresh));
  // Tempering is also picked on the older windows only, one figure per bar.
  const temper = [1, 1, 1];
  if (useTemper) {
    for (let k = 1; k < 3; k++) {
      let best = Infinity;
      for (let by = 0.5; by <= 1.3001; by += 0.05) {
        let miss = 0;
        for (const w of wins.slice(0, cut)) miss += (temperP(rawSide(w, k), by) - (w.close > w.open ? 1 : 0)) ** 2;
        if (miss < best - 1e-9) {
          best = miss;
          temper[k] = Math.round(by * 100) / 100;
        }
      }
    }
  }
  const sideBy = [0, 1, 2].map(() => ({ quoted: 0, hits: 0, n: 0 }));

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
  const test = wins.slice(cut);
  for (const w of test) {
    const above = w.close > w.open;
    for (let k = 0; k < 3; k++) {
      const s = spreadOf(w, k, fresh);
      const left = rest(w, k);
      const shape = grids?.[k] ?? grid;
      const inside = left >= quantile(shape, 0.1) * s && left <= quantile(shape, 0.9) * s;
      cover80.n += 1;
      if (inside) cover80.hits += 1;
      const group = busy.has(w.hour) ? coverBusy : quiet.has(w.hour) ? coverQuiet : null;
      if (group) {
        group.n += 1;
        if (inside) group.hits += 1;
      }
      if (k === 0) continue;
      const p = temperP(rawSide(w, k), temper[k]);
      sideBy[k].quoted += Math.max(p, 1 - p);
      sideBy[k].n += 1;
      if (p >= 0.5 === above) sideBy[k].hits += 1;
      brier += (p - (above ? 1 : 0)) ** 2;
      brierN += 1;
      if (p >= 0.7 || p <= 0.3) {
        conf70.n += 1;
        if (p >= 0.7 === above) conf70.hits += 1;
      }
    }
  }
  const liveVol = vol[bars.length - 1];
  if (liveVol == null || (!brierN && learnShare < 1)) return null;
  return { vol5: liveVol, grid, cover80, conf70, brier: brierN ? brier / brierN : 0, brierFlat: 0.25, windows: wins.length, testWindows: test.length, hourScale, clock, coverBusy, coverQuiet, pull, grids, fresh, temper, barScale, sideBy: sideBy.map((x) => ({ ...x, quoted: x.n ? x.quoted / x.n : 0 })) };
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
  const slot = slotOf(Math.floor(now / 1000), model.clock ?? "utc");
  const lively = (model.hourScale?.[slot] ?? 1) * (model.barScale?.[slot] ?? 1);
  const elapsed = Math.max(0, (WINDOW - secondsLeft) / STEP);
  const spread = freshVol(model.vol5 * lively, Math.log(price / open), elapsed, model.fresh ?? 0) * Math.sqrt(Math.max(secondsLeft, 1) / STEP);
  const soFar = Math.log(price / open);
  // Which of the window's three bars is running picks the slope learned for it.
  const bar = Math.min(2, Math.max(0, Math.floor((WINDOW - secondsLeft) / STEP)));
  const lean = (model.pull?.[bar] ?? 0) * soFar;
  // With a shape per bar, the estimate slides from the running bar's shape to the next one's as the bar fills.
  const into = Math.min(1, Math.max(0, (WINDOW - secondsLeft) / STEP - bar));
  const here = model.grids?.[bar] ?? model.grid;
  const next = model.grids?.[Math.min(2, bar + 1)] ?? model.grid;
  const mix = (f: (grid: number[]) => number) => (1 - into) * f(here) + into * f(next);
  // During the first bar the one-bar figure applies; after that it slides to the two-bar one.
  const t1 = model.temper?.[1] ?? 1;
  const t2 = model.temper?.[2] ?? 1;
  const by = elapsed <= 1 ? t1 : elapsed >= 2 ? t2 : t1 + (t2 - t1) * (elapsed - 1);
  const pAbove = temperP(1 - mix((grid) => cdf(grid, -(soFar + lean) / spread)), by);
  return {
    pAbove,
    mid: price * Math.exp(lean + mix((grid) => quantile(grid, 0.5)) * spread),
    low: price * Math.exp(lean + mix((grid) => quantile(grid, 0.1)) * spread),
    high: price * Math.exp(lean + mix((grid) => quantile(grid, 0.9)) * spread),
  };
}
