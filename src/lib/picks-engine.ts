// The picks engine (register 2026-12-02-picks-engine): one learned score, re-fitted each
// month-end on every finished stock-month, that names a BUY list and an AVOID list. Shared by
// the history test (scripts/backtest-picks-engine.mjs) and the live site. Pure: no database,
// no network, no clock.
//
// The registered procedure, followed to the letter:
//   - Nine readings per stock at a month-end, from month-end closes up to that month-end only,
//     each turned into its rank among that month's stocks (0 to 1).
//   - A ridge regression (penalty 1.0 on standardised ranks, no search over the penalty) of next
//     month's return rank on the nine ranks, fitted on every stock-month from the start through
//     the month before, then used to score every stock at the month-end.
//   - BUY = the 20 highest scores, at most 5 from one sector, stocks under $5 left out. AVOID =
//     the 20 lowest by the same rules. A held stock stays while it is in the top fifth (BUY) or
//     the bottom fifth (AVOID) of the scores, and is replaced when it leaves: the model
//     portfolio's holding rule. Equal amounts; 0.10% of every amount traded is cost (BUY only).
//   - Stops (live only): the close at which a stock is down 2.5 times its own typical 20-session
//     move from entry. Size: equal amounts; sizing by risk is reported beside it, never used.
//
// Every choice the register leaves open, fixed here BEFORE any result was computed:
//   C1. Readings at month-end index i (c = the stock's month-end closes; a reading needs every
//       close it uses, and a stock is scored only when all nine exist, i.e. it has closes at all
//       37 month-ends i-36..i):
//         1. c[i-1] / c[i-13] - 1                    (12 months ending a month ago)
//         2. c[i-1] / c[i-7] - 1                     (6 months ending a month ago)
//         3. c[i] / c[i-1] - 1                       (last month)
//         4. standard deviation (divide by 12) of the 12 monthly returns ending at i
//         5. 1 - c[i] / (highest of c[i-12..i])      (distance below the 12-month high)
//         6. share of the 12 monthly returns ending at i that were above zero
//         7. deepest peak-to-trough fall within c[i-12..i], as a positive share
//         8. (c[i] / c[i-12] - 1) minus the plain average of the same figure over every scored
//            stock in the same sector that month (the stock itself included). "The 12-month
//            return" here is the one ending at the month-end, so it is not a copy of reading 1.
//         9. c[i-12] / c[i-36] - 1                   (months 13 to 36 back)
//       A stock with no sector counts in "Other".
//   C2. Rank: (position - 1) / (n - 1) among the n stocks scored that month, smallest value 0,
//       largest 1, ties given their average position. A month with fewer than 2 stocks is
//       not ranked. Next month's return rank (the target) is ranked the same way among the
//       month's scored stocks that have a next close.
//   C3. Standardisation: z = (rank - 0.5) x sqrt(12), a fixed formula, not estimated from data
//       (a 0-to-1 rank has mean 0.5 and spread close to 1/sqrt(12)). Because nothing is
//       estimated, the fit's sufficient statistics are plain sums over stock-months: n, the sums
//       of z and y, Z'Z and Z'y. Adding one finished month to the sums and solving again gives
//       exactly the fit on all months at once.
//   C4. The fit: an unpenalised intercept and nine slopes w minimising
//       sum (y - a - z.w)^2 + 1.0 x |w|^2, solved in closed form from the sums by centring:
//       (Z'Z - n mz mz' + 1.0 I) w = Z'y - n mz my, a = my - mz.w. The 9x9 system is solved by
//       Cholesky. The score of a stock is a + z.w.
//   C5. "Every stock-month through t-1": at month-end t the sums hold every stock-month s with
//       s + 1 <= t (its readings at s and its return from s to s + 1, all known at t).
//   C6. Top fifth = the best floor(N x 0.2) of the N stocks scored that month (at least 1); the
//       bottom fifth mirrors it. Scores tied are ordered by symbol A to Z for BUY; AVOID takes
//       the same order from the bottom, so its ties run Z to A.
//   C7. Under $5: a stock whose month-end price is below $5 (or unknown) cannot join a list,
//       and a held stock whose price is below $5 at a month-end is replaced like one that left
//       the fifth. History supplies the price as the close actually printed then (see the
//       script's header); the live site supplies the plain month-end close.
//   C8. Holdings, weights, cost, a stock with no next price: exactly the model portfolio's
//       choices 3 to 7 (src/lib/model-portfolio.ts), applied to each list. AVOID is charged no
//       cost, as registered.
//   C9. Typical 20-session move: the standard deviation (divide by n - 1) of the daily
//       close-to-close log returns over the last 250 sessions (at least 40 returns needed,
//       else no stop), times sqrt(20). Stop = entry x exp(-2.5 x typical move): the close at
//       which the stock is down 2.5 typical moves from entry, measured in log terms so the stop
//       is always above zero. A stop is hit when a daily close is at or below it.
//   C10. Sizing by risk (reported only): each pick's amount in proportion to 1 / its typical
//        move, scaled to the same total; a pick with no typical move gets the equal amount and
//        the rest share what remains.
import { cutoffs, drift, MODEL_RULE, monthsBetween, type GapStats, type Holding, type HoldingStats, type PlaceboSummary } from "./model-portfolio.ts";

export const PICKS_RULE = {
  registerId: "2026-12-02-picks-engine",
  readings: 9,
  lookback: 36,
  penalty: 1.0,
  slots: 20,
  keepShare: 0.2,
  maxPerSector: 5,
  minPrice: 5,
  cost: 0.001,
  doubleCost: 0.002,
  /** The register's data field: the complete monthly file "2001 on". No earlier close enters any reading. */
  dataFrom: "2001-01",
  startMonth: "2006-01",
  shuffles: 200,
  seed: 20261202,
  passT: 2,
  placeboBeat: 0.95,
  placeboVoidShare: 0.1,
  minHalfMonths: 24,
  recentMonths: 60,
  stopMultiple: 2.5,
  stopSessions: 20,
  stopWindow: 250,
  stopMinReturns: 40,
  otherSector: MODEL_RULE.otherSector,
} as const;

/** The nine readings in register order, in plain words. */
export const READINGS: Array<{ id: string; label: string }> = [
  { id: "ret12", label: "Gain over the 12 months ending a month ago" },
  { id: "ret6", label: "Gain over the 6 months ending a month ago" },
  { id: "ret1", label: "Last month's gain" },
  { id: "swing", label: "How much it swung month to month over the last year" },
  { id: "belowHigh", label: "How far below its 12-month high it sits" },
  { id: "upShare", label: "Share of the last 12 months that were up" },
  { id: "deepFall", label: "Deepest fall inside the last 12 months" },
  { id: "vsSector", label: "Its 12-month gain against its sector's average" },
  { id: "ret13to36", label: "Gain from three years ago to one year ago" },
];

const K = PICKS_RULE.readings;
const SQRT12 = Math.sqrt(12);

const ok = (x: number | null | undefined): x is number => x != null && Number.isFinite(x) && x > 0;

export const sectorName = (s: string | null | undefined) => (s && s.trim() ? s : PICKS_RULE.otherSector);

/**
 * The nine readings of one stock at month index i, with reading 8 still the plain 12-month gain
 * (the sector average is taken off in monthReadings). null unless all 37 closes i-36..i exist.
 */
export function stockReadings(c: ArrayLike<number | null>, i: number): Float64Array | null {
  if (i < PICKS_RULE.lookback) return null;
  for (let k = i - PICKS_RULE.lookback; k <= i; k++) if (!ok(c[k])) return null;
  const at = (k: number) => c[k] as number;
  const out = new Float64Array(K);
  out[0] = at(i - 1) / at(i - 13) - 1;
  out[1] = at(i - 1) / at(i - 7) - 1;
  out[2] = at(i) / at(i - 1) - 1;
  let sum = 0;
  let sumSq = 0;
  let ups = 0;
  for (let k = i - 11; k <= i; k++) {
    const r = at(k) / at(k - 1) - 1;
    sum += r;
    sumSq += r * r;
    if (r > 0) ups += 1;
  }
  out[3] = Math.sqrt(Math.max(0, sumSq / 12 - (sum / 12) ** 2));
  let high = 0;
  let deepest = 0;
  for (let k = i - 12; k <= i; k++) {
    high = Math.max(high, at(k));
    deepest = Math.max(deepest, 1 - at(k) / high);
  }
  out[4] = 1 - at(i) / high;
  out[5] = ups / 12;
  out[6] = deepest;
  out[7] = at(i) / at(i - 12) - 1;
  out[8] = at(i - 12) / at(i - 36) - 1;
  return out;
}

export type MonthReadings = {
  /** Index into the caller's stock list of each scored stock, in the caller's order. */
  index: number[];
  /** Raw readings, row-major, index.length x 9. */
  raw: Float64Array;
};

/** Every scorable stock's nine readings at month index i, reading 8 net of its sector's average. */
export function monthReadings(closes: ReadonlyArray<ArrayLike<number | null>>, sectors: ReadonlyArray<string>, i: number): MonthReadings {
  const index: number[] = [];
  const rows: Float64Array[] = [];
  closes.forEach((c, s) => {
    const r = stockReadings(c, i);
    if (r) {
      index.push(s);
      rows.push(r);
    }
  });
  const sum = new Map<string, number>();
  const count = new Map<string, number>();
  index.forEach((s, k) => {
    const sec = sectorName(sectors[s]);
    sum.set(sec, (sum.get(sec) ?? 0) + rows[k][7]);
    count.set(sec, (count.get(sec) ?? 0) + 1);
  });
  const raw = new Float64Array(index.length * K);
  index.forEach((s, k) => {
    const sec = sectorName(sectors[s]);
    rows[k][7] -= (sum.get(sec) as number) / (count.get(sec) as number);
    raw.set(rows[k], k * K);
  });
  return { index, raw };
}

/** Ranks 0 to 1 of n values (ties averaged). Fewer than 2 values gives null. */
export function rank01(values: ArrayLike<number>): Float64Array | null {
  const n = values.length;
  if (n < 2) return null;
  const order = Array.from({ length: n }, (_, k) => k).sort((a, b) => values[a] - values[b]);
  const out = new Float64Array(n);
  let k = 0;
  while (k < n) {
    let j = k;
    while (j + 1 < n && values[order[j + 1]] === values[order[k]]) j++;
    const r = (k + j) / 2 / (n - 1);
    for (let m = k; m <= j; m++) out[order[m]] = r;
    k = j + 1;
  }
  return out;
}

/** The fixed standardisation of a 0-to-1 rank (choice C3). */
export const standardise = (rank: number) => (rank - 0.5) * SQRT12;

/** Standardised ranks of each column of a row-major n x k matrix. */
export function standardisedRanks(raw: Float64Array, n: number, k: number = K): Float64Array | null {
  if (n < 2) return null;
  const z = new Float64Array(n * k);
  const col = new Float64Array(n);
  for (let j = 0; j < k; j++) {
    for (let r = 0; r < n; r++) col[r] = raw[r * k + j];
    const rk = rank01(col) as Float64Array;
    for (let r = 0; r < n; r++) z[r * k + j] = standardise(rk[r]);
  }
  return z;
}

// ---------------------------------------------------------------- the fit

/** The fit's sufficient statistics: plain sums over stock-months (choice C3). */
export type FitStats = {
  k: number;
  n: number;
  sy: number;
  syy: number;
  sz: number[];
  /** Z'Z, row-major k x k. */
  zz: number[];
  zy: number[];
  /** The newest feature month whose rows are in the sums, "YYYY-MM", or null when empty. */
  through: string | null;
};

export function emptyStats(k: number = K): FitStats {
  return { k, n: 0, sy: 0, syy: 0, sz: new Array(k).fill(0), zz: new Array(k * k).fill(0), zy: new Array(k).fill(0), through: null };
}

/** The sums of one batch of rows (row-major z, n x k, and y). */
export function rowStats(z: ArrayLike<number>, y: ArrayLike<number>, n: number, k: number = K, month: string | null = null): FitStats {
  const s = emptyStats(k);
  s.n = n;
  s.through = month;
  for (let r = 0; r < n; r++) {
    const yr = y[r];
    s.sy += yr;
    s.syy += yr * yr;
    const o = r * k;
    for (let a = 0; a < k; a++) {
      const za = z[o + a];
      s.sz[a] += za;
      s.zy[a] += za * yr;
      for (let b = a; b < k; b++) s.zz[a * k + b] += za * z[o + b];
    }
  }
  for (let a = 0; a < k; a++) for (let b = 0; b < a; b++) s.zz[a * k + b] = s.zz[b * k + a];
  return s;
}

/** a + b, as a new object. `through` is the later of the two. */
export function addStats(a: FitStats, b: FitStats): FitStats {
  if (a.k !== b.k) throw new Error("stats of different widths");
  const later = a.through == null ? b.through : b.through == null ? a.through : a.through > b.through ? a.through : b.through;
  return {
    k: a.k,
    n: a.n + b.n,
    sy: a.sy + b.sy,
    syy: a.syy + b.syy,
    sz: a.sz.map((v, j) => v + b.sz[j]),
    zz: a.zz.map((v, j) => v + b.zz[j]),
    zy: a.zy.map((v, j) => v + b.zy[j]),
    through: later,
  };
}

/** Solve A x = b for a symmetric positive-definite k x k A (row-major) by Cholesky. */
export function choleskySolve(A: ArrayLike<number>, b: ArrayLike<number>, k: number): number[] {
  const L = new Float64Array(k * k);
  for (let i = 0; i < k; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i * k + j];
      for (let m = 0; m < j; m++) s -= L[i * k + m] * L[j * k + m];
      if (i === j) {
        if (!(s > 0)) throw new Error("matrix is not positive definite");
        L[i * k + i] = Math.sqrt(s);
      } else L[i * k + j] = s / L[j * k + j];
    }
  }
  const yv = new Float64Array(k);
  for (let i = 0; i < k; i++) {
    let s = b[i];
    for (let m = 0; m < i; m++) s -= L[i * k + m] * yv[m];
    yv[i] = s / L[i * k + i];
  }
  const x = new Array<number>(k).fill(0);
  for (let i = k - 1; i >= 0; i--) {
    let s = yv[i];
    for (let m = i + 1; m < k; m++) s -= L[m * k + i] * x[m];
    x[i] = s / L[i * k + i];
  }
  return x;
}

export type Fit = { weights: number[]; intercept: number; rows: number; through: string | null };

/** The ridge fit from the sums (choice C4). null with no rows. `zy` may be passed to use other targets with the same rows. */
export function solveRidge(s: FitStats, penalty: number = PICKS_RULE.penalty, zy: ArrayLike<number> = s.zy): Fit | null {
  if (s.n < 1) return null;
  const k = s.k;
  const mz = s.sz.map((v) => v / s.n);
  const my = s.sy / s.n;
  const A = new Float64Array(k * k);
  const b = new Float64Array(k);
  for (let a = 0; a < k; a++) {
    b[a] = zy[a] - s.n * mz[a] * my;
    for (let c = 0; c < k; c++) A[a * k + c] = s.zz[a * k + c] - s.n * mz[a] * mz[c] + (a === c ? penalty : 0);
  }
  const weights = choleskySolve(A, b, k);
  const intercept = my - weights.reduce((acc, w, j) => acc + w * mz[j], 0);
  return { weights, intercept, rows: s.n, through: s.through };
}

/** Scores of n stocks from their standardised ranks (row-major n x k). */
export function scoreRows(z: ArrayLike<number>, n: number, fit: Fit): Float64Array {
  const k = fit.weights.length;
  const out = new Float64Array(n);
  for (let r = 0; r < n; r++) {
    let s = fit.intercept;
    for (let j = 0; j < k; j++) s += fit.weights[j] * z[r * k + j];
    out[r] = s;
  }
  return out;
}

/**
 * One finished feature month's rows for the sums: the standardised ranks at month index i and
 * the standardised rank of each stock's return from i to i + 1, among stocks with both.
 * Needs the close at i + 1, so it is added at month-end i + 1 at the earliest.
 */
export function monthRows(closes: ReadonlyArray<ArrayLike<number | null>>, sectors: ReadonlyArray<string>, i: number): { index: number[]; z: Float64Array; y: Float64Array; n: number } | null {
  const mr = monthReadings(closes, sectors, i);
  const keep: number[] = [];
  const next: number[] = [];
  mr.index.forEach((s, k) => {
    const a = closes[s][i];
    const b = closes[s][i + 1];
    if (ok(a) && ok(b)) {
      keep.push(k);
      next.push(b / a - 1);
    }
  });
  if (keep.length < 2) return null;
  const n = keep.length;
  const raw = new Float64Array(n * K);
  keep.forEach((k, r) => raw.set(mr.raw.subarray(k * K, k * K + K), r * K));
  const z = standardisedRanks(raw, n) as Float64Array;
  const yr = rank01(next) as Float64Array;
  const y = new Float64Array(n);
  for (let r = 0; r < n; r++) y[r] = standardise(yr[r]);
  return { index: keep.map((k) => mr.index[k]), z, y, n };
}

export type Scored = { symbol: string; sector: string; score: number; price: number | null; /** Each reading's rank 0 to 1, register order. */ ranks: number[] };

/** Every scorable stock at month index i, scored with `fit`, best first (ties by symbol A to Z). */
export function scoreMonth(
  stocks: ReadonlyArray<{ symbol: string; sector: string | null | undefined; closes: ArrayLike<number | null>; price?: number | null }>,
  i: number,
  fit: Fit,
): Scored[] {
  const closes = stocks.map((s) => s.closes);
  const sectors = stocks.map((s) => sectorName(s.sector));
  const mr = monthReadings(closes, sectors, i);
  const n = mr.index.length;
  if (n < 2) return [];
  const z = standardisedRanks(mr.raw, n) as Float64Array;
  const scores = scoreRows(z, n, fit);
  const out: Scored[] = mr.index.map((s, r) => ({
    symbol: stocks[s].symbol,
    sector: sectors[s],
    score: scores[r],
    price: stocks[s].price !== undefined ? (stocks[s].price ?? null) : ok(stocks[s].closes[i]) ? (stocks[s].closes[i] as number) : null,
    ranks: Array.from({ length: K }, (_, j) => z[r * K + j] / SQRT12 + 0.5),
  }));
  return sortScored(out);
}

/** Best first; ties by symbol A to Z (choice C6). */
export function sortScored<T extends { symbol: string; score: number }>(list: T[]): T[] {
  return list.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0));
}

// ---------------------------------------------------------------- the lists

export type Side = "buy" | "avoid";
export type Candidate = { symbol: string; sector: string; score: number; price: number | null };
export type ListSell = { symbol: string; sector: string; bought: string; monthsHeld: number; place: number | null; reason: string };
export type ListBuy = { symbol: string; sector: string; place: number; reason: string };
export type ListStep = {
  month: string;
  side: Side;
  holdings: Holding[];
  sells: ListSell[];
  buys: ListBuy[];
  changed: boolean;
  turnover: number;
  cost: number;
  ranked: number;
  fifth: number;
};

const priceOk = (p: number | null | undefined) => p != null && Number.isFinite(p) && p >= PICKS_RULE.minPrice;

/**
 * One month-end of one list. `ranked` is every scored stock, best score first; BUY reads it from
 * the top, AVOID from the bottom. `prev` is the list as it stands at this month-end (weights moved
 * by the month's prices).
 */
export function stepList(prev: Holding[], ranked: ReadonlyArray<Candidate>, month: string, side: Side, costRate: number = side === "buy" ? PICKS_RULE.cost : 0): ListStep {
  const n = ranked.length;
  const at = side === "buy" ? (k: number) => ranked[k] : (k: number) => ranked[n - 1 - k];
  const { topFifth: fifth } = cutoffs(n);
  const where = side === "buy" ? "top fifth" : "bottom fifth";
  const heldNow = new Map(prev.map((h) => [h.symbol, h]));
  const keptSet = new Set<string>();
  const lowPrice = new Map<string, number>();
  for (let k = 0; k < Math.min(fifth, n); k++) {
    const c = at(k);
    if (!heldNow.has(c.symbol)) continue;
    if (priceOk(c.price)) keptSet.add(c.symbol);
    else lowPrice.set(c.symbol, k + 1);
  }
  const kept: Holding[] = [];
  const sells: ListSell[] = [];
  for (const h of prev) {
    if (keptSet.has(h.symbol)) {
      kept.push(h);
      continue;
    }
    let place: number | null = lowPrice.get(h.symbol) ?? null;
    if (place == null) {
      for (let k = 0; k < n; k++)
        if (at(k).symbol === h.symbol) {
          place = k + 1;
          break;
        }
    }
    const reason =
      place == null
        ? "It could not be scored this month (a gap in its prices), so it no longer counts as in the list's fifth."
        : lowPrice.has(h.symbol)
          ? `Its price fell under $${PICKS_RULE.minPrice}, and stocks under $${PICKS_RULE.minPrice} are left out.`
          : `It left the ${where} of the scores: place ${place} of ${n}, and the ${where} ends at ${fifth}.`;
    sells.push({ symbol: h.symbol, sector: h.sector, bought: h.bought, monthsHeld: monthsBetween(h.bought, month), place, reason });
  }
  const perSector = new Map<string, number>();
  for (const h of kept) perSector.set(h.sector, (perSector.get(h.sector) ?? 0) + 1);
  const held = new Set(kept.map((h) => h.symbol));
  const buys: ListBuy[] = [];
  let free = PICKS_RULE.slots - kept.length;
  for (let k = 0; k < n && free > 0; k++) {
    const c = at(k);
    if (held.has(c.symbol) || !priceOk(c.price)) continue;
    const s = perSector.get(c.sector) ?? 0;
    if (s >= PICKS_RULE.maxPerSector) continue;
    perSector.set(c.sector, s + 1);
    held.add(c.symbol);
    buys.push({
      symbol: c.symbol,
      sector: c.sector,
      place: k + 1,
      reason: side === "buy" ? `Filled a free place: the highest score not already listed (place ${k + 1}).` : `Filled a free place: the lowest score not already listed (place ${k + 1} from the bottom).`,
    });
    free -= 1;
  }
  const changed = sells.length > 0 || buys.length > 0;
  const next: Holding[] = [...kept.map((h) => ({ ...h })), ...buys.map((b) => ({ symbol: b.symbol, sector: b.sector, bought: month, weight: 0 }))];
  if (changed && next.length) for (const h of next) h.weight = 1 / next.length;
  let turnover = 0;
  if (changed) {
    const old = new Map(prev.map((h) => [h.symbol, h.weight]));
    const now = new Map(next.map((h) => [h.symbol, h.weight]));
    for (const s of new Set([...old.keys(), ...now.keys()])) turnover += Math.abs((now.get(s) ?? 0) - (old.get(s) ?? 0));
  }
  return { month, side, holdings: next, sells, buys, changed, turnover, cost: costRate * turnover, ranked: n, fifth };
}

export { drift };

// ---------------------------------------------------------------- stops and sizes

/** The typical 20-session move from daily closes, oldest first (choice C9). null when too few. */
export function typicalMove(daily: ReadonlyArray<number | null>): number | null {
  const closes = daily.filter(ok).slice(-(PICKS_RULE.stopWindow + 1));
  const r: number[] = [];
  for (let k = 1; k < closes.length; k++) r.push(Math.log(closes[k] / closes[k - 1]));
  if (r.length < PICKS_RULE.stopMinReturns) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  const v = r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v) * Math.sqrt(PICKS_RULE.stopSessions);
}

/** The stop: the close 2.5 typical moves below entry (choice C9). null without a typical move. */
export function stopLevel(entry: number, move: number | null): number | null {
  if (!ok(entry) || move == null || !Number.isFinite(move)) return null;
  return entry * Math.exp(-PICKS_RULE.stopMultiple * move);
}

/** The first daily close at or below the stop, or -1. */
export function stopHitAt(dailyAfterEntry: ReadonlyArray<number | null>, stop: number | null): number {
  if (stop == null) return -1;
  for (let k = 0; k < dailyAfterEntry.length; k++) {
    const c = dailyAfterEntry[k];
    if (c != null && Number.isFinite(c) && c <= stop) return k;
  }
  return -1;
}

/** Equal amounts: the total split evenly. */
export function equalSizes(total: number, count: number): number[] {
  return count > 0 ? new Array(count).fill(total / count) : [];
}

/** Sizing by risk, reported only (choice C10): amounts in proportion to 1 / typical move. */
export function riskSizes(total: number, moves: ReadonlyArray<number | null>): number[] {
  const n = moves.length;
  if (!n) return [];
  const equal = total / n;
  const missing = moves.filter((m) => m == null || !(m > 0)).length;
  const rest = total - missing * equal;
  const inv = moves.map((m) => (m != null && m > 0 ? 1 / m : 0));
  const sum = inv.reduce((a, b) => a + b, 0);
  return moves.map((m, k) => (m != null && m > 0 ? (sum > 0 ? (rest * inv[k]) / sum : equal) : equal));
}

// ---------------------------------------------------------------- the results file

export type PicksVerdict = "PASS ON HISTORY" | "NO EDGE" | "VOID";

export type SideCurve = { yearly: number; swing: number; worstFall: number };
export type SideBlock = {
  months: number;
  from: string | null;
  to: string | null;
  list: SideCurve;
  average: SideCurve;
  /** BUY: list minus average. AVOID: average minus list. */
  gap: GapStats;
  /** Share of months the list did what it is for (BUY ahead, AVOID behind). */
  ahead: number;
  /** Share of picks begun in this block that beat the average stock over their holding (AVOID: trailed it). */
  hitRate: number | null;
  /** Share of picks begun in this block that trailed the average stock over their holding (AVOID: beat it). */
  missRate: number | null;
  /** Share of picks begun in this block whose own price fell over their holding. */
  lostMoney: number | null;
  picks: number;
  tradesPerYear: number;
  holding: HoldingStats;
  /** BUY only: the same block at double cost. */
  doubleCost: { list: SideCurve; gap: GapStats } | null;
};

export type SideResult = {
  side: Side;
  verdict: PicksVerdict;
  why: string;
  headline: string;
  whole: SideBlock;
  first: SideBlock;
  second: SideBlock;
  recent: SideBlock;
  /** BUY only. */
  doubleCostClearsBar: boolean | null;
  placebo: (PlaceboSummary & { medianGap: number | null }) | null;
};

export type SingleReading = {
  id: string;
  label: string;
  buyGap: number;
  buyFirstT: number;
  buySecondT: number;
  buyClears: boolean;
  avoidGap: number;
  avoidFirstT: number;
  avoidSecondT: number;
  avoidClears: boolean;
};

export type ListEntry = { symbol: string; sector: string; bought: string; score: number; place: number; price: number | null };

export type PicksResults = {
  registerId: string;
  generatedAt: string;
  source: string;
  stocks: number;
  from: string | null;
  to: string | null;
  split: string | null;
  seed: number;
  cost: number;
  verdicts: { buy: PicksVerdict; avoid: PicksVerdict };
  why: { buy: string; avoid: string };
  headline: { buy: string; avoid: string };
  /** "What the model ranks highest" unless BUY passed on history. */
  buyHeading: string;
  buy: SideResult | null;
  avoid: SideResult | null;
  singles: SingleReading[];
  /** The fitted weights at each month-end, register order, rounded. */
  weights: Array<{ month: string; w: number[] }>;
  findings: string[];
  survivorNote: string;
  sectorNote: string;
  notes: string[];
  choices: string[];
  /** The sums the live site continues from: add each newly finished month with monthRows, then solveRidge. */
  stats: FitStats;
  /** The month-end at which these sums were last used to score (the last finished month). */
  statsUsedAt: string | null;
  /** The lists the rule held when history ended, best place first. */
  lastLists: { asOf: string | null; buy: ListEntry[]; avoid: ListEntry[] };
};

/** The plain words for each verdict, first line of anything that shows a result. */
export const VERDICT_WORDS: Record<Side, Record<PicksVerdict, string>> = {
  buy: {
    "PASS ON HISTORY": "On history, flattered by missing failed companies, the model's highest-ranked stocks beat the average stock on its registered test.",
    "NO EDGE": "On history, the model's highest-ranked stocks did not beat the average stock on its registered test.",
    VOID: "There is no valid history result for the model's highest-ranked stocks.",
  },
  avoid: {
    "PASS ON HISTORY": "On history, flattered by missing failed companies, the model's lowest-ranked stocks trailed the average stock on its registered test.",
    "NO EDGE": "On history, the model's lowest-ranked stocks did not trail the average stock on its registered test.",
    VOID: "There is no valid history result for the model's lowest-ranked stocks.",
  },
};
