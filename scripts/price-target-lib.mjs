// Pure maths for the 12-month price range and target (register 2026-12-02-price-target-12m).
// Shared by scripts/backtest-price-target.mjs and the live reader in src/lib/price-target.ts, so the
// page computes a range exactly the way the history test did.

export const PCTS = [0.1, 0.25, 0.5, 0.75, 0.9];
export const SWING_MONTHS = 36;
export const HORIZON = 12;

/** Standard deviation (dividing by n-1) of the 36 monthly log returns in 37 month-end closes, oldest first. Null when a close is missing or not positive. */
export function swingOf(closes) {
  if (!Array.isArray(closes) || closes.length !== SWING_MONTHS + 1) return null;
  const r = [];
  for (let i = 1; i < closes.length; i++) {
    const a = closes[i - 1], b = closes[i];
    if (!(a > 0) || !(b > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return null;
    r.push(Math.log(b / a));
  }
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const v = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  const sd = Math.sqrt(v);
  return sd > 0 ? sd : null;
}

/** Percentile p (0 to 1) of an ascending array, straight-line between neighbours. */
export function quantile(sorted, p) {
  const n = sorted.length;
  if (!n) return NaN;
  const at = p * (n - 1), lo = Math.floor(at), hi = Math.ceil(at);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/** Which swing group (0 calm, 1 middle, 2 wild) a swing falls in, given the two tercile cuts. */
export const groupOf = (s, cuts) => (s <= cuts[0] ? 0 : s <= cuts[1] ? 1 : 2);

/** The two tercile cuts of a list of swings. */
export function tercileCuts(swings) {
  const a = [...swings].sort((x, y) => x - y);
  return [quantile(a, 1 / 3), quantile(a, 2 / 3)];
}

/** The 12-month scale of a monthly swing. */
export const yearScale = (s) => s * Math.sqrt(HORIZON);

/** Price edges at the five percentiles, from today's close, the stock's swing and the group's z percentiles. */
export function edges(close, s, zq) {
  return zq.map((q) => close * Math.exp(q * yearScale(s)));
}

/** Pinball loss of a predicted percentile q (at level p) against the outcome y. */
export const pinball = (y, q, p) => (y >= q ? p * (y - q) : (1 - p) * (q - y));
