// The 34 buy and sell rules of register entry 2026-12-02-rule-sweep, as pure functions. Shared by
// scripts/backtest-rule-sweep.mjs and the live reader in src/lib/rule-flags.ts, so a stock page flags a
// stock exactly the way the history test did.
//
// Choices fixed here before the first run (the register leaves them open):
//   L1. "12, 6, 3 months ending a month ago" is read literally: close a month ago over the close 13, 7, 4 months ago.
//   L2. "Top tenth" = at or above that month's 90th percentile of the reading among eligible stocks (straight-line
//       percentile); "bottom tenth" = at or below the 10th; thirds use the 33.33rd and 66.67th; "bottom half" the median.
//   L3. vol and ups use the last 12 simple monthly returns; vol divides by n-1.
//   L4. A stock with no sector is in "Other" for the sector average.

export const WINDOW = 37;
export const RANKED = ["r1", "r3", "r12", "m12_1", "m6_1", "m3_1", "lt", "vol", "rel"];
export const CUT_LEVELS = { p10: 0.1, p33: 1 / 3, p50: 0.5, p67: 2 / 3, p90: 0.9 };

/** The readings of one stock from its 37 month-end closes, oldest first (c[36] is the newest). Null if any close is missing. `rel` is added by the caller. */
export function readings(c) {
  if (!Array.isArray(c) || c.length !== WINDOW) return null;
  for (const x of c) if (!(x > 0) || !Number.isFinite(x)) return null;
  const t = 36;
  const ret = (a, b) => c[a] / c[b] - 1;
  const year = c.slice(t - 12);
  const rets = [];
  for (let i = t - 11; i <= t; i++) rets.push(c[i] / c[i - 1] - 1);
  const mean = rets.reduce((s, x) => s + x, 0) / 12;
  const avg = (n) => c.slice(t - n + 1).reduce((s, x) => s + x, 0) / n;
  return {
    r1: ret(t, t - 1), r3: ret(t, t - 3), r6: ret(t, t - 6), r12: ret(t, t - 12),
    m12_1: ret(t - 1, t - 13), m6_1: ret(t - 1, t - 7), m3_1: ret(t - 1, t - 4),
    lt: ret(t - 12, t - 36),
    hi: c[t] / Math.max(...year), lo: c[t] / Math.min(...year),
    ma10: c[t] / avg(10), ma3: avg(3) / avg(10),
    vol: Math.sqrt(rets.reduce((s, x) => s + (x - mean) ** 2, 0) / 11),
    ups: rets.filter((x) => x > 0).length,
    rel: null,
  };
}

/** Percentile p (0 to 1) of an ascending array, straight-line between neighbours. */
export function quantile(sorted, p) {
  const n = sorted.length;
  if (!n) return NaN;
  const at = p * (n - 1), lo = Math.floor(at), hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/** That month's cuts for every ranked reading: { r1: {p10, p33, p50, p67, p90}, ... }. */
export function monthCuts(rows) {
  const out = {};
  for (const k of RANKED) {
    const a = rows.map((r) => r[k]).filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
    out[k] = Object.fromEntries(Object.entries(CUT_LEVELS).map(([name, p]) => [name, quantile(a, p)]));
  }
  return out;
}

const top = (k) => (r, q) => r[k] >= q[k].p90;
const bottom = (k) => (r, q) => r[k] <= q[k].p10;

/** Every rule: id, side, the plain words shown on the page, and the test of one stock's readings against the month's cuts. */
export const RULES = [
  { id: "B1", side: "buy", label: "Among the strongest tenth over the 12 months to a month ago", test: top("m12_1") },
  { id: "B2", side: "buy", label: "Among the strongest tenth over the 6 months to a month ago", test: top("m6_1") },
  { id: "B3", side: "buy", label: "Among the strongest tenth over the 3 months to a month ago", test: top("m3_1") },
  { id: "B4", side: "buy", label: "Strongest tenth over 12 months and above its 10-month average", test: (r, q) => r.m12_1 >= q.m12_1.p90 && r.ma10 > 1 },
  { id: "B5", side: "buy", label: "Among the weakest tenth last month (a bounce)", test: bottom("r1") },
  { id: "B6", side: "buy", label: "Among the weakest tenth over 3 months (a bounce)", test: bottom("r3") },
  { id: "B7", side: "buy", label: "Within 5% of its 12-month high", test: (r) => r.hi >= 0.95 },
  { id: "B8", side: "buy", label: "At a new 12-month high", test: (r) => r.hi === 1 },
  { id: "B9", side: "buy", label: "Above its 10-month average", test: (r) => r.ma10 > 1 },
  { id: "B10", side: "buy", label: "3-month average above the 10-month, and price above both", test: (r) => r.ma3 > 1 && r.ma10 > 1 },
  { id: "B11", side: "buy", label: "Among the calmest tenth of stocks", test: bottom("vol") },
  { id: "B12", side: "buy", label: "Among the wildest tenth of stocks", test: top("vol") },
  { id: "B13", side: "buy", label: "Down 30% or more from its high and up last month", test: (r) => r.hi <= 0.7 && r.r1 > 0 },
  { id: "B14", side: "buy", label: "Down 50% or more from its 12-month high", test: (r) => r.hi <= 0.5 },
  { id: "B15", side: "buy", label: "Up in 9 or more of the last 12 months", test: (r) => r.ups >= 9 },
  { id: "B16", side: "buy", label: "Among the strongest tenth against its own sector over 12 months", test: top("rel") },
  { id: "B17", side: "buy", label: "Among the weakest tenth over the two years before last (long-run rebound)", test: bottom("lt") },
  { id: "B18", side: "buy", label: "Strongest third over 12 months and calmest third", test: (r, q) => r.m12_1 >= q.m12_1.p67 && r.vol <= q.vol.p33 },
  { id: "B19", side: "buy", label: "Within 5% of its high and in the calmest third", test: (r, q) => r.hi >= 0.95 && r.vol <= q.vol.p33 },
  { id: "B20", side: "buy", label: "Strongest tenth over 12 months after a down month", test: (r, q) => r.r12 >= q.r12.p90 && r.r1 < 0 },
  { id: "S1", side: "sell", label: "Below its 10-month average", test: (r) => r.ma10 < 1 },
  { id: "S2", side: "sell", label: "3-month average below the 10-month, and price below both", test: (r) => r.ma3 < 1 && r.ma10 < 1 },
  { id: "S3", side: "sell", label: "Among the weakest tenth over the 12 months to a month ago", test: bottom("m12_1") },
  { id: "S4", side: "sell", label: "Among the weakest tenth over the 6 months to a month ago", test: bottom("m6_1") },
  { id: "S5", side: "sell", label: "At a new 12-month low", test: (r) => r.lo === 1 },
  { id: "S6", side: "sell", label: "Down 20% or more from its 12-month high", test: (r) => r.hi <= 0.8 },
  { id: "S7", side: "sell", label: "Down 40% or more from its 12-month high", test: (r) => r.hi <= 0.6 },
  { id: "S8", side: "sell", label: "Among the strongest tenth last month (overextended)", test: top("r1") },
  { id: "S9", side: "sell", label: "Among the wildest tenth of stocks", test: top("vol") },
  { id: "S10", side: "sell", label: "Up in 3 or fewer of the last 12 months", test: (r) => r.ups <= 3 },
  { id: "S11", side: "sell", label: "Fell 15% or more last month", test: (r) => r.r1 <= -0.15 },
  { id: "S12", side: "sell", label: "Among the strongest tenth over the two years before last", test: top("lt") },
  { id: "S13", side: "sell", label: "Below its 10-month average and in the weaker half over 12 months", test: (r, q) => r.ma10 < 1 && r.m12_1 <= q.m12_1.p50 },
  { id: "S14", side: "sell", label: "Strongest tenth over 12 months but now below its 10-month average", test: (r, q) => r.r12 >= q.r12.p90 && r.ma10 < 1 },
];

/** Mean and t (mean over its standard error) of a list of monthly gaps. */
export function tStat(x) {
  const n = x.length;
  if (n < 2) return { n, mean: n ? x[0] : 0, t: 0 };
  const mean = x.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
  return { n, mean, t: sd > 0 ? mean / (sd / Math.sqrt(n)) : 0 };
}

/** A small seeded random stream (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
