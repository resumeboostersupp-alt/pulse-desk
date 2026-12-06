// The crypto drivers test's definitions, pure (owner 2026-12-06: the ten crypto price drivers, "factor it into each
// crypto symbol"; register entries 2026-12-07-crypto-drivers-history and 2026-12-07-crypto-drivers-forward, version
// cd-v1). Imported by scripts/backtest-crypto-drivers.mjs, by the daily forward collector (crypto-drivers.server.ts)
// and by the coin page; nothing here is copied anywhere else. No network, no database.
//
// Features (all known by the end of UTC day d): F1 UPVOL7, F2 VOLTREND, F3 ILLIQ, F4 MOM7, F5 MOM30 from Coinbase
// daily candles; F6 FNG (alternative.me); F7 STABLE30 (DefiLlama stablecoins); F8 NET30 (DefiLlama chain TVL and fees,
// or protocol fees); F9 FUND7 (Deribit funding, BTC and ETH); F10 DXY30 and F11 TNX30 (Yahoo daily closes).
// Arm A = the owner's illustrative weights on percentile-ranked drivers; arm B = a ridge logistic and linear quantile
// regressions on the standardized features. The fitting code is here too so the tests can check it.

export const VERSION = "cd-v1";
export const HISTORY_ID = "2026-12-07-crypto-drivers-history";
export const FORWARD_ID = "2026-12-07-crypto-drivers-forward";
export const RECORD_KIND = "coin-drivers-day";
export const KEEP_DAYS = 400;
export const JUDGE_DAY = "2027-06-30";
export const HORIZONS = [1, 7, 30] as const;
export type Horizon = (typeof HORIZONS)[number];
export const FIRST_FEATURE_DAY = "2018-02-01";
export const FIRST_SCORED_MONTH = "2021-01";
export const PCT_WINDOW = 365;
export const PCT_MIN = 180;
export const QUANT_TAUS = [0.1, 0.5, 0.9] as const;
export const PLACEBO_RUNS = 20;
export const SEED = 20261207;
export const RIDGE = 1;
export const QR_ITERATIONS = 60;

export const DAY_MS = 86_400_000;
export const dayOf = (ms: number) => Math.floor(ms / DAY_MS);
export const isoDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const dayFromIso = (s: string) => dayOf(Date.parse(`${s.slice(0, 10)}T00:00:00Z`));

/** The DefiLlama chain each coin's network is (register: checked against /v2/chains on 2026-12-06). */
export const LLAMA_CHAIN: Readonly<Record<string, string>> = {
  BTC: "Bitcoin", ETH: "Ethereum", SOL: "Solana", BNB: "BSC", AVAX: "Avalanche", ADA: "Cardano", SUI: "Sui", APT: "Aptos", NEAR: "Near", TON: "TON",
  ATOM: "CosmosHub", XRP: "XRPL", LTC: "Litecoin", BCH: "Bitcoincash", DOGE: "Doge", ALGO: "Algorand", HBAR: "Hedera", ICP: "ICP", XLM: "Stellar",
  INJ: "Injective", STRK: "Starknet", ARB: "Arbitrum", POL: "Polygon", HYPE: "Hyperliquid L1", MON: "Monad", MANTLE: "Mantle", XPL: "Plasma",
  FIL: "Filecoin", ZEC: "Zcash", WLD: "World Chain", TAO: "Bittensor EVM",
};

/** The DefiLlama protocol each application token belongs to (register: checked against /protocols on 2026-12-06). */
export const LLAMA_PROTOCOL: Readonly<Record<string, string>> = {
  AAVE: "aave", UNI: "uniswap", CRV: "curve-dex", COMP: "compound-finance", MORPHO: "morpho", ENA: "ethena", AERO: "aerodrome-v1", PUMP: "pump",
  SKY: "sky-lending", ONDO: "ondo-finance", LIGHTER: "lighter", VVV: "venice", WLFI: "world-liberty-financial",
};

export const llamaUrls = {
  chainTvl: (chain: string) => `https://api.llama.fi/v2/historicalChainTvl/${encodeURIComponent(chain)}`,
  chainFees: (chain: string) => `https://api.llama.fi/overview/fees/${encodeURIComponent(chain)}?excludeTotalDataChartBreakdown=true&dataType=dailyFees`,
  protocolFees: (slug: string) => `https://api.llama.fi/summary/fees/${encodeURIComponent(slug)}?dataType=dailyFees`,
  stables: "https://stablecoins.llama.fi/stablecoincharts/all",
};

export const FEATURES = ["UPVOL7", "VOLTREND", "ILLIQ", "MOM7", "MOM30", "FNG", "STABLE30", "NET30", "FUND7", "DXY30", "TNX30"] as const;
export type Feature = (typeof FEATURES)[number];
export const MARKET_FEATURES: readonly Feature[] = ["FNG", "STABLE30", "DXY30", "TNX30"];

/** The owner's illustrative weights (not validated). News and tokenomics have no free history: always 0.5. */
export const WEIGHTS = { spot: 20, network: 15, liquidity: 15, derivatives: 15, macro: 10, news: 10, tokenomics: 10, sentiment: 5 } as const;
export type ArmADriver = keyof typeof WEIGHTS;

// ------------------------------------------------------------------ parsers (shapes learned 2026-12-06)

const num = (x: unknown): number | null => {
  const v = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  return Number.isFinite(v) ? v : null;
};

/** A daily series: day number -> value, sorted by day. */
export type Series = Array<[number, number]>;

const sortSeries = (s: Series): Series => {
  const m = new Map<number, number>();
  for (const [d, v] of s) m.set(d, v);
  return [...m].sort((a, b) => a[0] - b[0]);
};

/** alternative.me fng: { data: [{ value, timestamp (s) }] }, newest first. */
export function parseFng(json: unknown): Series {
  const rows = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows)) return [];
  const out: Series = [];
  for (const r of rows as Array<Record<string, unknown>>) {
    const v = num(r?.value), t = num(r?.timestamp);
    if (v != null && t != null) out.push([dayOf(t * 1000), v]);
  }
  return sortSeries(out);
}

/** DefiLlama historicalChainTvl: [{ date (s), tvl }]. */
export function parseChainTvl(json: unknown): Series {
  if (!Array.isArray(json)) return [];
  const out: Series = [];
  for (const r of json as Array<Record<string, unknown>>) {
    const t = num(r?.date), v = num(r?.tvl);
    if (t != null && v != null && v > 0) out.push([dayOf(t * 1000), v]);
  }
  return sortSeries(out);
}

/** DefiLlama overview/summary fees: { totalDataChart: [[s, value]] }. Zero days are kept (a real quiet day). */
export function parseFeesChart(json: unknown): Series {
  const rows = (json as { totalDataChart?: unknown } | null)?.totalDataChart;
  if (!Array.isArray(rows)) return [];
  const out: Series = [];
  for (const r of rows) {
    if (!Array.isArray(r)) continue;
    const t = num(r[0]), v = num(r[1]);
    if (t != null && v != null && v >= 0) out.push([dayOf(t * 1000), v]);
  }
  return sortSeries(out);
}

/** stablecoins.llama.fi stablecoincharts: [{ date (s, string), totalCirculatingUSD: { peggedUSD } }]. */
export function parseStables(json: unknown): Series {
  if (!Array.isArray(json)) return [];
  const out: Series = [];
  for (const r of json as Array<Record<string, unknown>>) {
    const t = num(r?.date), v = num((r?.totalCirculatingUSD as Record<string, unknown> | undefined)?.peggedUSD);
    if (t != null && v != null && v > 0) out.push([dayOf(t * 1000), v]);
  }
  return sortSeries(out);
}

/** Yahoo v8 chart: daily closes by UTC day of the time stamp. */
export function parseYahooDaily(json: unknown): Series {
  const r = (json as { chart?: { result?: Array<{ timestamp?: unknown[]; indicators?: { quote?: Array<{ close?: unknown[] }> } }> } } | null)?.chart?.result?.[0];
  const ts = r?.timestamp, cs = r?.indicators?.quote?.[0]?.close;
  if (!Array.isArray(ts) || !Array.isArray(cs)) return [];
  const out: Series = [];
  for (let i = 0; i < ts.length; i++) {
    const t = num(ts[i]), c = num(cs[i]);
    if (t != null && c != null && c > 0) out.push([dayOf(t * 1000), c]);
  }
  return sortSeries(out);
}

/** The value dated on or before a day (binary search), or null. */
export function atOrBefore(s: Series, day: number): number | null {
  let lo = 0, hi = s.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid][0] <= day) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans < 0 ? null : s[ans][1];
}

/** The value dated exactly on a day, or null. */
export function onDay(s: Series, day: number): number | null {
  let lo = 0, hi = s.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s[mid][0] === day) return s[mid][1];
    if (s[mid][0] < day) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}

/** Sum of a daily series over days (from, to], or null when no day in the window is present. */
function sumWindow(s: Series, from: number, to: number): { sum: number; n: number } {
  let sum = 0, n = 0;
  for (const [d, v] of s) {
    if (d <= from) continue;
    if (d > to) break;
    sum += v;
    n++;
  }
  return { sum, n };
}

// ------------------------------------------------------------------ features

export type DayCandle = { day: number; close: number; volume: number };
export type Market = {
  fng: Series;
  stables: Series;
  dxy: Series;
  tnx: Series;
};
export type CoinInputs = {
  candles: readonly DayCandle[];
  /** Mapped chain TVL, mapped chain or protocol fees: empty when unmapped. */
  tvl?: Series;
  fees?: Series;
  /** Hourly funding [ms, rate], BTC and ETH only. */
  funding?: ReadonlyArray<[number, number]>;
};

export type FeatureRow = { day: number; close: number; vol90: number; f: Record<Feature, number | null> };

const ln = Math.log;

/** NET30 at d from values dated d-1 or earlier. */
export function net30(day: number, tvl: Series | undefined, fees: Series | undefined): number | null {
  const parts: number[] = [];
  if (tvl?.length) {
    const a = atOrBefore(tvl, day - 1), b = atOrBefore(tvl, day - 31);
    if (a != null && b != null && a > 0 && b > 0) parts.push(ln(a / b));
  }
  if (fees?.length) {
    const now = sumWindow(fees, day - 31, day - 1), before = sumWindow(fees, day - 61, day - 31);
    if (now.n >= 20 && before.n >= 20 && now.sum > 0 && before.sum > 0) parts.push(ln(now.sum / before.sum));
  }
  return parts.length ? parts.reduce((s, x) => s + x, 0) / parts.length : null;
}

/** FUND7: mean hourly funding over the 168 hours ending at the end of d (needs at least 120 hours). */
export function fund7(day: number, funding: ReadonlyArray<[number, number]> | undefined): number | null {
  if (!funding?.length) return null;
  const end = (day + 1) * DAY_MS, start = end - 7 * DAY_MS;
  let s = 0, n = 0;
  for (const [t, r] of funding) {
    if (t <= start || t > end) continue;
    s += r;
    n++;
  }
  return n >= 120 ? s / n : null;
}

/** Market-wide features for a day (the same for every coin). */
export function marketFeatures(day: number, m: Market): Pick<Record<Feature, number | null>, "FNG" | "STABLE30" | "DXY30" | "TNX30"> {
  const fngExact = onDay(m.fng, day);
  const s1 = atOrBefore(m.stables, day - 1), s0 = atOrBefore(m.stables, day - 31);
  const d1 = atOrBefore(m.dxy, day), d0 = atOrBefore(m.dxy, day - 30);
  const t1 = atOrBefore(m.tnx, day), t0 = atOrBefore(m.tnx, day - 30);
  return {
    FNG: fngExact,
    STABLE30: s1 != null && s0 != null ? ln(s1 / s0) : null,
    DXY30: d1 != null && d0 != null ? ln(d1 / d0) : null,
    TNX30: t1 != null && t0 != null ? t1 - t0 : null,
  };
}

/**
 * Every feature row for one coin (oldest first). A row needs the close 90 days earlier, VOL90 (60 returns) and FNG;
 * days before FIRST_FEATURE_DAY are skipped. Candles must be daily; a missing day breaks nothing (windows count
 * calendar days and use the candles inside them).
 */
export function coinFeatureRows(inp: CoinInputs, m: Market, opts: { from?: number; to?: number } = {}): FeatureRow[] {
  const c = [...inp.candles].sort((a, b) => a.day - b.day);
  const byDay = new Map<number, number>();
  c.forEach((x, i) => byDay.set(x.day, i));
  const from = Math.max(opts.from ?? dayFromIso(FIRST_FEATURE_DAY), dayFromIso(FIRST_FEATURE_DAY));
  const out: FeatureRow[] = [];
  const ret: Array<number | null> = c.map((x, i) => (i > 0 && c[i - 1].day === x.day - 1 ? ln(x.close / c[i - 1].close) : null));
  const usd = c.map((x) => x.close * x.volume);
  for (let i = 0; i < c.length; i++) {
    const d = c[i].day;
    if (d < from || (opts.to != null && d > opts.to)) continue;
    const at = (k: number) => byDay.get(d - k);
    const i7 = at(7), i30 = at(30), i90 = at(90);
    if (i90 == null) continue;
    // windows by calendar days
    const win = (days: number) => {
      const idx: number[] = [];
      for (let j = i; j >= 0 && c[j].day > d - days; j--) idx.push(j);
      return idx;
    };
    const w90 = win(90);
    const r90 = w90.map((j) => ret[j]).filter((x): x is number => x != null);
    if (r90.length < 60) continue;
    const mean = r90.reduce((s, x) => s + x, 0) / r90.length;
    const vol90 = Math.sqrt(r90.reduce((s, x) => s + (x - mean) ** 2, 0) / (r90.length - 1));
    const mk = marketFeatures(d, m);
    if (mk.FNG == null || !(vol90 > 0)) continue;
    const w7 = win(7), w30 = win(30);
    let up = 0, tot = 0;
    for (const j of w7) {
      const r = ret[j];
      if (r == null) continue;
      tot += usd[j];
      up += Math.sign(r) * usd[j];
    }
    const meanUsd = (w: number[]) => (w.length ? w.reduce((s, j) => s + usd[j], 0) / w.length : 0);
    const illiq = (w: number[]) => {
      const xs = w.map((j) => (ret[j] != null && usd[j] > 0 ? Math.abs(ret[j]!) / usd[j] : null)).filter((x): x is number => x != null);
      return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
    };
    const v7 = meanUsd(w7), v90 = meanUsd(w90);
    const il30 = illiq(w30), il90 = illiq(w90);
    out.push({
      day: d,
      close: c[i].close,
      vol90,
      f: {
        UPVOL7: tot > 0 ? up / tot : null,
        VOLTREND: v7 > 0 && v90 > 0 ? ln(v7 / v90) : null,
        ILLIQ: il30 != null && il90 != null && il30 > 0 && il90 > 0 ? ln(il30 / il90) : null,
        MOM7: i7 != null ? ln(c[i].close / c[i7].close) : null,
        MOM30: i30 != null ? ln(c[i].close / c[i30].close) : null,
        FNG: mk.FNG,
        STABLE30: mk.STABLE30,
        NET30: net30(d, inp.tvl, inp.fees),
        FUND7: fund7(d, inp.funding),
        DXY30: mk.DXY30,
        TNX30: mk.TNX30,
      },
    });
  }
  return out;
}

/** Percentile of x among the values (ties count half); 0.5 with fewer than PCT_MIN values. */
export function pctRank(x: number | null, window: readonly number[]): number {
  if (x == null || window.length < PCT_MIN) return 0.5;
  let below = 0, eq = 0;
  for (const v of window) {
    if (v < x) below++;
    else if (v === x) eq++;
  }
  return (below + eq / 2) / window.length;
}

/**
 * Percentiles of one feature down a coin's rows: each row against the same series' values over the 365 days before
 * it. (Market-wide features give the same answer as their own series wherever the coin has a row each day.)
 */
export function percentileColumn(rows: readonly FeatureRow[], key: Feature): number[] {
  const out: number[] = [];
  let lo = 0;
  for (let i = 0; i < rows.length; i++) {
    const d = rows[i].day;
    while (lo < i && rows[lo].day < d - PCT_WINDOW) lo++;
    const w: number[] = [];
    for (let j = lo; j < i; j++) {
      const v = rows[j].f[key];
      if (v != null) w.push(v);
    }
    out.push(pctRank(rows[i].f[key], w));
  }
  return out;
}

export type ArmADrivers = Record<ArmADriver, number>;

/** The owner's eight drivers from feature percentiles (missing -> 0.5) and SCORE_A in 0..1. */
export function armA(p: Partial<Record<Feature, number>>): { drivers: ArmADrivers; score: number } {
  const g = (k: Feature) => p[k] ?? 0.5;
  const drivers: ArmADrivers = {
    spot: (g("UPVOL7") + g("STABLE30")) / 2,
    network: g("NET30"),
    liquidity: 1 - g("ILLIQ"),
    derivatives: 1 - g("FUND7"),
    macro: (1 - g("DXY30") + 1 - g("TNX30")) / 2,
    news: 0.5,
    tokenomics: 0.5,
    sentiment: 1 - g("FNG"),
  };
  let s = 0, w = 0;
  for (const k of Object.keys(WEIGHTS) as ArmADriver[]) {
    s += WEIGHTS[k] * drivers[k];
    w += WEIGHTS[k];
  }
  return { drivers, score: s / w };
}

// ------------------------------------------------------------------ the owner's combination (display; COMBO4 in history)

export type ComboPart = { id: "network" | "reserves" | "spotVolume" | "funding" | "unlock" | "macro"; label: string; present: boolean | null; reading: string };

/** COMBO4's four testable parts from a feature row and FUND7's percentile; null where unknown. */
export function combo4(f: Record<Feature, number | null>, fundPct: number | null): { network: boolean | null; spotVolume: boolean | null; funding: boolean | null; macro: boolean | null } {
  return {
    network: f.NET30 == null ? null : f.NET30 > 0,
    spotVolume: f.VOLTREND == null ? null : f.VOLTREND > 0,
    funding: f.FUND7 == null || fundPct == null ? null : fundPct < 0.9,
    macro: f.DXY30 == null ? null : f.DXY30 < 0,
  };
}

// ------------------------------------------------------------------ models

export const INPUTS = [...FEATURES, "NET30_MISSING", "FUND7_MISSING"] as const;

export type Scaler = { mean: number[]; sd: number[] };

/** Raw input vector (features then missing flags); null features stay NaN until standardized. */
export function rawInputs(f: Record<Feature, number | null>): number[] {
  return [...FEATURES.map((k) => f[k] ?? NaN), f.NET30 == null ? 1 : 0, f.FUND7 == null ? 1 : 0];
}

export function fitScaler(rows: readonly number[][]): Scaler {
  const k = rows[0]?.length ?? 0;
  const mean = new Array(k).fill(0), sd = new Array(k).fill(1);
  for (let j = 0; j < k; j++) {
    let s = 0, n = 0;
    for (const r of rows) if (Number.isFinite(r[j])) {
      s += r[j];
      n++;
    }
    const m = n ? s / n : 0;
    let v = 0;
    for (const r of rows) if (Number.isFinite(r[j])) v += (r[j] - m) ** 2;
    mean[j] = m;
    sd[j] = n > 1 && v > 0 ? Math.sqrt(v / (n - 1)) : 1;
  }
  return { mean, sd };
}

export const scale = (r: readonly number[], s: Scaler): number[] => r.map((x, j) => (Number.isFinite(x) ? (x - s.mean[j]) / s.sd[j] : 0));

/** Solve A x = b (A symmetric positive definite, small) by Gaussian elimination with partial pivoting. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/**
 * Ridge logistic by Newton's method: X rows WITHOUT the intercept column (added here, not penalized). Returns
 * [intercept, ...slopes]. `start` warms Newton from earlier coefficients.
 */
export function fitLogistic(X: ArrayLike<ArrayLike<number>>, y: ArrayLike<number>, lambda = RIDGE, start?: number[], iterations = 25): number[] {
  const n = y.length;
  const k = n ? X[0].length + 1 : 1;
  const b = start && start.length === k ? [...start] : new Array(k).fill(0);
  const xi = new Float64Array(k);
  for (let it = 0; it < iterations; it++) {
    const g = new Array(k).fill(0);
    const H: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < n; i++) {
      const row = X[i];
      xi[0] = 1;
      for (let j = 1; j < k; j++) xi[j] = row[j - 1];
      let z = 0;
      for (let j = 0; j < k; j++) z += b[j] * xi[j];
      const p = sigmoid(z);
      const w = Math.max(p * (1 - p), 1e-9);
      const e = y[i] - p;
      for (let j = 0; j < k; j++) {
        g[j] += e * xi[j];
        const wj = w * xi[j];
        for (let l = 0; l <= j; l++) H[j][l] += wj * xi[l];
      }
    }
    for (let j = 0; j < k; j++) for (let l = 0; l < j; l++) H[l][j] = H[j][l];
    for (let j = 1; j < k; j++) {
      g[j] -= lambda * b[j];
      H[j][j] += lambda;
    }
    const step = solve(H, g);
    if (!step) break;
    let big = 0;
    for (let j = 0; j < k; j++) {
      b[j] += step[j];
      big = Math.max(big, Math.abs(step[j]));
    }
    if (big < 1e-7) break;
  }
  return b;
}

export function predictLogistic(b: readonly number[], x: ArrayLike<number>): number {
  let z = b[0];
  for (let j = 1; j < b.length; j++) z += b[j] * x[j - 1];
  return sigmoid(z);
}

/** Linear quantile regression by IRLS on the check loss. Returns [intercept, ...slopes]. */
export function fitQuantile(X: ArrayLike<ArrayLike<number>>, y: ArrayLike<number>, tau: number, iterations = QR_ITERATIONS, start?: number[]): number[] {
  const n = y.length;
  const k = n ? X[0].length + 1 : 1;
  let b = start && start.length === k ? [...start] : new Array(k).fill(0);
  if (!start) {
    // start at the plain quantile
    const ys = Array.from(y).sort((a, c) => a - c);
    b[0] = ys[Math.min(ys.length - 1, Math.max(0, Math.floor(tau * ys.length)))] ?? 0;
  }
  const xi = new Float64Array(k);
  for (let it = 0; it < iterations; it++) {
    const A: number[][] = Array.from({ length: k }, () => new Array(k).fill(0));
    const c = new Array(k).fill(0);
    for (let i = 0; i < n; i++) {
      const row = X[i];
      xi[0] = 1;
      for (let j = 1; j < k; j++) xi[j] = row[j - 1];
      let fit = 0;
      for (let j = 0; j < k; j++) fit += b[j] * xi[j];
      const r = y[i] - fit;
      const w = (r >= 0 ? tau : 1 - tau) / Math.max(Math.abs(r), 1e-4);
      for (let j = 0; j < k; j++) {
        const wj = w * xi[j];
        c[j] += wj * y[i];
        for (let l = 0; l <= j; l++) A[j][l] += wj * xi[l];
      }
    }
    for (let j = 0; j < k; j++) for (let l = 0; l < j; l++) A[l][j] = A[j][l];
    for (let j = 0; j < k; j++) A[j][j] += 1e-8;
    const nb = solve(A, c);
    if (!nb) break;
    let big = 0;
    for (let j = 0; j < k; j++) big = Math.max(big, Math.abs(nb[j] - b[j]));
    b = nb;
    if (big < 1e-7) break;
  }
  return b;
}

export const predictLinear = (b: readonly number[], x: ArrayLike<number>) => {
  let z = b[0];
  for (let j = 1; j < b.length; j++) z += b[j] * x[j - 1];
  return z;
};

export const pinball = (tau: number, y: number, q: number) => (y >= q ? tau * (y - q) : (1 - tau) * (q - y));
export const brier = (p: number, up: number) => (p - up) ** 2;
export const logLoss = (p: number, up: number) => -(up ? Math.log(Math.max(p, 1e-9)) : Math.log(Math.max(1 - p, 1e-9)));

/** Empirical quantile (type 7). */
export function quantile(sorted: readonly number[], tau: number): number | null {
  if (!sorted.length) return null;
  const h = (sorted.length - 1) * tau;
  const lo = Math.floor(h), hi = Math.ceil(h);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

// ------------------------------------------------------------------ frozen models (written by the history script)

export type FrozenHorizon = {
  h: Horizon;
  base: number;
  momentum: { scaler: Scaler; b: number[] };
  armA: number[];
  armB: { scaler: Scaler; b: number[] };
  quant: { scaler: Scaler; b: Record<string, number[]> };
  quantBaseline: Record<string, number>;
};

export type Forecast = { h: Horizon; base: number; momentum: number; pA: number; pB: number; q10: number | null; q50: number | null; q90: number | null };

/** Every forecast for one feature row from the frozen models (moves as log returns). */
export function forecastRow(row: Pick<FeatureRow, "f" | "vol90">, scoreA: number, frozen: readonly FrozenHorizon[]): Forecast[] {
  return frozen.map((z) => {
    const raw = rawInputs(row.f);
    const xB = scale(raw, z.armB.scaler);
    const xQ = scale(raw, z.quant.scaler);
    const mom = scale([row.f.MOM30 ?? NaN], z.momentum.scaler);
    const s = row.vol90 * Math.sqrt(z.h);
    const q = (t: string) => (z.quant.b[t] ? predictLinear(z.quant.b[t], xQ) * s : null);
    return { h: z.h, base: z.base, momentum: predictLogistic(z.momentum.b, mom), pA: predictLogistic(z.armA, [scoreA - 0.5]), pB: predictLogistic(z.armB.b, xB), q10: q("0.1"), q50: q("0.5"), q90: q("0.9") };
  });
}

/** Percentiles of a coin's last row, for the live page and the forward snapshot. */
export function lastRowPercentiles(rows: readonly FeatureRow[]): Partial<Record<Feature, number>> {
  if (!rows.length) return {};
  const out: Partial<Record<Feature, number>> = {};
  for (const k of FEATURES) {
    const col = percentileColumn(rows, k);
    out[k] = col[col.length - 1];
  }
  return out;
}

// ------------------------------------------------------------------ the history results' shape

export type ArmId = "A" | "B";
export type ArmVerdict = "PASS" | "NO EDGE" | "VOID";
export type GainStat = { mean: number | null; t: number | null; p: number | null; early: number | null; late: number | null };
export type ArmResult = {
  arm: ArmId;
  h: Horizon;
  label: string;
  rows: number;
  months: number;
  brier: { arm: number | null; base: number | null; momentum: number | null };
  logLoss: { arm: number | null; base: number | null; momentum: number | null };
  vsBase: GainStat;
  vsMomentum: GainStat;
  primaryP: number | null;
  bhP: number | null;
  holmP: number | null;
  calibrationSlope: number | null;
  placebo: { runs: number; median: number | null; p95: number | null; beatenBy: number; wouldPass: number };
  verdict: ArmVerdict;
  why: string;
};
export type QuantResult = { h: Horizon; rows: number; coverage: number | null; coverageEarly: number | null; coverageLate: number | null; baselineCoverage: number | null; pinball: number | null; baselinePinball: number | null; gain: GainStat; verdict: "PASS" | "NO EDGE"; why: string };
export type ComboResult = { label: string; coins: string[]; n: number; upRate: number | null; baseRate: number | null; lift: number | null; fisherP: number | null; monthT: number | null; months: number };
export type QuintileRow = { quintile: number; from: number | null; to: number | null; n: number; up7: number | null; up30: number | null; median7: number | null };

export type CryptoDriversResults = {
  registerId: string;
  version: string;
  status: "scored" | "not yet run";
  generatedAt: string | null;
  registerHash: string | null;
  sources: string[];
  refusals: string[];
  coins: { asked: number; eligible: string[]; ineligible: string[]; first: Record<string, string> };
  span: { from: string | null; to: string | null; scoredFrom: string | null; scoredTo: string | null };
  rows: Record<string, number>;
  dropped: Record<string, number>;
  arms: ArmResult[];
  quantiles: QuantResult[];
  combos: ComboResult[];
  quintiles: QuintileRow[];
  scoreCuts: number[];
  baseRates: Record<string, number | null>;
  frozen: FrozenHorizon[];
  coefficients: Record<string, Record<string, number>>;
  verdict: "passed" | "passed in part" | "did not pass" | "not yet run";
  passed: Array<{ arm: ArmId | "quantiles"; h: Horizon }>;
  headline: string;
  caveats: string[];
};
