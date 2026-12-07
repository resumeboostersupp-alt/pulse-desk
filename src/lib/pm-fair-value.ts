// A fair value for a price-ladder question (a coin, the S&P 500, the 10-year yield or weekly jobless claims landing
// above, below or between levels) from nothing but the underlying's last figure and its own recent swing: a bell curve
// on the log of the price (coins, the index, claims) or on the yield itself, with no drift and nothing fitted to any
// exchange. Registered as 2026-12-07-pm-price-ladder-history, which decides whether this number may ever be shown as
// more than context. Pure: used by scripts/backtest-pm-price-ladder.mjs and by the exchange tabs.

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 on erf; error under 1.5e-7). */
export function normCdf(x: number): number {
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** What "yes" needs: lo <= X < hi (either end may be open). */
export type Band = { lo: number | null; hi: number | null };
export type LevelKind = "price" | "yield" | "count";

const NUM = /-?\d[\d,]*(?:\.\d+)?/g;
const toNum = (s: string) => Number(s.replace(/,/g, ""));
/** One unit of the last decimal place written: "99,999.99" -> 0.01, "7,074.9999" -> 0.0001, "240,000" -> 1. */
const lastUnit = (s: string) => {
  const d = s.split(".")[1];
  return d ? 10 ** -d.length : 1;
};

/**
 * The band a question's "yes" covers, from the exchange's short outcome text ("$100,000 or above", "$99,750 to
 * 99,999.99", "4.29% to 4.31%", "At least 270000", "Above 240,000") or, failing that, from the title ("above 5241.53",
 * "below 3550", "between 4825 and 4849.99"). An upper end written as the last value inside the band is moved up one
 * unit of its last decimal, so the band is half-open. Yields settle to the hundredth, so both ends of a yield band are
 * widened by half a hundredth. null when no level can be read.
 */
export function parseBand(sub: string, title = "", kind: LevelKind = "price"): Band | null {
  const s = String(sub ?? "").trim();
  const nums = s.match(NUM) ?? [];
  const half = kind === "yield" ? 0.005 : 0;
  const lower = (x: number) => x - half;
  if (nums.length >= 2 && /\bto\b/i.test(s)) {
    const a = String(nums[0]);
    const b = String(nums[1]);
    return { lo: lower(toNum(a)), hi: kind === "yield" ? toNum(b) + half : toNum(b) + lastUnit(b) };
  }
  if (nums.length === 1) {
    const x = toNum(String(nums[0]));
    if (/or above|or more|at least|^above|^over|higher/i.test(s)) return { lo: lower(x), hi: null };
    if (/or below|or less|at most|^below|^under|lower/i.test(s)) return { lo: null, hi: kind === "yield" ? x + half : x + lastUnit(String(nums[0])) };
  }
  // The title: "above X", "below X", "between A and B" (A and B both inside).
  const t = String(title ?? "");
  const between = t.match(/between\s+(-?[\d,]+(?:\.\d+)?)\s+and\s+(-?[\d,]+(?:\.\d+)?)/i);
  if (between) return { lo: lower(toNum(between[1])), hi: kind === "yield" ? toNum(between[2]) + half : toNum(between[2]) + lastUnit(between[2]) };
  const above = t.match(/(?:above|higher than|over|at least)\s+\$?(-?[\d,]+(?:\.\d+)?)/i);
  if (above) return { lo: lower(toNum(above[1])), hi: null };
  const below = t.match(/(?:below|lower than|under)\s+\$?(-?[\d,]+(?:\.\d+)?)/i);
  if (below) return { lo: null, hi: kind === "yield" ? toNum(below[1]) + half : toNum(below[1]) };
  return null;
}

export const clamp = (p: number, lo = 0.01, hi = 0.99) => Math.min(hi, Math.max(lo, p));

/**
 * Chance the underlying ends inside the band, log-normal with no drift: ln(X_T) ~ N(ln S - s^2/2, s^2), s = sigma *
 * sqrt(tau) where sigma is the swing per unit of time of the log returns and tau the time to the close in that unit.
 */
export function lognormalChance(spot: number, band: Band, sigma: number, tau: number): number | null {
  if (!(spot > 0) || !(sigma > 0) || !(tau > 0)) return null;
  const s = sigma * Math.sqrt(tau);
  const above = (k: number) => (k <= 0 ? 1 : normCdf((Math.log(spot / k) - (s * s) / 2) / s));
  const pLo = band.lo == null ? 1 : above(band.lo);
  const pHi = band.hi == null ? 0 : above(band.hi);
  return Math.max(0, Math.min(1, pLo - pHi));
}

/** Chance the underlying ends inside the band, normal in its own units with no drift (yields, in percentage points). */
export function normalChance(spot: number, band: Band, sigma: number, tau: number): number | null {
  if (!Number.isFinite(spot) || !(sigma > 0) || !(tau > 0)) return null;
  const s = sigma * Math.sqrt(tau);
  const above = (k: number) => 1 - normCdf((k - spot) / s);
  const pLo = band.lo == null ? 1 : above(band.lo);
  const pHi = band.hi == null ? 0 : above(band.hi);
  return Math.max(0, Math.min(1, pLo - pHi));
}

/** Sample standard deviation; null under two values. */
export function sd(xs: number[]): number | null {
  const v = xs.filter(Number.isFinite);
  if (v.length < 2) return null;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
}

/** Log returns of a series, oldest first. */
export const logReturns = (xs: number[]) => xs.slice(1).map((x, i) => Math.log(x / xs[i])).filter(Number.isFinite);

/** Kalshi's taker fee per contract: 0.07 x P x (1 - P) (0.035 on index series), rounded up to the cent on a 20-contract order. */
export function kalshiFee(price: number, rate = 0.07): number {
  return Math.ceil(rate * price * (1 - price) * 20 * 100 - 1e-9) / 100 / 20;
}

/**
 * The registered paper trade: buy "yes" at the price plus the cost when our chance clears cost, fee and the bar; buy
 * "no" the same way the other side. null when neither side clears the bar.
 */
export function paperTrade(ours: number, price: number, bar = 0.05, cost = 0.01, feeRate = 0.07): { side: "yes" | "no"; paid: number; fee: number } | null {
  const yesPaid = Math.min(0.99, price + cost);
  const yesFee = kalshiFee(yesPaid, feeRate);
  if (ours - yesPaid - yesFee >= bar - 1e-9) return { side: "yes", paid: yesPaid, fee: yesFee };
  const noPaid = Math.min(0.99, 1 - price + cost);
  const noFee = kalshiFee(noPaid, feeRate);
  if (1 - ours - noPaid - noFee >= bar - 1e-9) return { side: "no", paid: noPaid, fee: noFee };
  return null;
}

/** What a paper trade returned per dollar staked. */
export const tradeResult = (t: { side: "yes" | "no"; paid: number; fee: number }, yes: boolean) => (((t.side === "yes") === yes ? 1 : 0) - t.paid - t.fee) / (t.paid + t.fee);

/** Mean of per-row values with a standard error grouped by cluster (each cluster's sum is one draw). */
export function groupedMean(rows: Array<{ cluster: string; x: number }>): { n: number; clusters: number; mean: number | null; se: number | null; t: number | null } {
  const n = rows.length;
  if (!n) return { n: 0, clusters: 0, mean: null, se: null, t: null };
  const sums = new Map<string, { s: number; c: number }>();
  for (const r of rows) {
    const g = sums.get(r.cluster) ?? { s: 0, c: 0 };
    g.s += r.x;
    g.c += 1;
    sums.set(r.cluster, g);
  }
  const mean = rows.reduce((a, r) => a + r.x, 0) / n;
  const G = sums.size;
  if (G < 2) return { n, clusters: G, mean, se: null, t: null };
  let v = 0;
  for (const g of sums.values()) v += (g.s - mean * g.c) ** 2;
  const se = Math.sqrt((v * G) / (G - 1)) / n;
  return { n, clusters: G, mean, se, t: se > 0 ? mean / se : null };
}

/** Per-row log loss with the chance held inside [lo, 1 - lo]. */
export const logLoss = (p: number, yes: boolean, lo = 0.01) => -Math.log(yes ? clamp(p, lo, 1 - lo) : 1 - clamp(p, lo, 1 - lo));
export const brierOf = (p: number, yes: boolean) => (p - (yes ? 1 : 0)) ** 2;
