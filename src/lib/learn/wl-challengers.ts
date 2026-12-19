// learn1 stage 2 (2026-12-19): the winners and losers model's challengers and the promotion rule. Pure: no I/O.
// Register 2026-12-19-learn1-wl-challenger-a1-history, -a2-history, -promotion-rule, -challenger-b-survivorship
// (all written before any challenger run). The inputs are computed in scripts/learn-wl-challenger.mjs (Actions only);
// the helpers here are the parts that need tests.

export const A1_ID = "2026-12-19-learn1-wl-challenger-a1-history";
export const A2_ID = "2026-12-19-learn1-wl-challenger-a2-history";
export const PROMOTION_ID = "2026-12-19-learn1-wl-promotion-rule";
export const SURVIVOR_ID = "2026-12-19-learn1-wl-challenger-b-survivorship";

/** Stock-level inputs A1 adds after the 21 (ranked across each date like them), in column order. */
export const A1_STOCK = ["dvol20", "volSurge", "volTrend", "dtc", "siChange", "svShare20", "svShareChg", "earnDrift", "earnAge"] as const;
/** Market-level inputs (one value a date, its percentile among the previous 1,260 sessions less 0.5; not ranked). */
export const A1_MARKET = ["rgSpy63", "rgSpyVol20", "rgCredit", "rgRates"] as const;
/** Stock-level inputs A2 adds after A1's stock-level ones (fundamentals follow, named by the run). */
export const A2_STOCK = ["insider63", "f4n63", "ev8k21", "dealFin120", "dealStrat120", "halt63", "indMom63", "indRel63"] as const;

export const SETTINGS = {
  finraLag: 8,
  finraMaxAge: 40,
  earnWindow: 63,
  pastLook: 1260,
  pastMin: 252,
  minNamesA2: 300,
  peersMin: 5,
  fundMaxAge: 130,
  fundCoverage: 0.3,
  importanceRows: 60_000,
  importanceSeed: 20261219,
  holmAlpha: 0.05,
} as const;

/** Index of the last element of ascending `xs` at or below x, or -1. */
export function lastAtOrBelow(xs: ArrayLike<number>, x: number): number {
  let lo = 0, hi = xs.length;
  while (lo < hi) { const md = (lo + hi) >> 1; if (xs[md] <= x) lo = md + 1; else hi = md; }
  return lo - 1;
}

/** How many elements of ascending `xs` lie in (lo, hi]. */
export function countIn(xs: ArrayLike<number>, lo: number, hi: number): number {
  return Math.max(0, lastAtOrBelow(xs, hi) - lastAtOrBelow(xs, lo));
}

/** The percentile of q[m] among the finite q[m-look..m-1] (ties count half), less 0.5; 0 when fewer than `min` or q[m] missing. */
export function pastPercentile(q: ArrayLike<number>, m: number, look: number = SETTINGS.pastLook, min: number = SETTINGS.pastMin): number {
  const x = q[m];
  if (!Number.isFinite(x)) return 0;
  let n = 0, below = 0;
  for (let i = Math.max(0, m - look); i < m; i++) {
    const v = q[i];
    if (!Number.isFinite(v)) continue;
    n++;
    if (v < x) below++;
    else if (v === x) below += 0.5;
  }
  return n >= min ? below / n - 0.5 : 0;
}

/** One-sided p from a t (normal). */
export function pUpperNormal(t: number): number {
  if (!Number.isFinite(t)) return 1;
  // Abramowitz and Stegun 7.1.26 on erfc.
  const z = t / Math.SQRT2;
  const a = Math.abs(z), k = 1 / (1 + 0.3275911 * a);
  const erfc = k * Math.exp(-a * a) * (0.254829592 + k * (-0.284496736 + k * (1.421413741 + k * (-1.453152027 + k * 1.061405429))));
  return z >= 0 ? erfc / 2 : 1 - erfc / 2;
}

/** Holm's step-down at alpha: which of the p values are rejected (true = survives). */
export function holm(ps: readonly number[], alpha: number = SETTINGS.holmAlpha): boolean[] {
  const order = ps.map((p, i) => [p, i] as const).sort((a, b) => a[0] - b[0]);
  const out = ps.map(() => false);
  for (let r = 0; r < order.length; r++) {
    if (!(order[r][0] <= alpha / (order.length - r))) break;
    out[order[r][1]] = true;
  }
  return out;
}

export type ChallengerArm = {
  challenger: "a1" | "a2";
  h: number;
  /** The challenger's model pass rule on its report period. */
  passes: boolean;
  /** Paired per-date log-loss gain over the champion on the same rows (positive = challenger better). */
  gain: { mean: number | null; t: number | null; dates: number };
  reportLogLoss: number | null;
};

export type PromotionCell = { h: number; promoted: "a1" | "a2" | null; live: false; arms: Array<ChallengerArm & { p: number; holm: boolean; qualifies: boolean }>; why: string };

/** 2026-12-19-learn1-wl-promotion-rule over every (challenger, horizon) arm of the round. */
export function promotion(arms: readonly ChallengerArm[]): PromotionCell[] {
  const ps = arms.map((a) => (a.gain.t == null ? 1 : pUpperNormal(a.gain.t)));
  const keep = holm(ps);
  const scored = arms.map((a, i) => ({ ...a, p: Math.round(ps[i] * 1e6) / 1e6, holm: keep[i], qualifies: a.passes && (a.gain.t ?? -Infinity) >= 2 && keep[i] }));
  const hs = [...new Set(arms.map((a) => a.h))].sort((x, y) => x - y);
  return hs.map((h) => {
    const here = scored.filter((a) => a.h === h);
    const q = here.filter((a) => a.qualifies).sort((a, b) => (a.reportLogLoss ?? Infinity) - (b.reportLogLoss ?? Infinity));
    const promoted = q[0]?.challenger ?? null;
    const why = promoted
      ? `${promoted} passed, beat the champion on the same rows (t ${here.find((a) => a.challenger === promoted)?.gain.t}) and survived Holm; promoted, not live until a live input path exists`
      : here.map((a) => `${a.challenger}: ${!a.passes ? "did not pass its model rule" : (a.gain.t ?? -Infinity) < 2 ? "did not beat the champion by t 2" : "lost under Holm"}`).join("; ");
    return { h, promoted, live: false as const, arms: here, why };
  });
}
