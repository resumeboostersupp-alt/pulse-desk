// The feature store's catalog and feature maths (research/models4-design.md §2). Pure: every function takes the
// point-in-time inputs it needs (already cut at the decision time by pit.ts asOf) and returns numbers; nothing here
// reads a clock or a database. The collector step (collect.server.ts) and the research scripts call the same functions,
// so a live reading is computed exactly as the test that scores it.
//
// These are the inputs the signals2 report assigned to models4 (src/lib/signals/registry.ts FAMILY_NONE("models4", ...)):
// sig-02, sig-03, sig-04, sig-09, sig-15, sig-17, sig-19, sig-21, sig-25.

import type { SeriesSpec } from "./pit.ts";

export const FEATURE_JOB_VERSION = "models4-1";

export const SECTOR_FUNDS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY", "XLRE", "XLC"] as const;
export const COUNTRY_FUNDS = ["EWJ", "EWG", "EWU", "EWC", "EWA", "EWQ", "EWL", "EWP", "EWI", "EWD", "EWN", "EWH", "EWS", "EWY", "EWT", "EWW", "EWZ", "EZA", "INDA", "FXI"] as const;
/** The 9 currencies of sig-17 against the US dollar: Yahoo pair, BIS area code, and whether the pair is quoted as USD per unit. */
export const FX_CURRENCIES = [
  { ccy: "EUR", pair: "EURUSD=X", bis: "XM", usdPerUnit: true },
  { ccy: "JPY", pair: "JPY=X", bis: "JP", usdPerUnit: false },
  { ccy: "GBP", pair: "GBPUSD=X", bis: "GB", usdPerUnit: true },
  { ccy: "CHF", pair: "CHF=X", bis: "CH", usdPerUnit: false },
  { ccy: "CAD", pair: "CAD=X", bis: "CA", usdPerUnit: false },
  { ccy: "AUD", pair: "AUDUSD=X", bis: "AU", usdPerUnit: true },
  { ccy: "NZD", pair: "NZDUSD=X", bis: "NZ", usdPerUnit: true },
  { ccy: "SEK", pair: "SEK=X", bis: "SE", usdPerUnit: false },
  { ccy: "NOK", pair: "NOK=X", bis: "NO", usdPerUnit: false },
] as const;
/** Stablecoins and wrapped or staked copies, never in the coin ranking (sig-03 universe rule). */
export const NOT_COINS = new Set(["usdt", "usdc", "dai", "busd", "tusd", "usde", "usds", "fdusd", "pyusd", "usdd", "frax", "lusd", "gusd", "usdp", "eurc", "wbtc", "weth", "steth", "wsteth", "cbbtc", "cbeth", "reth", "weeth", "wbeth", "susde", "jitosol", "msol", "bsc-usd", "usd1", "usdtb", "bnsol", "lbtc", "solvbtc", "clbtc", "meth", "ezeth", "rseth", "xaut", "paxg"]);

const lagDays = (days: number, note: string) => ({ days, note });

/** Every series the step and the backfill write, with its publication lag (the lag-rule for history). */
export const STORE_SERIES: readonly SeriesSpec[] = [
  ...[...SECTOR_FUNDS, ...COUNTRY_FUNDS, "SPY"].map((s): SeriesSpec => ({ seriesId: `yahoo:${s}:close-1d`, source: "Yahoo Finance", unit: "USD (splits taken out; payouts only in the days filled in from history)", frequency: "1d", description: `${s} daily close`, publicationLag: lagDays(0, "known at the close"), readerId: "feature-store/yahoo" })),
  ...FX_CURRENCIES.map((c): SeriesSpec => ({ seriesId: `yahoo:${c.pair}:close-1d`, source: "Yahoo Finance", unit: c.usdPerUnit ? "USD per unit" : "units per USD", frequency: "1d", description: `${c.ccy} spot against the US dollar, daily close`, publicationLag: lagDays(0, "known at the close"), readerId: "feature-store/yahoo" })),
  ...[...FX_CURRENCIES.map((c): string => c.bis), "US"].map((a): SeriesSpec => ({ seriesId: `bis:${a}:policy-rate-1d`, source: "BIS WS_CBPOL", unit: "% a year", frequency: "1d", description: `${a} central bank policy rate`, publicationLag: lagDays(7, "the BIS updates weekly; a rate is known on its decision day, a week is allowed for the file"), readerId: "market-wide/bis-cbpol" })),
  { seriesId: "ofr:fsi:level-1d", source: "OFR Financial Stress Index", unit: "index", frequency: "1d", description: "OFR Financial Stress Index, daily", publicationLag: lagDays(1, "published the next business day"), readerId: "market-wide/ofr-fsi" },
  ...["BTC", "ETH"].map((c): SeriesSpec => ({ seriesId: `deribit:${c}-PERPETUAL:funding-8h-1d`, source: "Deribit", unit: "8-hour funding rate (fraction)", frequency: "1d", description: `${c} perpetual funding, mean of the hourly 8-hour rates over the UTC day`, publicationLag: lagDays(0, "known at the day's end, 00:00 UTC"), readerId: "feature-store/deribit" })),
];

/** Coin series ids are open-ended (the top coins by volume change): built on demand. */
export const coinCloseSeries = (sym: string) => `yahoo:${sym.toUpperCase()}-USD:close-1d`;
export const coinVolumeSeries = (sym: string) => `coingecko:${sym.toLowerCase()}:volume-usd-1d`;
export const cftcSeries = (code: string, what: "prod-net" | "open-interest") => `cftc:${code}:${what}-1w`;

export type FeatureSpec = { id: string; signal: string; entity: string; frequency: "1d" | "1w" | "1mo"; inputs: string; lag: string };

/** The feature catalog: what each feature is, its universe and its inputs (the coverage report lists these). */
export const FEATURES: readonly FeatureSpec[] = [
  { id: "sector-mom-12-1", signal: "sig-02", entity: "each SPDR sector fund", frequency: "1mo", inputs: "month-end closes (payouts only in the days filled in from history)", lag: "ranked at month-end t on closes t-12..t-1 (month t skipped)" },
  { id: "sector-top3", signal: "sig-02", entity: "each SPDR sector fund", frequency: "1mo", inputs: "sector-mom-12-1", lag: "1 when in the top 3 of the funds listed with 12 month-ends" },
  { id: "coin-mom-28", signal: "sig-03", entity: "each coin in the top 20 by 30-day dollar volume", frequency: "1d", inputs: "daily closes", lag: "28-day return to the UTC day's close" },
  { id: "coin-dvol-30", signal: "sig-03", entity: "each coin", frequency: "1d", inputs: "daily dollar volume", lag: "mean of the last 30 days kept" },
  { id: "coin-top5", signal: "sig-03", entity: "each coin", frequency: "1d", inputs: "coin-mom-28 among the top 20 by coin-dvol-30", lag: "1 when in the top 5" },
  { id: "funding-8h", signal: "sig-04", entity: "BTC, ETH", frequency: "1d", inputs: "Deribit perpetual funding", lag: "the UTC day's mean of hourly 8-hour rates" },
  { id: "funding-pct-365", signal: "sig-04", entity: "BTC, ETH", frequency: "1d", inputs: "funding-8h, trailing 365 days", lag: "share of the trailing 365 days at or below today's" },
  { id: "volman-rv", signal: "sig-15", entity: "SPY", frequency: "1mo", inputs: "SPY daily closes", lag: "sum of squared daily returns in the month just ended" },
  { id: "volman-weight", signal: "sig-15", entity: "SPY", frequency: "1mo", inputs: "volman-rv and monthly returns since 1993", lag: "min(1.5, c / RV), c from months before only" },
  { id: "fx-rate-gap", signal: "sig-17", entity: "each of 9 currencies", frequency: "1mo", inputs: "BIS policy rates at the month-end", lag: "foreign rate minus the US rate, percentage points" },
  { id: "fx-carry-side", signal: "sig-17", entity: "each of 9 currencies", frequency: "1mo", inputs: "fx-rate-gap", lag: "+1 top 3, -1 bottom 3, 0 else" },
  { id: "hedging-pressure-pct-156", signal: "sig-19", entity: "each CFTC commodity market", frequency: "1w", inputs: "producer/merchant net and open interest, weekly", lag: "report Tuesday, known Friday 15:30 ET; percentile of -(net / OI) in its own last 156 weeks" },
  { id: "fsi-z-260", signal: "sig-21", entity: "market", frequency: "1d", inputs: "OFR FSI daily", lag: "z against the trailing 260 readings (known the next business day)" },
  { id: "country-valmom", signal: "sig-25", entity: "each single-country fund", frequency: "1mo", inputs: "month-end closes (payouts only in the days filled in from history)", lag: "mean of the 12-1 momentum rank and the 60-month reversal rank (0 to 1)" },
  { id: "country-top5", signal: "sig-25", entity: "each single-country fund", frequency: "1mo", inputs: "country-valmom", lag: "1 when in the top 5 of funds with 60 month-ends" },
];

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Rank 0..1 (0 = lowest) of each value among the given ones; ties share the mean rank. */
export function ranks01(values: ReadonlyArray<number>): number[] {
  const n = values.length;
  if (n <= 1) return values.map(() => 0.5);
  const idx = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const r = (i + j) / 2 / (n - 1);
    for (let k = i; k <= j; k++) out[idx[k][1]] = r;
    i = j + 1;
  }
  return out;
}

/**
 * 12-1 momentum at month-end index t of a month-end close list: close(t-1) / close(t-12) - 1 (the 11 monthly returns
 * of months t-11..t-1 compounded; month t skipped). Null without both closes.
 */
export function mom12_1(closes: ReadonlyArray<number | null>, t: number): number | null {
  const a = closes[t - 1], b = closes[t - 12];
  return t >= 12 && finite(a) && finite(b) && b > 0 ? a / b - 1 : null;
}

/** sig-02 / sig-25 helper: per symbol 12-1 momentum at the latest common month, top-k flags among those with a value. */
export function topByMomentum(byFund: Record<string, ReadonlyArray<number | null>>, t: number, k: number): Record<string, { mom: number; top: boolean }> {
  const vals = Object.entries(byFund).map(([s, c]) => [s, mom12_1(c, t)] as const).filter((x): x is readonly [string, number] => x[1] != null);
  const sorted = [...vals].sort((a, b) => b[1] - a[1]);
  const top = new Set(sorted.slice(0, k).map((x) => x[0]));
  return Object.fromEntries(vals.map(([s, m]) => [s, { mom: m, top: top.has(s) }]));
}

/**
 * sig-25: per fund with 61 month-ends up to t, the mean of its 12-1 momentum rank and its 60-month reversal rank
 * (reversal = minus the return from month-end t-60 to t: the funds that fell most over five years rank highest, a
 * price-only value proxy). Top 5 by the blend.
 */
export function countryValueMomentum(byFund: Record<string, ReadonlyArray<number | null>>, t: number, k = 5): Record<string, { score: number; mom: number; rev: number; top: boolean }> {
  const ok: Array<{ s: string; mom: number; rev: number }> = [];
  for (const [s, c] of Object.entries(byFund)) {
    const m = mom12_1(c, t);
    const a = c[t], b = c[t - 60];
    if (m == null || t < 60 || !finite(a) || !finite(b) || !(b > 0)) continue;
    ok.push({ s, mom: m, rev: -(a / b - 1) });
  }
  const rm = ranks01(ok.map((x) => x.mom));
  const rr = ranks01(ok.map((x) => x.rev));
  const scored = ok.map((x, i) => ({ ...x, score: (rm[i] + rr[i]) / 2 }));
  const top = new Set([...scored].sort((a, b) => b.score - a.score).slice(0, k).map((x) => x.s));
  return Object.fromEntries(scored.map((x) => [x.s, { score: x.score, mom: x.mom, rev: x.rev, top: top.has(x.s) }]));
}

/**
 * sig-03: among coins with at least 60 daily closes up to day index t and a 30-day mean dollar volume, the top 20 by
 * that volume; of those, the 5 with the highest 28-day return (close t / close t-28 - 1).
 */
export function coinMomentum(coins: Record<string, { closes: ReadonlyArray<number | null>; dvol30: number | null }>, t: number, opts: { universe?: number; top?: number } = {}): Record<string, { mom28: number; dvol30: number; top: boolean }> {
  const eligible = Object.entries(coins)
    .filter(([s, c]) => !NOT_COINS.has(s.toLowerCase()) && finite(c.dvol30) && t >= 59 && c.closes.slice(0, t + 1).filter(finite).length >= 60 && finite(c.closes[t]) && finite(c.closes[t - 28]))
    .sort((a, b) => (b[1].dvol30 as number) - (a[1].dvol30 as number))
    .slice(0, opts.universe ?? 20)
    .map(([s, c]) => ({ s, mom28: (c.closes[t] as number) / (c.closes[t - 28] as number) - 1, dvol30: c.dvol30 as number }));
  const top = new Set([...eligible].sort((a, b) => b.mom28 - a.mom28).slice(0, opts.top ?? 5).map((x) => x.s));
  return Object.fromEntries(eligible.map((x) => [x.s, { mom28: x.mom28, dvol30: x.dvol30, top: top.has(x.s) }]));
}

/** Daily means of hourly Deribit rows [timestamp ms, interest_8h] by UTC day. */
export function dailyFunding(rows: ReadonlyArray<readonly [number, number]>): Array<[string, number]> {
  const by = new Map<string, { s: number; n: number }>();
  for (const [t, v] of rows) {
    if (!finite(t) || !finite(v)) continue;
    const d = new Date(t).toISOString().slice(0, 10);
    const o = by.get(d) ?? { s: 0, n: 0 };
    o.s += v;
    o.n++;
    by.set(d, o);
  }
  return [...by.entries()].sort().map(([d, o]) => [d, o.s / o.n]);
}

/** sig-04: share of the trailing `window` daily values (incl. the last) at or below the last. Null with < 300 values. */
export function trailingPercentile(values: ReadonlyArray<number>, window = 365, min = 300): number | null {
  const xs = values.slice(-window).filter(finite);
  if (xs.length < min) return null;
  const last = xs[xs.length - 1];
  return xs.filter((x) => x <= last).length / xs.length;
}

/** sig-21: z of the last value against the trailing `window` values (incl. it). Null with < window / 2 values. */
export function trailingZ(values: ReadonlyArray<number>, window = 260): number | null {
  const xs = values.slice(-window).filter(finite);
  if (xs.length < window / 2) return null;
  const m = xs.reduce((a, x) => a + x, 0) / xs.length;
  const s = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
  return s > 0 ? (xs[xs.length - 1] - m) / s : null;
}

/**
 * sig-15 live step: month m's realised variance RV_m = sum of squared daily simple returns in m; c = sd(f) / sd(f / RV_prev)
 * over every earlier month with a prior RV (at least 12), f the monthly return; weight = min(cap, c / RV of the month
 * just ended). Inputs are month-ordered [{ ret, rv }] with the newest month LAST.
 */
export function volManagedWeight(months: ReadonlyArray<{ ret: number; rv: number }>, cap = 1.5): { c: number; weight: number; rv: number } | null {
  if (months.length < 14) return null;
  const f: number[] = [];
  const g: number[] = [];
  for (let i = 1; i < months.length; i++) {
    if (!(months[i - 1].rv > 0)) continue;
    f.push(months[i].ret);
    g.push(months[i].ret / months[i - 1].rv);
  }
  if (f.length < 12) return null;
  const sdv = (xs: number[]) => {
    const m = xs.reduce((a, x) => a + x, 0) / xs.length;
    return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
  };
  const c = sdv(f) / sdv(g);
  const rv = months[months.length - 1].rv;
  return rv > 0 && Number.isFinite(c) ? { c, weight: Math.min(cap, c / rv), rv } : null;
}

/** Monthly returns and realised variances from daily [day, close] rows (complete months only: pass rows up to a month-end). */
export function monthlyRetRv(daily: ReadonlyArray<readonly [string, number]>): Array<{ month: string; ret: number; rv: number }> {
  const out: Array<{ month: string; ret: number; rv: number }> = [];
  let cur: { month: string; first: number; last: number; rv: number } | null = null;
  let prevClose: number | null = null;
  for (const [d, c] of daily) {
    if (!finite(c) || !(c > 0)) continue;
    const m = d.slice(0, 7);
    if (!cur || cur.month !== m) {
      if (cur && prevClose != null) out.push({ month: cur.month, ret: cur.last / cur.first - 1, rv: cur.rv });
      cur = { month: m, first: prevClose ?? c, last: c, rv: 0 };
    }
    if (prevClose != null) cur.rv += (c / prevClose - 1) ** 2;
    cur.last = c;
    prevClose = c;
  }
  if (cur) out.push({ month: cur.month, ret: cur.last / cur.first - 1, rv: cur.rv });
  return out;
}

/** sig-17: per currency the policy-rate gap over the US rate; +1 for the top 3, -1 for the bottom 3. */
export function fxCarry(rates: Record<string, number | null>, usRate: number | null): Record<string, { gap: number; side: -1 | 0 | 1 }> {
  if (!finite(usRate)) return {};
  const gaps = Object.entries(rates).filter((x): x is [string, number] => finite(x[1])).map(([c, r]) => [c, r - usRate] as const);
  const sorted = [...gaps].sort((a, b) => b[1] - a[1]);
  const hi = new Set(sorted.slice(0, 3).map((x) => x[0]));
  const lo = new Set(sorted.slice(-3).map((x) => x[0]));
  return Object.fromEntries(gaps.map(([c, g]) => [c, { gap: g, side: hi.has(c) ? 1 : lo.has(c) ? -1 : 0 }]));
}

/**
 * sig-19: hedging pressure of the newest week = -(producer/merchant net / open interest) (more net short = higher), and
 * its percentile among the market's own last `window` weeks (incl. the newest). Null with fewer than 52 weeks.
 */
export function hedgingPressure(weeks: ReadonlyArray<{ prodNet: number | null; oi: number | null }>, window = 156): { hp: number; pct: number } | null {
  const newest = weeks[weeks.length - 1];
  if (!newest || !finite(newest.prodNet) || !finite(newest.oi) || !(newest.oi > 0)) return null;
  const hp = weeks.slice(-window).map((w) => (finite(w.prodNet) && finite(w.oi) && w.oi > 0 ? -w.prodNet / w.oi : NaN)).filter(finite);
  if (hp.length < 52) return null;
  const last = hp[hp.length - 1];
  return { hp: last, pct: hp.filter((x) => x <= last).length / hp.length };
}
