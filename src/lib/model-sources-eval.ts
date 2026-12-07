// The evaluation used by the model-sources tests (register 2026-12-07-sources-worldbank-fx,
// 2026-12-07-sources-owid-commodities, 2026-12-07-sec-fundamentals-history), kept behind one small interface.
//
// WHY AN INTERFACE: the picks-models builder is writing the site's generic walk-forward harness
// (src/lib/model-eval.ts). It was not on origin/main when these tests were built, so this file holds the minimum the
// registered rules need — per-period units after cost, mean, t, halves and the registered verdict words — behind
// `Evaluator`. When model-eval.ts lands, `evaluator` below can be swapped for an adapter over it without touching the
// features, the scripts or the results. Every rule here is fixed in advance (no fitted parameter), so walk-forward
// reduces to "each decision uses only figures published by its date", which the feature code enforces (usableFrom).
//
// Pure; no host, no store.

export type Unit = { period: string; value: number };
export type Half = { from: string | null; mean: number | null };
export type PeriodStats = { periods: number; mean: number | null; t: number | null; halves: [Half, Half] };

/** What every evaluator must give the model-sources tests. */
export interface Evaluator {
  /** Units grouped by period (mean within a period), then mean over periods, its plain t and the two halves. */
  periodStats(units: readonly Unit[], opts?: { neweyWestLags?: number }): PeriodStats;
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);

/** t of the mean; with lags > 0 a Newey-West (Bartlett) standard error. Null under 3 values or zero spread. */
export function tStat(xs: readonly number[], lags = 0): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const m = mean(xs)!;
  const d = xs.map((x) => x - m);
  let v = d.reduce((a, x) => a + x * x, 0) / n;
  for (let l = 1; l <= Math.min(lags, n - 1); l++) {
    let c = 0;
    for (let i = l; i < n; i++) c += d[i] * d[i - l];
    v += 2 * (1 - l / (lags + 1)) * (c / n);
  }
  const se = Math.sqrt(v / (n - 1));
  return se > 0 && Number.isFinite(se) ? m / se : null;
}

export const localEvaluator: Evaluator = {
  periodStats(units, opts = {}) {
    const by = new Map<string, number[]>();
    for (const u of units) if (Number.isFinite(u.value)) (by.get(u.period) ?? by.set(u.period, []).get(u.period)!).push(u.value);
    const periods = [...by.keys()].sort();
    const series = periods.map((p) => mean(by.get(p)!)!);
    const mid = Math.floor(series.length / 2);
    const half = (a: number, b: number): Half => ({ from: periods[a] ?? null, mean: b > a ? mean(series.slice(a, b)) : null });
    return { periods: series.length, mean: mean(series), t: tStat(series, opts.neweyWestLags ?? 0), halves: [half(0, mid), half(mid, series.length)] };
  },
};

/** The evaluator in use. Swap here for an adapter over src/lib/model-eval.ts once it is on main. */
export const evaluator: Evaluator = localEvaluator;

export type YearlyVerdict = "passed" | "did not pass" | "too few to tell";

/** The yearly rule of 2026-12-07-sources-worldbank-fx and -owid-commodities: t >= 2.5, both halves > 0, >= 12 years. */
export function yearlyVerdict(s: PeriodStats, tBar = 2.5, minPeriods = 12): YearlyVerdict {
  if (s.periods < minPeriods) return "too few to tell";
  return s.mean != null && s.mean > 0 && s.t != null && s.t >= tBar && s.halves.every((h) => h.mean != null && h.mean > 0) ? "passed" : "did not pass";
}
