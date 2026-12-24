// weak4 W3 (owner 2026-12-24 "Yes on everything": keep logging the rain price rows and build our own rain forecast,
// because "our pick needs to be unique"): register 2026-12-24-weak4-rain-month-forward, version rain-month-v1.
// The monthly rain cards (market.functions.ts climateCards: KXRAINLAXM, KXRAINPVDM) already read, at every build, the
// month's rain so far from the stored climate reports (climate-days.server.ts monthRain) and the Weather Service grid's
// rain over about the next week (remainingInches), and only said them in words. This turns the same two figures into a
// chance per contract: the rest of the month's rain is Gamma(shape, mean = max(grid inches, minMean)), and a contract
// "above X inches" holds when so far + rest > X. It speaks only when the grid reaches the month's end (at most
// maxDaysLeft days left), since nothing the site stores covers the days beyond it (no rain normals are stored for these
// stations). The exchange price is never read. Pure. Not advice.
import { weak4ChallengerParams } from "./challengers-params.ts";

const P = weak4ChallengerParams.rain;

export type RainInputs = { soFar: number; through: string | null; extra: number; nextMonth: string };
export type RainOut = { oursRain: number; rainSoFar: number; rainGrid: number; rainDaysLeft: number };

/** ln Gamma(x), Lanczos (g = 7, n = 9). */
function lnGamma(x: number): number {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = c[0];
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

/** Regularized lower incomplete gamma P(s, x): series below s + 1, continued fraction above. */
export function gammaP(s: number, x: number): number {
  if (!(x > 0)) return 0;
  if (x < s + 1) {
    let sum = 1 / s;
    let term = sum;
    for (let n = 1; n < 500; n++) {
      term *= x / (s + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-14) break;
    }
    return Math.min(1, sum * Math.exp(-x + s * Math.log(x) - lnGamma(s)));
  }
  let b = x + 1 - s;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - s);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return Math.max(0, 1 - Math.exp(-x + s * Math.log(x) - lnGamma(s)) * h);
}

/** The threshold a contract's label names and its side: "Above 2 inches" / "2 inches or more" (above), "below/less" (below). */
export function rainStrike(label: string): { x: number; above: boolean } | null {
  const m = /(\d+(?:\.\d+)?)/.exec(label);
  if (!m) return null;
  const above = !/\b(below|under|less|fewer|or lower)\b/i.test(label);
  return { x: Number(m[1]), above };
}

/** Days of the month not yet counted: after `through` (YYYY-MM-DD, the last day counted; null: none counted) up to
 * `nextMonth` (the first day of the next month, not included). */
export function daysLeft(through: string | null, nextMonth: string): number {
  const end = Date.parse(`${nextMonth}T00:00:00Z`);
  if (!through) return 31;
  return Math.max(0, Math.round((end - Date.parse(`${through}T00:00:00Z`)) / 86_400_000) - 1);
}

/** The challenger's chance for each labelled contract, or why it is silent. */
export function rainChallenger(rows: Array<{ ticker: string; label: string }>, inputs: RainInputs | null, params = P): { byTicker: Map<string, RainOut>; why: string | null } {
  const byTicker = new Map<string, RainOut>();
  if (!inputs || !Number.isFinite(inputs.soFar) || !Number.isFinite(inputs.extra) || inputs.soFar < 0 || inputs.extra < 0) return { byTicker, why: "no rain so far or no grid figure" };
  const left = daysLeft(inputs.through, inputs.nextMonth);
  if (left > params.maxDaysLeft) return { byTicker, why: "the grid does not reach the month's end" };
  const mean = Math.max(inputs.extra, params.minMean);
  const scale = mean / params.shape;
  for (const row of rows) {
    const k = rainStrike(row.label);
    if (!k) continue;
    const need = k.x - inputs.soFar;
    const pAbove = need <= 0 ? 1 : 1 - gammaP(params.shape, need / scale);
    const p = Math.min(0.99, Math.max(0.01, k.above ? pAbove : 1 - pAbove));
    byTicker.set(row.ticker, { oursRain: Math.round(p * 1e6) / 1e6, rainSoFar: inputs.soFar, rainGrid: inputs.extra, rainDaysLeft: left });
  }
  return { byTicker, why: byTicker.size ? null : "no contract with a threshold" };
}
