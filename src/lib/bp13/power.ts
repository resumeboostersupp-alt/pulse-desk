// bp13 (register 2026-12-28-bp13-buy-gate-map-read): how likely a gate is to pass a good forecast and a useless one.
// GOOD: every bet it makes is worth 2 cents a share after the fee, so its chance sits 4.75 points from the middle of the
// quote (1.75 cents of fee at even money, 1 cent of half spread, 2 cents of profit). USELESS: a true mean of 0.
// Normal approximation, every unit taken as independent: units that share a day carry less, so a figure here is a
// ceiling for the good forecast. Descriptive; no bar is read from here and none is changed. Pure.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { normCdf } from "../bp7/sequential.ts";

export const GOOD = { profit: 0.02, fee: 0.0175, halfSpread: 0.01, get distance() { return this.profit + this.fee + this.halfSpread; }, shareSd: 0.48 };

/** Mean and spread of one unit: money after fees per share, or the paired Brier difference against the price. */
export const moneyUnit = { mean: GOOD.profit, sd: GOOD.shareSd };
export const brierUnit = (sd = 2 * GOOD.distance * GOOD.shareSd) => ({ mean: GOOD.distance ** 2, sd });

/** Chance that n units clear z >= overall and, when asked, z >= half in each of two equal halves. */
export function passChance(mean: number, sd: number, n: number, overall: number, half: number | null = null): number {
  if (!(n > 0) || !(sd > 0)) return 0;
  if (half == null) return 1 - normCdf(overall - (mean / sd) * Math.sqrt(n));
  // z1, z2 ~ N(m, 1) for the halves; the whole is (z1 + z2) / sqrt 2. Integrate over z1.
  const m = (mean / sd) * Math.sqrt(n / 2);
  const step = 0.005;
  let p = 0;
  for (let z = Math.max(half, m - 8) + step / 2; z < Math.max(half, m) + 8; z += step) {
    const dens = Math.exp(-((z - m) ** 2) / 2) / Math.sqrt(2 * Math.PI);
    p += dens * step * (1 - normCdf(Math.max(half, overall * Math.SQRT2 - z) - m));
  }
  return Math.min(1, p);
}

/** Units needed for `power` of clearing a single bar at z >= overall. */
export function unitsNeeded(mean: number, sd: number, overall: number, power = 0.8): number {
  let lo = 0;
  let hi = 6;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (normCdf(mid) < power) lo = mid;
    else hi = mid;
  }
  return Math.ceil((((overall + lo) * sd) / mean) ** 2);
}

const logit = (p: number) => Math.log(p / (1 - p));
/**
 * The props gate judges the price pulled a small way (weight b) toward our model. How sure must our own model be, at an
 * even-money price, before that pulled chance is `distance` away from the price?
 */
export function modelNeeded(b: number, distance: number, price = 0.5): number {
  const x = logit(price) + (logit(price + distance) - logit(price)) / b;
  return 1 / (1 + Math.exp(-x));
}
