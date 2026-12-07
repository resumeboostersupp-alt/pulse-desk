// Small gradient-boosted regression trees in plain TypeScript, for register entry
// 2026-12-07-picks-boosted-trees-holdout. Pure: no server, no clock, no imports. Every setting is the entry's and is
// fixed here; the script that scores the entry (scripts/backtest-models3.mjs) passes nothing but rows and a seed.
//
// Inputs are standardised ranks (the picks engine's mo.z: (rank - 0.5) x sqrt(12), so within [-sqrt(3), sqrt(3)]),
// cut into 16 equal-width bins. Squared loss; each tree is grown depth-first to depth 3 on a random half of the rows;
// a split needs MIN_LEAF rows on each side; a leaf's value is its residual sum / (rows + 1).

export const BOOST_RULE: Readonly<BoostRule> = Object.freeze({ rounds: 200, rate: 0.05, depth: 3, minLeaf: 500, bins: 16, subsample: 0.5, lo: -Math.sqrt(3), hi: Math.sqrt(3) });

export type BoostNode = { f: number; bin: number; left: number; right: number } | { leaf: number };
export type BoostModel = { base: number; rate: number; k: number; trees: BoostNode[][] };
export type BoostRule = { rounds: number; rate: number; depth: number; minLeaf: number; bins: number; subsample: number; lo: number; hi: number };

/** The same generator the site's tests use (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bin of a standardised value: 0..bins-1, equal widths over [lo, hi]; outside values go to the end bins. */
export function binOf(x: number, rule: Pick<BoostRule, "bins" | "lo" | "hi"> = BOOST_RULE): number {
  if (!Number.isFinite(x)) return 0;
  const b = Math.floor(((x - rule.lo) / (rule.hi - rule.lo)) * rule.bins);
  return b < 0 ? 0 : b >= rule.bins ? rule.bins - 1 : b;
}

/** Row-major k-column values to bins. */
export function binRows(z: ArrayLike<number>, n: number, k: number, rule: Pick<BoostRule, "bins" | "lo" | "hi"> = BOOST_RULE): Uint8Array {
  const out = new Uint8Array(n * k);
  for (let i = 0; i < n * k; i++) out[i] = binOf(z[i], rule);
  return out;
}

/**
 * Fit on binned rows X (n x k, row-major) and targets y. A split "bin <= b goes left" is tried at every inner edge
 * b = 0..bins-2 of every column; the best by squared-error reduction is kept when both sides hold minLeaf rows.
 */
export function fitBoost(X: Uint8Array, y: ArrayLike<number>, n: number, k: number, seed: number, rule: BoostRule = BOOST_RULE): BoostModel {
  let base = 0;
  for (let i = 0; i < n; i++) base += y[i];
  base = n ? base / n : 0;
  const pred = new Float64Array(n).fill(base);
  const res = new Float64Array(n);
  const rnd = mulberry32(seed);
  const trees: BoostNode[][] = [];
  const B = rule.bins;
  const hs = new Float64Array(k * B);
  const hc = new Float64Array(k * B);
  for (let round = 0; round < rule.rounds; round++) {
    for (let i = 0; i < n; i++) res[i] = y[i] - pred[i];
    const pick: number[] = [];
    for (let i = 0; i < n; i++) if (rnd() < rule.subsample) pick.push(i);
    const nodes: BoostNode[] = [];
    const grow = (rows: number[], depth: number): number => {
      const id = nodes.length;
      nodes.push({ leaf: 0 });
      let S = 0;
      for (const i of rows) S += res[i];
      const N = rows.length;
      let best: { f: number; bin: number; gain: number } | null = null;
      if (depth < rule.depth && N >= 2 * rule.minLeaf) {
        hs.fill(0);
        hc.fill(0);
        for (const i of rows) {
          const r = res[i];
          const o = i * k;
          for (let f = 0; f < k; f++) {
            const c = f * B + X[o + f];
            hs[c] += r;
            hc[c] += 1;
          }
        }
        const parent = (S * S) / N;
        for (let f = 0; f < k; f++) {
          let sl = 0;
          let nl = 0;
          for (let b = 0; b < B - 1; b++) {
            sl += hs[f * B + b];
            nl += hc[f * B + b];
            const nr = N - nl;
            if (nl < rule.minLeaf || nr < rule.minLeaf) continue;
            const sr = S - sl;
            const gain = (sl * sl) / nl + (sr * sr) / nr - parent;
            if (gain > 1e-12 && (!best || gain > best.gain)) best = { f, bin: b, gain };
          }
        }
      }
      if (!best) {
        nodes[id] = { leaf: S / (N + 1) };
        return id;
      }
      const L: number[] = [];
      const R: number[] = [];
      for (const i of rows) (X[i * k + best.f] <= best.bin ? L : R).push(i);
      const left = grow(L, depth + 1);
      const right = grow(R, depth + 1);
      nodes[id] = { f: best.f, bin: best.bin, left, right };
      return id;
    };
    grow(pick, 0);
    trees.push(nodes);
    for (let i = 0; i < n; i++) pred[i] += rule.rate * leafOf(nodes, X, i, k);
  }
  return { base, rate: rule.rate, k, trees };
}

function leafOf(nodes: readonly BoostNode[], X: Uint8Array, i: number, k: number): number {
  let id = 0;
  for (;;) {
    const nd = nodes[id];
    if ("leaf" in nd) return nd.leaf;
    id = X[i * k + nd.f] <= nd.bin ? nd.left : nd.right;
  }
}

/** Scores for n binned rows. */
export function predictBoost(m: BoostModel, X: Uint8Array, n: number): Float64Array {
  const out = new Float64Array(n).fill(m.base);
  for (const t of m.trees) for (let i = 0; i < n; i++) out[i] += m.rate * leafOf(t, X, i, m.k);
  return out;
}

/** How often each column is split on across all trees (a plain reading of what the model uses). */
export function splitCounts(m: BoostModel): number[] {
  const out = new Array<number>(m.k).fill(0);
  for (const t of m.trees) for (const nd of t) if (!("leaf" in nd)) out[nd.f]++;
  return out;
}
