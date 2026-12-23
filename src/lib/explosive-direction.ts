// Up or down after an explosive move (owner 2026-12-07: "Take all data we have that goes on sentiment and fundamentals
// and anything else that might matter to determine if something will go up or down. Upgrade this"). Register entries
// 2026-12-07-explosive-direction-vote-history (a vote of readings with fixed signs) and
// 2026-12-07-explosive-direction-logit-history (a walk-forward regularised logistic on the same readings), both
// conditioned on the list's own unusual-move rule. Pure arithmetic: no network, no database, no clock.
// scripts/backtest-explosive-direction.mjs scores history with it; the Explosive tab's assets list reads each row's
// readings with it, so the page and the test use the same lines. Nothing here is advice.
import { correctionSentence } from "./sig1/correction.ts";
import { dailySd, mom12_1, ret, rvolAt, type AssetReading, type Bars } from "./explosive-v3.ts";
import { percentileOf } from "./sentiment-gauges.ts";

export const VOTE_ID = "2026-12-07-explosive-direction-vote-history";
export const LOGIT_ID = "2026-12-07-explosive-direction-logit-history";
/** 2026-12-07-explosive-direction-trend-agree-history: call only when the 3-month trend and the 12-1 momentum agree. */
export const TREND_ID = "2026-12-07-explosive-direction-trend-agree-history";
/** That entry's horizons (bars after the event). */
export const TREND_HORIZONS = [10, 20] as const;

/** The registered lines. A test checks the register text names them. */
export const DIR_RULE = Object.freeze({
  eventMove: 2,
  eventVolume: 2,
  volumeDays: 30,
  sdDays: 20,
  yearEdgeHigh: 0.98,
  yearEdgeLow: 0.02,
  yearDays: 365,
  yearSpanDays: 300,
  minBars: 272,
  placeHigh: 0.8,
  placeLow: 0.2,
  stretch: 3,
  fearWindow: 756,
  fearMin: 252,
  fearHigh: 0.9,
  fearLow: 0.1,
  horizons: [1, 5, 10] as const,
  shownHorizon: 5,
  costCoin: 0.003,
  costFutures: 0.001,
  judgeFrom: "2024-07-01",
  cutoff: "2026-12-01",
  minCalled: 150,
  minMonths: 18,
  nwLags: 3,
  tMin: 1.96,
  placeboDraws: 1000,
  placeboSeed: 20261207,
  placeboP: 0.025,
  bhQ: 0.05,
  lambda: 10,
  minTrain: 200,
});

export type DirClass = "coin" | "commodity" | "currency" | "index" | "rates";
export const DIR_CLASSES: readonly DirClass[] = ["coin", "commodity", "currency", "index", "rates"];
export type Horizon = (typeof DIR_RULE.horizons)[number];

export type RId = "trend3m" | "year12" | "place52" | "stretch" | "volume" | "fear";
export const READING_IDS: readonly RId[] = ["trend3m", "year12", "place52", "stretch", "volume", "fear"];

/** Plain names first; `line` is the registered rule, `source` where the page reads it live. */
export const READING_WORDS: Record<RId, { name: string; line: string; source: string; kind: string }> = {
  trend3m: { name: "3-month trend", line: "Up over the last 63 bars points up; down points down", source: "daily chart (breakout collector)", kind: "trend" },
  year12: { name: "Year's momentum", line: "12-month gain leaving out the last month: positive points up, negative down", source: "daily chart (breakout collector)", kind: "momentum" },
  place52: { name: "Place in the year", line: "In the top fifth of its year's range points up, bottom fifth down (futures and currencies)", source: "a year of Yahoo daily closes", kind: "trend" },
  stretch: { name: "Over-stretched move", line: "A day's move of 3+ times its usual (250-day) daily swing points the other way (a pull-back)", source: "the day's move against the daily chart's usual swing", kind: "the move" },
  volume: { name: "Volume confirms", line: "Trading picking up (5-day volume 1.5x its 20/50/100-day usual) points the way of the move (coins)", source: "daily chart volume (breakout collector)", kind: "volume" },
  fear: { name: "Market fear (VIX)", line: "VIX in the top tenth of its last 3 years points up (fear has tended to fade), bottom tenth down; no sign for currencies and rates", source: "Cboe VIX via Yahoo (Sentiment tab)", kind: "sentiment" },
};

export type Vote = 1 | -1 | 0;
export type Votes = Record<RId, Vote | null>;

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Sample sd of the n daily log returns ending at i (the Futures tab's 20-day realized volatility / sqrt(252)). */
export function sdLog(c: ArrayLike<number>, i: number, n: number = DIR_RULE.sdDays): number {
  if (i - n < 0) return NaN;
  const r: number[] = [];
  for (let k = i - n + 1; k <= i; k++) r.push(Math.log(c[k] / c[k - 1]));
  if (!r.every(fin)) return NaN;
  const m = r.reduce((s, x) => s + x, 0) / n;
  return Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / (n - 1));
}

const DAY_MS = 86_400_000;
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Place of close i in the closes of the 365 calendar days to day i (null without a close 300+ days back), as changesFrom. */
export function place52At(c: ArrayLike<number>, days: readonly string[], i: number): number | null {
  const t = dayMs(days[i]);
  let lo = Infinity;
  let hi = -Infinity;
  let first = t;
  for (let k = i; k >= 0; k--) {
    const tk = dayMs(days[k]);
    if (tk < t - DIR_RULE.yearDays * DAY_MS) break;
    first = tk;
    lo = Math.min(lo, c[k]);
    hi = Math.max(hi, c[k]);
  }
  if (first > t - DIR_RULE.yearSpanDays * DAY_MS || !(hi > lo)) return null;
  return (c[i] - lo) / (hi - lo);
}

/** The list's own rule at the close of bar i: the move's sign when it is an event, else 0. */
export function eventAt(cls: DirClass, c: ArrayLike<number>, v: ArrayLike<number> | null, days: readonly string[], i: number): 1 | -1 | 0 {
  if (i < 1 || i + 1 < DIR_RULE.minBars) return 0;
  const r1 = c[i] / c[i - 1] - 1;
  if (!fin(r1) || r1 === 0) return 0;
  const s: 1 | -1 = r1 > 0 ? 1 : -1;
  if (cls === "coin") {
    if (!v || i - DIR_RULE.volumeDays < 0) return 0;
    let sum = 0;
    for (let k = i - DIR_RULE.volumeDays; k <= i - 1; k++) {
      if (!fin(v[k])) return 0;
      sum += v[k];
    }
    const avg = sum / DIR_RULE.volumeDays;
    return avg > 0 && fin(v[i]) && v[i] >= DIR_RULE.eventVolume * avg ? s : 0;
  }
  const sd = sdLog(c, i);
  if (fin(sd) && sd > 0 && Math.abs(Math.log(c[i] / c[i - 1])) >= DIR_RULE.eventMove * sd) return s;
  const p = place52At(c, days, i);
  return p != null && (p >= DIR_RULE.yearEdgeHigh || p <= DIR_RULE.yearEdgeLow) ? s : 0;
}

/** The raw values the votes and the logistic's features read; null where not read. */
export type DirInputs = {
  cls: DirClass;
  /** The day's move (close to close; the page's coin change is a rolling 24 hours). */
  r1: number | null;
  r63: number | null;
  mom12: number | null;
  place52: number | null;
  /** 250-day sd of daily log returns (explosive-v3 dailySd). */
  sd250: number | null;
  rvol: boolean | null;
  /** VIX percentile among its previous 756 closes. */
  vixPct: number | null;
};

const FEAR_CLASSES = new Set<DirClass>(["coin", "commodity", "index"]);

/** Each reading's vote, with the registered signs. */
export function votesOf(x: DirInputs): Votes {
  const s = fin(x.r1) && x.r1 !== 0 ? (x.r1 > 0 ? 1 : -1) : null;
  const sign = (y: number | null): Vote | null => (!fin(y) ? null : y > 0 ? 1 : y < 0 ? -1 : 0);
  const place: Vote | null = x.cls === "coin" || !fin(x.place52) ? null : x.place52 >= DIR_RULE.placeHigh ? 1 : x.place52 <= DIR_RULE.placeLow ? -1 : 0;
  const stretch: Vote | null = s == null || !fin(x.sd250) || !(x.sd250 > 0) ? null : Math.abs(Math.log(1 + (x.r1 as number))) >= DIR_RULE.stretch * x.sd250 ? (-s as Vote) : 0;
  const volume: Vote | null = x.cls !== "coin" || x.rvol == null || s == null ? null : x.rvol ? (s as Vote) : 0;
  const fear: Vote | null = !FEAR_CLASSES.has(x.cls) || !fin(x.vixPct) ? null : x.vixPct >= DIR_RULE.fearHigh ? 1 : x.vixPct < DIR_RULE.fearLow ? -1 : 0;
  return { trend3m: sign(x.r63), year12: sign(x.mom12), place52: place, stretch, volume, fear };
}

export type Tally = { up: number; down: number; flat: number; notRead: number; call: Vote; margin: number };

/** Whether a reading has a declared sign for the class (place in the year: not coins; volume: coins only; fear: not currencies or rates). */
export function applies(cls: DirClass, id: RId): boolean {
  if (id === "place52") return cls !== "coin";
  if (id === "volume") return cls === "coin";
  if (id === "fear") return FEAR_CLASSES.has(cls);
  return true;
}

/** The tally; with `cls`, a reading that does not apply to the class is not counted as "not read" (the call is the same). */
export function tallyOf(v: Votes, cls?: DirClass): Tally {
  let up = 0;
  let down = 0;
  let flat = 0;
  let notRead = 0;
  for (const id of READING_IDS) {
    if (cls && !applies(cls, id)) continue;
    const x = v[id];
    if (x == null) notRead++;
    else if (x > 0) up++;
    else if (x < 0) down++;
    else flat++;
  }
  return { up, down, flat, notRead, call: up > down ? 1 : down > up ? -1 : 0, margin: Math.abs(up - down) };
}

/** The logistic's features (registered order f1..f7); null where not read (the fit fills the training mean). */
export function featuresOf(x: DirInputs): Array<number | null> {
  const s = fin(x.r1) && x.r1 !== 0 ? (x.r1 > 0 ? 1 : -1) : 0;
  return [
    fin(x.r63) ? s * x.r63 : null,
    fin(x.mom12) ? s * x.mom12 : null,
    x.cls === "coin" ? 0 : fin(x.place52) ? s * (x.place52 - 0.5) : null,
    fin(x.r1) && fin(x.sd250) && x.sd250 > 0 ? Math.abs(Math.log(1 + x.r1)) / x.sd250 : null,
    x.cls === "coin" ? (x.rvol == null ? null : x.rvol ? 1 : 0) : 0,
    FEAR_CLASSES.has(x.cls) ? (fin(x.vixPct) ? s * (x.vixPct - 0.5) : null) : 0,
    s,
  ];
}

/** What a market's own bars (and the VIX percentile) say at bar i, for the history test. */
export function inputsAt(cls: DirClass, b: Bars, days: readonly string[], i: number, vixPct: number | null): DirInputs {
  const c = b.c;
  const nn = (y: number) => (fin(y) ? y : null);
  return {
    cls,
    r1: nn(c[i] / c[i - 1] - 1),
    r63: nn(ret(c, i, 63)),
    mom12: nn(mom12_1(c, i)),
    place52: cls === "coin" ? null : place52At(c, days, i),
    sd250: nn(dailySd(c, i)),
    rvol: cls === "coin" ? rvolAt(b, i) : null,
    vixPct,
  };
}

/** The VIX close's percentile among its previous 756 closes (null with fewer than 252), as the Sentiment tab. */
export function vixPctAt(vix: readonly number[], k: number): number | null {
  const prior = vix.slice(Math.max(0, k - DIR_RULE.fearWindow), k).filter(fin);
  return prior.length >= DIR_RULE.fearMin && fin(vix[k]) ? percentileOf(prior, vix[k]) : null;
}

/** The page's inputs for one row: its day's move, its round-3 reading (collector) and the VIX percentile. */
export function liveInputs(cls: DirClass, d1: number | null, place52: number | null, reading: AssetReading | null | undefined, vixPct: number | null): DirInputs {
  return {
    cls,
    r1: fin(d1) ? d1 : null,
    r63: reading?.r63 ?? null,
    mom12: reading?.mom12 ?? null,
    place52: cls === "coin" ? null : fin(place52) ? place52 : null,
    sd250: reading?.sd ?? null,
    rvol: cls === "coin" ? (reading?.rvol ?? null) : null,
    vixPct: fin(vixPct) ? vixPct : null,
  };
}

/**
 * The trend-agreement call (TREND_ID): the sign of the 3-month trend when the 12-1 month momentum has the same sign,
 * else no call (0). Time-series momentum: a market's own 1-12 month trend tends to persist for weeks. No fitted weight;
 * the day's move is not an input.
 */
export function trendAgreeCall(x: Pick<DirInputs, "r63" | "mom12">): Vote {
  if (!fin(x.r63) || !fin(x.mom12)) return 0;
  const a = x.r63 > 0 ? 1 : x.r63 < 0 ? -1 : 0;
  const b = x.mom12 > 0 ? 1 : x.mom12 < 0 ? -1 : 0;
  return a !== 0 && a === b ? a : 0;
}

// ------------------------------------------------------------------ the logistic (walk-forward, L2)

export type Fit = { mean: number[]; sd: number[]; beta: number[]; n: number; base: number };

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** L2-regularised logistic by Newton's method on standardised features; a feature with sd 0 is dropped (beta 0). */
export function fitLogit(X: ReadonlyArray<ReadonlyArray<number | null>>, y: readonly number[], lambda: number = DIR_RULE.lambda): Fit {
  const n = X.length;
  const p = X[0]?.length ?? 0;
  const mean = new Array(p).fill(0);
  const sd = new Array(p).fill(0);
  for (let j = 0; j < p; j++) {
    const vals = X.map((r) => r[j]).filter(fin) as number[];
    mean[j] = vals.length ? vals.reduce((s, x) => s + x, 0) / vals.length : 0;
    const v = vals.length > 1 ? vals.reduce((s, x) => s + (x - mean[j]) ** 2, 0) / (vals.length - 1) : 0;
    sd[j] = Math.sqrt(v);
  }
  const keep = sd.map((s) => s > 0);
  const Z = X.map((r) => [1, ...r.map((x, j) => (keep[j] ? ((fin(x) ? x : mean[j]) - mean[j]) / sd[j] : 0))]);
  const d = p + 1;
  const beta = new Array(d).fill(0);
  const base = n ? y.reduce((s, v) => s + v, 0) / n : 0.5;
  beta[0] = Math.log(Math.min(0.999, Math.max(0.001, base)) / (1 - Math.min(0.999, Math.max(0.001, base))));
  for (let it = 0; it < 50; it++) {
    const g = new Array(d).fill(0);
    const H = Array.from({ length: d }, () => new Array(d).fill(0));
    for (let i = 0; i < n; i++) {
      const z = Z[i];
      let eta = 0;
      for (let j = 0; j < d; j++) eta += beta[j] * z[j];
      const mu = sigmoid(eta);
      const w = mu * (1 - mu);
      for (let j = 0; j < d; j++) {
        g[j] += (y[i] - mu) * z[j];
        for (let k = j; k < d; k++) H[j][k] += w * z[j] * z[k];
      }
    }
    for (let j = 1; j < d; j++) {
      g[j] -= 2 * lambda * beta[j];
      H[j][j] += 2 * lambda;
    }
    for (let j = 0; j < d; j++) for (let k = 0; k < j; k++) H[j][k] = H[k][j];
    for (let j = 1; j < d; j++) if (!keep[j - 1]) {
      for (let k = 0; k < d; k++) H[j][k] = H[k][j] = 0;
      H[j][j] = 1;
      g[j] = 0;
    }
    const step = solve(H, g);
    if (!step) break;
    let big = 0;
    for (let j = 0; j < d; j++) {
      beta[j] += step[j];
      big = Math.max(big, Math.abs(step[j]));
    }
    if (big < 1e-8) break;
  }
  return { mean, sd, beta, n, base };
}

/** Solves A x = b by Gaussian elimination with partial pivoting; null when singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** The chance the move continues, from a fit. */
export function predictLogit(f: Pick<Fit, "mean" | "sd" | "beta">, x: ReadonlyArray<number | null>): number {
  let eta = f.beta[0];
  for (let j = 0; j < x.length; j++) {
    if (!(f.sd[j] > 0)) continue;
    const v = fin(x[j]) ? (x[j] as number) : f.mean[j];
    eta += f.beta[j + 1] * ((v - f.mean[j]) / f.sd[j]);
  }
  return sigmoid(eta);
}

// ------------------------------------------------------------------ results shape (written by the script)

export type SideStats = { hit: number | null; mean: number | null };
export type DirCell = {
  cls: DirClass;
  h: Horizon;
  events: number;
  called: number;
  months: number;
  upShare: number | null;
  model: SideStats;
  sameWay: SideStats;
  oppositeWay: SideStats;
  coinFlip: SideStats;
  /** Reported only, added after the scoring run: 'always up' on the same events. */
  alwaysUp?: SideStats;
  monthlyMean: number | null;
  nwT: number | null;
  halves: Array<number | null>;
  placeboP: number | null;
  bhP: number | null;
  brier?: { model: number | null; base: number | null; coinFlip?: number | null } | null;
  verdict: "PASSED" | "DID NOT PASS" | "TOO FEW";
  failed: string | null;
};
export type DirByMargin = { cls: DirClass; h: Horizon; margins: Array<{ margin: string; n: number; hit: number | null }> };
export type DirReadingAlone = { cls: DirClass; id: RId; read: number; voted: number; hit: number | null; mean: number | null };
export type DirModelResults = {
  registerId: string;
  verdict: "passed in part" | "did not pass";
  headline: string;
  development: DirCell[];
  judge: DirCell[];
  byMargin?: DirByMargin[];
  alone?: DirReadingAlone[];
  reliability?: Array<{ cls: DirClass; h: Horizon; bins: Array<{ n: number; p: number | null; rate: number | null }>; slope: number | null }>;
  finalFits?: Array<{ cls: DirClass; h: Horizon; fit: Fit | null }>;
  refitMonths?: number;
};
export type DirResults = {
  generatedAt: string;
  entrySha256: Record<string, string>;
  cutoff: string;
  markets: Array<{ id: string; cls: DirClass; from: string; bars: number; events: number }>;
  vote: DirModelResults;
  logit: DirModelResults;
  caveats: string[];
};

/** One (class, horizon) cell of TREND_ID: the earlier cells' figures at 10 or 20 bars, with 'always up' in the pass rule. */
export type TrendCell = Omit<DirCell, "h" | "brier" | "alwaysUp"> & { h: (typeof TREND_HORIZONS)[number]; alwaysUp: SideStats };
export type TrendResults = {
  registerId: string;
  generatedAt: string;
  entrySha256: string;
  cutoff: string;
  verdict: "passed in part" | "did not pass";
  headline: string;
  markets: Array<{ id: string; cls: DirClass; from: string; bars: number; events: number }>;
  development: TrendCell[];
  judge: TrendCell[];
  caveats: string[];
};

// ------------------------------------------------------------------ page words

export const in100 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${Math.round(x * 100)} in 100`);

/** The judged cell the page leads with for a class: a PASSED one (5 days first), else the 5-day cell. */
export function shownCell(cells: readonly DirCell[], cls: DirClass): DirCell | null {
  const mine = cells.filter((c) => c.cls === cls);
  return mine.find((c) => c.verdict === "PASSED" && c.h === DIR_RULE.shownHorizon) ?? mine.find((c) => c.verdict === "PASSED") ?? mine.find((c) => c.h === DIR_RULE.shownHorizon) ?? null;
}

/** Why a row has, or has not, a tested lean: one short reason per row (the long explanation is said once, above the list). */
export type LeadReason = "passed" | "no-event" | "too-new" | "off-list" | "not-read" | "failed" | "untested";
export const REASON_WORDS: Record<LeadReason, string> = {
  passed: "tested lean",
  "no-event": "no unusual move today",
  "too-new": "too new to read",
  "off-list": "outside the tested list",
  "not-read": "readings not read yet",
  failed: "readings failed their test",
  untested: "not tested yet",
};

export type RowLead = { word: string; tone: "up" | "down" | "muted"; trust: "passed" | "no edge" | "untested"; line: string; reason: LeadReason; short: string };

const days = (cls: DirClass, h: number) => `${h} ${cls === "coin" ? (h === 1 ? "day" : "days") : h === 1 ? "session" : "sessions"}`;

/** "3 point up, 1 down, 4 not read". */
export function tallyWords(t: Tally): string {
  const parts = [`${t.up} point up`, `${t.down} down`];
  if (t.flat) parts.push(`${t.flat} no lean`);
  if (t.notRead) parts.push(`${t.notRead} not read`);
  return parts.join(", ");
}

const CLASS_PLURAL: Record<DirClass, string> = { coin: "coins", commodity: "commodities", currency: "currencies", index: "stock indexes", rates: "rates" };

/**
 * The header's one explanation of the failed tests, from the results files (never typed in): the classes no direction
 * test passed for, the vote's 5-day hit rates on them, and the trend-agreement test's verdict.
 */
export function failedTestsLine(vote: DirModelResults | null, logit: DirModelResults | null, trend: Pick<TrendResults, "judge" | "verdict"> | null): string {
  const passedFor = (cls: DirClass) => [vote?.judge, logit?.judge, trend?.judge].some((cells) => (cells ?? []).some((c) => c.cls === cls && c.verdict === "PASSED"));
  const none = DIR_CLASSES.filter((c) => !passedFor(c));
  if (!none.length) return "";
  const names = none.map((c) => CLASS_PLURAL[c]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  const hits = (vote?.judge ?? []).filter((c) => none.includes(c.cls) && c.h === DIR_RULE.shownHorizon && c.model.hit != null).map((c) => c.model.hit as number);
  const span = hits.length ? `; the vote was right ${Math.round(Math.min(...hits) * 100)} to ${Math.round(Math.max(...hits) * 100)} in 100 over 5 days` : "";
  const tr = trend && trend.verdict === "did not pass" ? "; the trend-agreement test (10 and 20 days) did not pass either" : "";
  return `for ${list} no direction test has passed${span}${tr}`;
}

/** A passed logistic cell for the class, with its final fit (null when none passed or no fit was stored). */
export function passedLogit(logit: DirModelResults | null | undefined, cls: DirClass): { cell: DirCell; fit: Pick<Fit, "mean" | "sd" | "beta"> } | null {
  if (!logit) return null;
  const cell = shownCell(logit.judge, cls);
  if (!cell || cell.verdict !== "PASSED") return null;
  const fit = logit.finalFits?.find((f) => f.cls === cls && f.h === cell.h)?.fit ?? null;
  return fit ? { cell, fit } : null;
}

/** Where a row stands against the registered tests' universe (2026-12-07-explosive-direction-*). */
export type LeadScope = {
  /** On the list the tests were scored on (the frozen breakout list's coins and futures); a passed model speaks only there. */
  inScope?: boolean;
  /** Daily bars of history behind the readings (null: unknown). Fewer than DIR_RULE.minBars is "too new". */
  bars?: number | null;
  /** Coins count days, futures and currencies sessions. */
  coin?: boolean;
};

/**
 * The lead column for one row. Up or Down only for a class whose cell PASSED (the logistic's call first, then the
 * vote's), on a market inside the list it was scored on, with its held-out hit rate; otherwise "Can't tell" with one
 * short reason. A row not after an unusual move is outside both tests. The logistic needs the row's trend and usual
 * swing; without them it does not call.
 */
export function rowLead(cls: DirClass, t: Tally, isEvent: boolean, vote: DirModelResults | null, logit: DirModelResults | null = null, x: DirInputs | null = null, scope: LeadScope = {}): RowLead {
  const inScope = scope.inScope ?? true;
  const cant = (reason: LeadReason, line: string, trust: RowLead["trust"], short: string = REASON_WORDS[reason]): RowLead => ({ word: "Can't tell", tone: "muted", trust, line, reason, short });
  if (!vote) return cant("untested", `Readings: ${tallyWords(t)}. The direction test has not been scored.`, "untested");
  const cell = shownCell(vote.judge, cls);
  const lean = t.call > 0 ? `lean up ${t.up} to ${t.down}` : t.call < 0 ? `lean down ${t.down} to ${t.up}` : t.up + t.down ? `are split ${t.up} to ${t.down}` : "point neither way";
  const lg = passedLogit(logit, cls);
  const tooNew = scope.bars != null && scope.bars < DIR_RULE.minBars;
  // Too new says more than "no unusual move": a coin listed weeks ago has no usual volume to be unusual against, and
  // no test reads it either way.
  if (!isEvent && !tooNew) return cant("no-event", `Readings ${lean}. Not after an unusual move today, and the direction tests cover only the days after one.`, "untested");
  const s = x && fin(x.r1) && x.r1 !== 0 ? (x.r1 > 0 ? 1 : -1) : 0;
  if (lg && inScope && !tooNew && x && s && fin(x.r63) && fin(x.sd250)) {
    const p = predictLogit(lg.fit, featuresOf(x));
    if (p !== 0.5) {
      const call = p > 0.5 ? s : -s;
      const always = lg.cell.alwaysUp?.hit;
      return {
        word: call > 0 ? "Up" : "Down",
        tone: call > 0 ? "up" : "down",
        trust: "passed",
        line: `${p > 0.5 ? "The move is more likely to carry on" : "The move is more likely to turn back"} over the next ${days(cls, lg.cell.h)} (chance it carries on ${Math.round(p * 100)} in 100). This model was right ${in100(lg.cell.model.hit)} on held-out months${always != null ? ` ('always up' was right ${in100(always)})` : ""} (${LOGIT_ID}): it passed in part, for this class and horizon only.${correctionSentence(LOGIT_ID)} A small edge, not a promise.`,
        reason: "passed",
        short: `right ${in100(lg.cell.model.hit)} on held-out months, ${days(cls, lg.cell.h)}`,
      };
    }
  }
  if (cell && cell.verdict === "PASSED" && t.call !== 0 && inScope && !tooNew) {
    return {
      word: t.call > 0 ? "Up" : "Down",
      tone: t.call > 0 ? "up" : "down",
      trust: "passed",
      line: `Readings ${lean}. After moves like this, the vote was right ${in100(cell.model.hit)} on held-out months over the next ${days(cls, cell.h)} (${VOTE_ID}). Not a promise.`,
      reason: "passed",
      short: `right ${in100(cell.model.hit)} on held-out months, ${days(cls, cell.h)}`,
    };
  }
  const hit = cell ? ` (right ${in100(cell.model.hit)} over ${days(cls, cell.h)})` : "";
  const trust: RowLead["trust"] = cell ? "no edge" : "untested";
  if (tooNew) {
    const n = scope.bars as number;
    const unit = scope.coin ? (n === 1 ? "day" : "days") : n === 1 ? "session" : "sessions";
    return cant("too-new", `Readings ${lean}. Only ${n} ${unit} of daily history; the direction tests read markets with at least ${DIR_RULE.minBars}.`, isEvent ? trust : "untested", `too new: ${n} ${unit} of history, needs ${DIR_RULE.minBars}`);
  }
  if (lg && !inScope) return cant("off-list", `Readings ${lean}. The model that passed for this kind was scored on the futures of the frozen breakout list; this market was not on it, so it does not speak here.`, "untested");
  if (lg && !(x && fin(x.r63) && fin(x.sd250))) return cant("not-read", `Readings ${lean}. The tested model for this class needs the 3-month trend and the usual swing, not read for it yet.`, "untested");
  if (t.call === 0) return cant("failed", `Readings ${lean}${cell ? `; the vote failed its test${hit}` : ""}.`, trust);
  return cant("failed", `Readings ${lean}, but that lean failed its test${hit}.`, trust);
}
