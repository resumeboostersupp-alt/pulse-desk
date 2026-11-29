// Arithmetic for event contracts: what a bucket covers, what a forecast says
// about it, and how to score a stated probability once the answer is known.
// Shared by the scoring script, the live cards and the grader.

export type Strike = { type: string | null | undefined; floor: number | null | undefined; cap: number | null | undefined };

/** Whether a whole-degree reading settles this contract "yes". */
export function strikeHolds(strike: Strike, reading: number): boolean | null {
  const { type, floor, cap } = strike;
  if (type === "greater" && floor != null) return reading > floor;
  if (type === "less" && cap != null) return reading < cap;
  if (type === "between" && floor != null && cap != null) return reading >= floor && reading <= cap;
  if (type === "greater_or_equal" && floor != null) return reading >= floor;
  if (type === "less_or_equal" && cap != null) return reading <= cap;
  return null;
}

/** Standard normal cumulative probability. */
export function phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

/**
 * Chance the official whole-degree reading lands in a bucket, given a set of
 * forecast values. Each value is blurred by `spread` degrees, because a
 * forecast is never exact and an ensemble is usually too sure of itself.
 * One value is a single forecast; many are an ensemble.
 */
export function bucketChance(strike: Strike, forecasts: number[], spread: number): number | null {
  if (!forecasts.length || !(spread > 0)) return null;
  // A reading rounds to the nearest degree, so a bucket reaches half a degree past its ends.
  let lo = -Infinity;
  let hi = Infinity;
  const { type, floor, cap } = strike;
  if (type === "greater" && floor != null) lo = floor + 0.5;
  else if (type === "greater_or_equal" && floor != null) lo = floor - 0.5;
  else if (type === "less" && cap != null) hi = cap - 0.5;
  else if (type === "less_or_equal" && cap != null) hi = cap + 0.5;
  else if (type === "between" && floor != null && cap != null) {
    lo = floor - 0.5;
    hi = cap + 0.5;
  } else return null;
  let total = 0;
  for (const f of forecasts) total += phi((hi - f) / spread) - phi((lo - f) / spread);
  return Math.min(1, Math.max(0, total / forecasts.length));
}

/** Degrees of blur applied to a forecast before it is turned into odds. Written down before scoring. */
export const DAY_AHEAD_SPREAD = 2.5;
export const ENSEMBLE_SPREAD = 1.5;

/** Squared miss of a stated probability. 0 is perfect, 0.25 is what always saying 50% scores. */
export const brier = (p: number, happened: boolean) => (p - (happened ? 1 : 0)) ** 2;

export const PRICE_BANDS: Array<[number, number]> = [[0, 0.1], [0.1, 0.3], [0.3, 0.5], [0.5, 0.7], [0.7, 0.9], [0.9, 1.0001]];
export const bandOf = (p: number) => PRICE_BANDS.findIndex(([lo, hi]) => p >= lo && p < hi);
export const bandLabel = (i: number) => `${Math.round(PRICE_BANDS[i][0] * 100)}–${Math.min(100, Math.round(PRICE_BANDS[i][1] * 100))}%`;

/** A moneyline such as "+150" or "-180" as the chance it implies, before removing the bookmaker's margin. */
export function moneylineChance(odds: string | number | null | undefined): number | null {
  const n = Number(String(odds ?? "").replace("+", ""));
  if (!Number.isFinite(n) || n === 0 || Math.abs(n) < 100) return null;
  return n > 0 ? 100 / (n + 100) : -n / (-n + 100);
}

/** Home team's chance with the bookmaker's margin split out of both sides. */
export function fairHomeChance(home: string | number | null | undefined, away: string | number | null | undefined): number | null {
  const h = moneylineChance(home);
  const a = moneylineChance(away);
  return h == null || a == null ? null : h / (h + a);
}
