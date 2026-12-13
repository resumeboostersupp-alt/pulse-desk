// models5 stage B: the pooled-panel swing forecast (register 2026-12-13-m5-vol-panel-history) for one stock, and the
// market state (2026-12-13-m5-regime-history). Pure: the fitted coefficients come from src/lib/models5-b-results.ts.
// Inputs are read through the decision close only, exactly as the history script built them.

export const VOL_ID = "2026-12-13-m5-vol-panel-history";
export const REGIME_ID = "2026-12-13-m5-regime-history";
export const RANKER_ID = "2026-12-13-m5-ranker-history";
export const STAGE_B_FWD_ID = "2026-12-13-m5-stage-b-forward";
export const VOL_PAGES_FWD_ID = "2026-12-13-m5-vol-forward-pages";
export const VOL_DAY_KIND = "m5-vol";
export const REGIME_KIND = "m5-regime-day";

export const VOL_COLS = ["const", "lnRV1", "lnRV5", "lnRV22", "lnPK1", "lnPK5", "lnPK22", "lnGAP5", "E", "lnVIX"] as const;
export type VolCol = (typeof VOL_COLS)[number];

/** Plain words for each input, for "the three inputs that moved this reading most". */
export const INPUT_WORDS: Record<Exclude<VolCol, "const">, string> = {
  lnRV1: "the last session's move",
  lnRV5: "the last week's moves",
  lnRV22: "the last month's moves",
  lnPK1: "the last session's high-to-low range",
  lnPK5: "the last week's high-to-low ranges",
  lnPK22: "the last month's high-to-low ranges",
  lnGAP5: "this week's overnight gaps",
  E: "an earnings report inside the window",
  lnVIX: "the market's fear gauge (VIX)",
};

export type VolFit = { cols: string[]; beta: number[]; c: number };
export type Bars = { open: ArrayLike<number>; high: ArrayLike<number>; low: ArrayLike<number>; close: ArrayLike<number> };

const FLOOR = 1e-8;

/** The ten inputs at the last bar (needs 23 bars). Null when too short. */
export function volInputs(b: Bars, earningsInWindow: boolean, vix: number | null): Record<VolCol, number> | null {
  const n = b.close.length;
  if (n < 23) return null;
  const t = n - 1;
  const r = (k: number) => Math.log(b.close[k] / b.close[k - 1]);
  const r2 = (k: number) => r(k) ** 2;
  const pk = (k: number) => {
    const H = b.high[k], L = b.low[k];
    return H > L && L > 0 ? Math.log(H / L) ** 2 / (4 * Math.LN2) : r2(k);
  };
  const gap = (k: number) => (b.open[k] > 0 ? Math.log(b.open[k] / b.close[k - 1]) ** 2 : 0);
  const m = (f: (k: number) => number, w: number) => { let a = 0; for (let k = t - w + 1; k <= t; k++) a += f(k); return a / w; };
  const ln = (x: number) => Math.log(Math.max(x, FLOOR));
  const x = {
    const: 1,
    lnRV1: ln(r2(t)), lnRV5: ln(m(r2, 5)), lnRV22: ln(m(r2, 22)),
    lnPK1: ln(pk(t)), lnPK5: ln(m(pk, 5)), lnPK22: ln(m(pk, 22)),
    lnGAP5: ln(m(gap, 5)),
    E: earningsInWindow ? 1 : 0,
    lnVIX: Math.log(vix != null && vix > 0 ? vix : 18),
  };
  return Object.values(x).every(Number.isFinite) ? x : null;
}

/** Forecast variance of the h-session log move: h x exp(x'beta) x c. */
export function volForecast(fit: VolFit, x: Record<string, number>, h: number): number | null {
  let e = 0;
  for (let a = 0; a < fit.cols.length; a++) {
    const v = x[fit.cols[a]];
    if (!Number.isFinite(v)) return null;
    e += fit.beta[a] * v;
  }
  const F = h * Math.exp(e) * fit.c;
  return Number.isFinite(F) && F > 0 ? F : null;
}

/** The inputs whose term moved this reading most against the training average: |beta x (x - mean)|, largest first. */
export function topInputs(fit: VolFit, x: Record<string, number>, means: Record<string, number>, k = 3): Array<{ col: string; words: string; push: "wider" | "narrower"; size: number }> {
  const out: Array<{ col: string; words: string; push: "wider" | "narrower"; size: number }> = [];
  fit.cols.forEach((c, a) => {
    if (c === "const" || means[c] == null || !Number.isFinite(x[c])) return;
    const d = fit.beta[a] * (x[c] - means[c]);
    if (!Number.isFinite(d) || d === 0) return;
    out.push({ col: c, words: INPUT_WORDS[c as Exclude<VolCol, "const">] ?? c, push: d > 0 ? "wider" : "narrower", size: Math.abs(d) });
  });
  return out.sort((p, q) => q.size - p.size).slice(0, k);
}

/** A typical move as a share of price from a variance of log moves: exp(sqrt F) - 1. */
export const typicalMove = (F: number): number => Math.expm1(Math.sqrt(F));

// ------------------------------------------------------------------ market state

export type MarketState = "calm" | "mixed" | "stressed";
export const STATE_WORDS: Record<MarketState, string> = {
  calm: "Calm: the market fund's swing is in the lowest third of its last three years and most stocks are above their 50-session average.",
  mixed: "Mixed: neither calm nor stressed by the fixed rule.",
  stressed: "Stressed: the market fund's swing is in the highest third of its last three years and most stocks are below their 50-session average.",
};

/** The registered label: pct = share of the previous (up to 756, at least 252) 20-session swings at or below today's; breadth = share above their 50-session average. */
export function stateOf(pct: number | null, breadth: number | null): MarketState | null {
  if (pct == null || breadth == null || !Number.isFinite(pct) || !Number.isFinite(breadth)) return null;
  if (pct >= 2 / 3 && breadth < 0.5) return "stressed";
  if (pct < 1 / 3 && breadth >= 0.5) return "calm";
  return "mixed";
}

/** The 20-session swing percentile of a close series at its last bar (needs 20 + 252 + 1 bars). */
export function swingPercentile(closes: ArrayLike<number>, lookback = 756, minLookback = 252): number | null {
  const n = closes.length;
  const v20: number[] = new Array(n).fill(NaN);
  for (let t = 20; t < n; t++) {
    let s = 0;
    for (let k = t - 19; k <= t; k++) s += Math.log(closes[k] / closes[k - 1]) ** 2;
    v20[t] = Math.sqrt(s / 20);
  }
  const t = n - 1;
  const from = Math.max(20, t - lookback);
  if (t - from < minLookback || !Number.isFinite(v20[t])) return null;
  let below = 0;
  for (let k = from; k < t; k++) if (v20[k] <= v20[t]) below++;
  return below / (t - from);
}
