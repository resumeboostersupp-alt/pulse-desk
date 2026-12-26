// bp7 (beat the price, round 7 of 40): the false-pass rate of the register's sequential design under the null, by
// simulation, against looking repeatedly with the fixed bar (t >= 2 at every look) and against one look at the end.
// Seeded, so the figures in research/bp7/sequential.md reproduce exactly:
//
//   node --experimental-strip-types scripts/bp7-sequential-sim.mjs            (prints JSON)
//
// No network, no stored rows: synthetic draws only.
import { boundaries, tToZ } from "../src/lib/bp7/sequential.ts";

/** Mulberry32: a small seeded generator. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(u) {
  let s = 0;
  while (s === 0) s = u();
  return Math.sqrt(-2 * Math.log(s)) * Math.cos(2 * Math.PI * u());
}

/** Scenario A: the statistic is exactly normal (Brownian information), K equally spaced looks. */
function brownian({ K, alpha, kind, sims, drift = 0, seed }) {
  const ts = Array.from({ length: K }, (_, i) => (i + 1) / K);
  const { bounds } = boundaries(ts, alpha, kind);
  const u = rng(seed);
  let seq = 0, naive = 0, fixed = 0, stopT = 0;
  for (let s = 0; s < sims; s++) {
    let b = 0, tPrev = 0, hitSeq = false, hitNaive = false, z = 0, stop = 1;
    for (let k = 0; k < K; k++) {
      const dt = ts[k] - tPrev;
      b += Math.sqrt(dt) * gauss(u) + drift * dt;
      tPrev = ts[k];
      z = b / Math.sqrt(ts[k]);
      if (!hitSeq && z >= bounds[k]) { hitSeq = true; stop = ts[k]; }
      if (z >= 2) hitNaive = true;
    }
    stopT += stop;
    if (hitSeq) seq++;
    if (hitNaive) naive++;
    if (z >= 2) fixed++;
  }
  return { K, alpha, kind, sims, drift, bounds: bounds.map((x) => +x.toFixed(3)), sequential: seq / sims, naiveT2EveryLook: naive / sims, oneLookT2: fixed / sims, meanStopFraction: +(stopT / sims).toFixed(3), mcSe: +Math.sqrt((alpha * (1 - alpha)) / sims).toFixed(5) };
}

/**
 * Scenario B: the register's own statistic. Rows come in due-day clusters (a shared day effect plus row noise, as
 * Props and Weather rows do); at each look the mean d is t-tested with the CR1 clustered standard error by day, the t
 * goes to z through the Student tail with G - 1 df (the register's rule since algo1), and both halves' means must be
 * above 0 (the register's usual extra bar).
 */
function clustered({ days, looksAt, rowsPerDay, dayEffectSd, rowSd, mean, alpha, kind, sims, seed, halves }) {
  const planned = days * rowsPerDay;
  const ts = looksAt.map((g, i) => (i === looksAt.length - 1 ? 1 : (g * rowsPerDay) / planned));
  const { bounds } = boundaries(ts, alpha, kind);
  const u = rng(seed);
  let seq = 0, naive = 0, fixed = 0;
  for (let s = 0; s < sims; s++) {
    const dayMeans = [];
    const dayRows = [];
    for (let g = 0; g < days; g++) {
      const e = dayEffectSd * gauss(u);
      const rows = [];
      for (let r = 0; r < rowsPerDay; r++) rows.push(mean + e + rowSd * gauss(u));
      dayRows.push(rows);
      dayMeans.push(rows.reduce((a, b) => a + b, 0) / rows.length);
    }
    let hitSeq = false, hitNaive = false, lastOk = false;
    looksAt.forEach((G, k) => {
      const rows = dayRows.slice(0, G).flat();
      const n = rows.length;
      const m = rows.reduce((a, b) => a + b, 0) / n;
      // CR1: sum over days of (sum of residuals)^2, times G/(G-1) (n-1)/(n-p) with p = 1.
      let v = 0;
      for (let g = 0; g < G; g++) {
        const r = dayRows[g].reduce((a, b) => a + (b - m), 0);
        v += r * r;
      }
      const se = Math.sqrt((v / (n * n)) * (G / (G - 1)) * ((n - 1) / (n - 1)));
      const t = m / se;
      const z = tToZ(t, G);
      const mid = Math.floor(G / 2);
      const h1 = dayRows.slice(0, mid).flat();
      const h2 = dayRows.slice(mid, G).flat();
      const halvesOk = !halves || (h1.reduce((a, b) => a + b, 0) > 0 && h2.reduce((a, b) => a + b, 0) > 0);
      if (!hitSeq && z != null && z >= bounds[k] && halvesOk) hitSeq = true;
      if (t >= 2 && halvesOk) hitNaive = true;
      if (k === looksAt.length - 1) lastOk = t >= 2 && halvesOk;
    });
    if (hitSeq) seq++;
    if (hitNaive) naive++;
    if (lastOk) fixed++;
  }
  return { days, looksAt, rowsPerDay, dayEffectSd, rowSd, mean, alpha, kind, sims, halves, bounds: bounds.map((x) => +x.toFixed(3)), sequential: seq / sims, naiveT2EveryLook: naive / sims, oneLookT2: fixed / sims, mcSe: +Math.sqrt((alpha * (1 - alpha)) / sims).toFixed(5) };
}

export function run() {
  const out = { seeded: true, brownian: [], clustered: [] };
  for (const kind of ["obf", "pocock"]) {
    for (const K of [2, 4, 6]) out.brownian.push(brownian({ K, alpha: 0.025, kind, sims: 200_000, seed: 7 + K }));
  }
  // Power at the same drift (a true gain giving z ~ 2.8 at the end): sequential gives up little against one look.
  out.brownian.push(brownian({ K: 4, alpha: 0.025, kind: "obf", sims: 100_000, drift: 2.8, seed: 99 }));
  out.brownian.push(brownian({ K: 4, alpha: 0.025, kind: "pocock", sims: 100_000, drift: 2.8, seed: 99 }));
  const base = { days: 40, looksAt: [10, 20, 30, 40], rowsPerDay: 30, dayEffectSd: 0.01, rowSd: 0.05, alpha: 0.025, sims: 50_000 };
  out.clustered.push(clustered({ ...base, mean: 0, kind: "obf", seed: 11, halves: false }));
  out.clustered.push(clustered({ ...base, mean: 0, kind: "obf", seed: 12, halves: true }));
  out.clustered.push(clustered({ ...base, mean: 0, kind: "pocock", seed: 13, halves: true }));
  out.clustered.push(clustered({ ...base, days: 20, looksAt: [5, 10, 15, 20], mean: 0, kind: "obf", seed: 14, halves: true }));
  out.clustered.push(clustered({ ...base, mean: 0.004, kind: "obf", seed: 15, halves: true }));
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(run(), null, 1));
