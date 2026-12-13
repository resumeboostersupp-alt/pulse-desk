// Scoring of the stage C registrations (research/register.json): 2026-12-13-datafound-j1-filing-reaction (alignment
// test) and 2026-12-13-datafound-j5-halts-descriptive (description, no pass rule). Pure: rows in, result out.
import { REASON_CODES } from "../halts.ts";

/** Two-sided sign test p-value for k successes in n (normal approximation with continuity correction; exact below 30). */
export function signTestP(k: number, n: number): number {
  if (n <= 0) return 1;
  if (n < 30) {
    const choose = (a: number, b: number) => {
      let r = 1;
      for (let i = 1; i <= b; i++) r = (r * (a - b + i)) / i;
      return r;
    };
    const lo = Math.min(k, n - k);
    let tail = 0;
    for (let i = 0; i <= lo; i++) tail += choose(n, i) / 2 ** n;
    return Math.min(1, 2 * tail);
  }
  const z = (Math.abs(k - n / 2) - 0.5) / Math.sqrt(n / 4);
  return Math.min(1, 2 * (1 - normalCdf(z)));
}
function normalCdf(z: number): number {
  // Abramowitz and Stegun 26.2.17.
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - p : p;
}

export const median = (xs: readonly number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quantile = (xs: readonly number[], q: number): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};

export type PairDiff = { d: number };
export type PartResult = { n: number; min: number; share: number | null; medianD: number | null; p: number | null; passes: boolean | null; why: string };

/** One part of J1: per-filing differences d; passes when n >= min, share(d > 0) >= 0.6 and p < 0.001. Ties (d = 0) count as not above. */
export function scorePart(ds: readonly number[], min: number): PartResult {
  const n = ds.length;
  const k = ds.filter((d) => d > 0).length;
  if (n < min) return { n, min, share: n ? k / n : null, medianD: median(ds), p: null, passes: null, why: `too few filings (${n} of the ${min} the registration needs): not judged` };
  const share = k / n;
  const p = signTestP(k, n);
  const passes = share >= 0.6 && p < 0.001;
  return { n, min, share, medianD: median(ds), p, passes, why: passes ? "passes" : `fails (${(share * 100).toFixed(1)}% above zero, p = ${p.toExponential(2)})` };
}

export type HaltOutcome = { code: string; rel: number | null };
export type HaltGroupRow = { group: string; n: number; noClose: number; median: number | null; p10: number | null; p90: number | null };

export function describeHalts(rows: readonly HaltOutcome[]): HaltGroupRow[] {
  const by = new Map<string, HaltOutcome[]>();
  for (const r of rows) {
    const g = REASON_CODES[r.code]?.group ?? "other";
    if (!by.has(g)) by.set(g, []);
    by.get(g)!.push(r);
  }
  return [...by].map(([group, rs]) => {
    const xs = rs.map((r) => r.rel).filter((x): x is number => x != null && Number.isFinite(x));
    const enough = xs.length >= 30;
    return { group, n: rs.length, noClose: rs.length - xs.length, median: enough ? median(xs) : null, p10: enough ? quantile(xs, 0.1) : null, p90: enough ? quantile(xs, 0.9) : null };
  }).sort((a, b) => b.n - a.n);
}
