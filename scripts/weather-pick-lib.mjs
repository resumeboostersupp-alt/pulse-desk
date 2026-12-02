// Pure arithmetic for the registered test 2026-12-02-weather-corrected-pick-hit
// (scripts/backtest-weather-pick.mjs). Checked by: node --test scripts/weather-pick.test.mjs
//
// Nothing here reads a file or the network.

/** Registered admission floor: a station-day's crowd-priced ranges must sum to at least this. */
export const ADMIT_MIN_SUM = 0.8;
/** Registered BEAT bar: t at least this in both halves. */
export const BEAT_T = 2;
/** Registered TIE bar: the lower end of the 90% interval must be above this in both halves. */
export const TIE_FLOOR = -0.03;
/** Two-sided 90% normal quantile. */
export const Z90 = 1.6448536269514722;

/**
 * Index of the largest value. If the largest value is shared exactly by two or more
 * entries, tie is true (the registered rule excludes such days for the crowd's pick).
 * Returns { index: -1, tie: false } for an empty list.
 */
export function pickIndex(values) {
  let best = -Infinity, index = -1, count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (v > best) { best = v; index = i; count = 1; }
    else if (v === best) count++;
  }
  return { index, tie: count > 1 };
}

/** Admitted only if the crowd's prices sum to at least ADMIT_MIN_SUM. */
export function admitted(prices, min = ADMIT_MIN_SUM) {
  return prices.reduce((s, p) => s + p, 0) >= min - 1e-12;
}

/**
 * Mean of x over items { d: clusterKey, x: number } with a standard error clustered by d
 * (the usual cluster-robust formula with the G/(G-1) small-sample factor, G = number of clusters).
 */
export function clusteredMean(items) {
  const n = items.length;
  if (!n) return { n: 0, clusters: 0, mean: null, se: null, t: null };
  const m = items.reduce((s, it) => s + it.x, 0) / n;
  const T = new Map();
  for (const it of items) T.set(it.d, (T.get(it.d) ?? 0) + (it.x - m));
  const G = T.size;
  let v = 0;
  for (const t of T.values()) v += t * t;
  const se = G > 1 && v > 0 ? Math.sqrt((G / (G - 1)) * v) / n : G > 1 ? 0 : null;
  return { n, clusters: G, mean: m, se, t: se ? m / se : null };
}

/** The 90% interval mean +/- Z90 * se. */
export function interval90(mean, se) {
  if (mean == null || se == null) return null;
  return [mean - Z90 * se, mean + Z90 * se];
}

/**
 * The registered pass rule over the two halves' { mean, se, t } results.
 * BEAT: mean > 0 and t >= 2 in both. TIE: not BEAT and the 90% interval's lower end > -0.03 in both. LOSES otherwise.
 */
export function verdictOf(halves) {
  if (halves.length !== 2 || halves.some((h) => h.mean == null)) return "VOID";
  const beat = halves.every((h) => h.mean > 0 && h.t != null && h.t >= BEAT_T);
  if (beat) return "BEAT";
  const tie = halves.every((h) => { const iv = interval90(h.mean, h.se); return iv != null && iv[0] > TIE_FLOOR; });
  return tie ? "TIE" : "LOSES";
}

/** d for one day: (ours right) - (crowd right), each 1 or 0. */
export function dOf(oursRight, crowdRight) {
  return (oursRight ? 1 : 0) - (crowdRight ? 1 : 0);
}

/** A model centre within 0.5 F of any finite range edge (edges at lo - 0.5 and hi + 0.5). */
export function isBoundary(mu, ranges, within = 0.5) {
  for (const { lo, hi } of ranges) {
    if (Number.isFinite(lo) && Math.abs(mu - (lo - 0.5)) <= within) return true;
    if (Number.isFinite(hi) && Math.abs(mu - (hi + 0.5)) <= within) return true;
  }
  return false;
}

/** Seeded generator (mulberry32), so every placebo shuffle is reproducible. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle of a copy. */
export function shuffled(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
