// models8 (2026-12-23): the arithmetic of the three held-out challengers and the descriptive live read
// (register 2026-12-23-models8-bet-pick-pooled-held-out, -bet-pick-recalibrated-held-out, -btc15-recalibrated-held-out,
// -challengers-forward, -live-scorecard-read). Pure: rows in, numbers out; no clock, no database, no network.
import { stackYesNo } from "../stack.ts";

export const M8 = {
  ids: {
    pooled: "2026-12-23-models8-bet-pick-pooled-held-out",
    recalibrated: "2026-12-23-models8-bet-pick-recalibrated-held-out",
    btc15: "2026-12-23-models8-btc15-recalibrated-held-out",
    forward: "2026-12-23-models8-challengers-forward",
    wl: "2026-12-23-models8-wl-chance-shrunk-forward",
    read: "2026-12-23-models8-live-scorecard-read",
  },
  heldFrom: "2026-12-15T00:00:00Z",
  heldTo: "2026-12-23T00:00:00Z",
  forwardFrom: "2026-12-23T06:00:00Z",
  ridge: 25,
  minFit: { rows: 50, events: 10, days: 10 },
  pass: { rows: 300, days: 5, t: 2.0, placebo: 0.05, q: 0.05 },
  placebo: { draws: 2000, seed: 20261223 },
  bands: 5,
} as const;

export const clip = (p: number, lo = 0.01) => Math.min(1 - lo, Math.max(lo, p));
export const logit = (p: number, lo = 0.001) => Math.log(clip(p, lo) / (1 - clip(p, lo)));
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
export const brier = (p: number, y: number) => (p - y) ** 2;
export const logLoss = (p: number, y: number) => -(y ? Math.log(clip(p)) : Math.log(1 - clip(p)));

/** Seeded generator (mulberry32), the register's usual one. */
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

export type Row = { p: number; y: 0 | 1; price?: number; day: string; event?: string; group?: string };

/** The our-pick rule's weight: the grid value of b in [0, 1] minimising summed log loss of the mix plus ridge * b^2. */
export function fitPoolWeight(rows: ReadonlyArray<{ ours: number; price: number; y: 0 | 1 }>, ridge: number = M8.ridge): number {
  let best = 0;
  let bestLoss = Infinity;
  for (let k = 0; k <= 100; k++) {
    const b = k / 100;
    let loss = ridge * b * b;
    for (const r of rows) loss += logLoss(stackYesNo(r.price, r.ours, b), r.y);
    if (loss < bestLoss - 1e-12) {
      bestLoss = loss;
      best = b;
    }
  }
  return best;
}

/** Shrunk Platt: (a, c) minimising summed log loss of sigmoid(a + c logit(p)) + ridge (a^2 + (c - 1)^2), by Newton steps. */
export function fitPlatt(rows: ReadonlyArray<{ p: number; y: 0 | 1 }>, ridge: number = M8.ridge): { a: number; c: number; steps: number } {
  let a = 0;
  let c = 1;
  let steps = 0;
  for (; steps < 200; steps++) {
    let ga = 2 * ridge * a;
    let gc = 2 * ridge * (c - 1);
    let haa = 2 * ridge;
    let hac = 0;
    let hcc = 2 * ridge;
    for (const r of rows) {
      const x = logit(r.p);
      const q = sigmoid(a + c * x);
      const e = q - r.y;
      const w = q * (1 - q);
      ga += e;
      gc += e * x;
      haa += w;
      hac += w * x;
      hcc += w * x * x;
    }
    const det = haa * hcc - hac * hac;
    if (!(Math.abs(det) > 1e-15)) break;
    const da = (hcc * ga - hac * gc) / det;
    const dc = (haa * gc - hac * ga) / det;
    a -= da;
    c -= dc;
    if (Math.abs(da) < 1e-9 && Math.abs(dc) < 1e-9) break;
  }
  return { a, c, steps };
}
export const platt = (p: number, f: { a: number; c: number }) => sigmoid(f.a + f.c * logit(p));

/** Mean of d with its CR1 standard error clustered by key; t and one-sided normal p. */
export function clustered(d: readonly number[], keys: readonly string[]): { n: number; clusters: number; mean: number | null; se: number | null; t: number | null; p: number | null } {
  const n = d.length;
  if (!n) return { n: 0, clusters: 0, mean: null, se: null, t: null, p: null };
  const mean = d.reduce((s, x) => s + x, 0) / n;
  const sums = new Map<string, number>();
  d.forEach((x, i) => sums.set(keys[i], (sums.get(keys[i]) ?? 0) + (x - mean)));
  const G = sums.size;
  if (G < 2) return { n, clusters: G, mean, se: null, t: null, p: null };
  let v = 0;
  for (const s of sums.values()) v += s * s;
  v = (v / (n * n)) * (G / (G - 1));
  const se = Math.sqrt(v);
  const t = se > 0 ? mean / se : null;
  return { n, clusters: G, mean, se, t, p: t == null ? null : 1 - normalCdf(t) };
}

/** Standard normal CDF (Abramowitz and Stegun 7.1.26 through erf). */
export function normalCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Sign-flip placebo on cluster sums: the share of draws whose clustered t reaches the real t. */
export function signFlip(d: readonly number[], keys: readonly string[], draws: number = M8.placebo.draws, seed: number = M8.placebo.seed): number | null {
  const real = clustered(d, keys).t;
  if (real == null) return null;
  const clusterOf = [...new Set(keys)];
  const idx = new Map(clusterOf.map((k, i) => [k, i]));
  const rand = mulberry32(seed);
  let hits = 0;
  for (let k = 0; k < draws; k++) {
    const sign = clusterOf.map(() => (rand() < 0.5 ? -1 : 1));
    const flipped = d.map((x, i) => x * sign[idx.get(keys[i])!]);
    const t = clustered(flipped, keys).t;
    if (t != null && t >= real) hits++;
  }
  return hits / draws;
}

export type Band = { lo: number; hi: number; n: number; said: number | null; happened: number | null };
export function reliability(ps: readonly number[], ys: readonly number[], bands: number = M8.bands): Band[] {
  return Array.from({ length: bands }, (_, b) => {
    const idx = ps.map((p, i) => [p, i] as const).filter(([p]) => Math.min(bands - 1, Math.floor(p * bands)) === b).map(([, i]) => i);
    const n = idx.length;
    return { lo: b / bands, hi: (b + 1) / bands, n, said: n ? idx.reduce((s, i) => s + ps[i], 0) / n : null, happened: n ? idx.reduce((s, i) => s + ys[i], 0) / n : null };
  });
}

export type Compare = {
  n: number;
  days: number;
  brier: { current: number; challenger: number; baseline: number } | null;
  logLoss: { current: number; challenger: number; baseline: number } | null;
  vsCurrent: ReturnType<typeof clustered>;
  vsCurrentEvent: ReturnType<typeof clustered> | null;
  vsBaseline: ReturnType<typeof clustered>;
  halves: Array<{ from: string; to: string; n: number; mean: number | null; t: number | null }>;
  placebo: number | null;
  bands: { current: Band[]; challenger: Band[]; baseline: Band[] };
};

/** Held-out comparison: d = Brier(current) - Brier(challenger), and the same against the baseline. */
export function compare(rows: ReadonlyArray<{ y: 0 | 1; current: number; challenger: number; baseline: number; day: string; event?: string }>, placebo = true): Compare {
  const n = rows.length;
  const days = [...new Set(rows.map((r) => r.day))].sort();
  const mean = (f: (r: (typeof rows)[number]) => number) => (n ? rows.reduce((s, r) => s + f(r), 0) / n : NaN);
  const d = rows.map((r) => brier(r.current, r.y) - brier(r.challenger, r.y));
  const dBase = rows.map((r) => brier(r.baseline, r.y) - brier(r.challenger, r.y));
  const keys = rows.map((r) => r.day);
  const mid = days[Math.floor(days.length / 2)];
  const halves = mid
    ? [rows.map((r, i) => [r, i] as const).filter(([r]) => r.day < mid), rows.map((r, i) => [r, i] as const).filter(([r]) => r.day >= mid)].map((h) => {
        const c = clustered(h.map(([, i]) => d[i]), h.map(([r]) => r.day));
        return { from: h[0]?.[0].day ?? "", to: h[h.length - 1]?.[0].day ?? "", n: h.length, mean: c.mean, t: c.t };
      })
    : [];
  const hasEvent = rows.every((r) => r.event != null);
  return {
    n,
    days: days.length,
    brier: n ? { current: mean((r) => brier(r.current, r.y)), challenger: mean((r) => brier(r.challenger, r.y)), baseline: mean((r) => brier(r.baseline, r.y)) } : null,
    logLoss: n ? { current: mean((r) => logLoss(r.current, r.y)), challenger: mean((r) => logLoss(r.challenger, r.y)), baseline: mean((r) => logLoss(r.baseline, r.y)) } : null,
    vsCurrent: clustered(d, keys),
    vsCurrentEvent: hasEvent ? clustered(d, rows.map((r) => r.event!)) : null,
    vsBaseline: clustered(dBase, keys),
    halves,
    placebo: placebo ? signFlip(d, keys) : null,
    bands: { current: reliability(rows.map((r) => r.current), rows.map((r) => r.y)), challenger: reliability(rows.map((r) => r.challenger), rows.map((r) => r.y)), baseline: reliability(rows.map((r) => r.baseline), rows.map((r) => r.y)) },
  };
}

export type Verdict = "passed" | "did not pass" | "too few to tell";
/** The registered bar, before the whole-register correction (adjustedP is that correction's value, or null before it). */
export function verdictOf(c: Compare, adjustedP: number | null): { verdict: Verdict; failed: string[] } {
  const P = M8.pass;
  if (c.n < P.rows || c.days < P.days) return { verdict: "too few to tell", failed: [`${c.n} rows on ${c.days} days (needs ${P.rows} on ${P.days})`] };
  const failed: string[] = [];
  const m = c.vsCurrent;
  if (!(m.mean != null && m.mean > 0)) failed.push("mean Brier gain not above 0");
  if (!(m.t != null && m.t >= P.t)) failed.push(`clustered t ${m.t?.toFixed(2) ?? "–"} under ${P.t}`);
  if (!(c.halves.length === 2 && c.halves.every((h) => h.mean != null && h.mean > 0))) failed.push("a half not above 0");
  if (!(c.placebo != null && c.placebo <= P.placebo)) failed.push(`placebo share ${c.placebo ?? "–"} above ${P.placebo}`);
  if (!(adjustedP != null && adjustedP <= P.q)) failed.push(`whole-register adjusted p ${adjustedP?.toPrecision(3) ?? "–"} above ${P.q}`);
  return { verdict: failed.length ? "did not pass" : "passed", failed };
}

/** Which period a row falls in, by its due time. */
export function periodOf(dueAt: string): "fit" | "held" | "after" {
  const t = Date.parse(dueAt);
  if (t < Date.parse(M8.heldFrom)) return "fit";
  if (t < Date.parse(M8.heldTo)) return "held";
  return "after";
}
