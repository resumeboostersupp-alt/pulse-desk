// buys2 (accurate BUY ratings, round 2, 2026-12-27): the pure parts of the two company-figure history tests,
// registers 2026-12-27-buys2-revenue-acceleration-buy and -quality-value-buy (with the -traded-close-addendum). Every
// number here is fixed by those entries. No I/O. The run is scripts/buys2.mjs (GitHub Actions only).
export const IDS2 = {
  revenue: "2026-12-27-buys2-revenue-acceleration-buy",
  quality: "2026-12-27-buys2-quality-value-buy",
  addendum: "2026-12-27-buys2-traded-close-addendum",
} as const;

export const B2 = {
  step: 5,
  horizons: [60, 120, 250],
  minClose: 5,
  minDollarVol: 20_000_000,
  cost: 0.005,
  /** A close-to-close move beyond this ratio either way inside a window leaves the window out. */
  jump: 3,
  revMaxAge: 70,
  growFloor: 0.1,
  figMaxAge: 130,
  minBuys: 5,
  minBase: 30,
  discoveryFrom: "2013-07-01",
  discoveryTo: "2018-12-31",
  confirmFrom: "2019-01-02",
  minBlocks: 8,
  tMin: 2,
  alpha: 0.05,
  /** quality-value: the coverage trigger, per calendar year, and the score cuts. */
  triggerYears: [2013, 2025],
  triggerShare: 0.5,
  minInputs: 3,
  topShare: 0.2,
  bothShare: 0.4,
} as const;

// ------------------------------------------------------------------ statistics

function logGamma(z: number): number {
  const g = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  let x = 0.99999999999980993;
  for (let i = 0; i < 8; i++) x += g[i] / (z + i);
  const t = z + 6.5;
  return 0.5 * Math.log(2 * Math.PI) + (z - 0.5) * Math.log(t) - t + Math.log(x);
}
/** The regularised incomplete beta function (Lentz's continued fraction). */
function betaI(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaI(1 - x, b, a);
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)) / a;
  const tiny = 1e-300;
  let c = 1, d = 1 / Math.max(tiny, Math.abs(1 - ((a + b) * x) / (a + 1))) * Math.sign(1 - ((a + b) * x) / (a + 1) || 1), f = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let k = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + k * d; if (Math.abs(d) < tiny) d = tiny; d = 1 / d;
    c = 1 + k / c; if (Math.abs(c) < tiny) c = tiny;
    f *= d * c;
    k = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + k * d; if (Math.abs(d) < tiny) d = tiny; d = 1 / d;
    c = 1 + k / c; if (Math.abs(c) < tiny) c = tiny;
    const del = d * c;
    f *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return front * f;
}
/** P(T > t) for Student's t with df degrees of freedom. */
export function studentUpper(t: number, df: number): number {
  if (!Number.isFinite(t) || !(df > 0)) return 1;
  const tail = 0.5 * betaI(df / (df + t * t), df / 2, 0.5);
  return t >= 0 ? tail : 1 - tail;
}

const meanOf = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Per-date values -> means of consecutive blocks of h sessions counted from the period's first date (`m` is the date's
 * session index). A block with under half its dates is dropped.
 */
export function blockMeans(dates: ReadonlyArray<{ m: number; v: number }>, h: number, firstM: number, step: number = B2.step): number[] {
  const by = new Map<number, number[]>();
  for (const d of dates) {
    const b = Math.floor((d.m - firstM) / h);
    const a = by.get(b);
    if (a) a.push(d.v);
    else by.set(b, [d.v]);
  }
  return [...by.keys()].sort((a, b) => a - b).map((b) => by.get(b)!).filter((a) => a.length >= h / step / 2).map(meanOf);
}

export type BlockStat = { blocks: number; mean: number | null; t: number | null; p: number; firstHalf: number | null; secondHalf: number | null };
/** Mean of the block means, Newey-West t at lag 1 over the blocks, one-sided p from Student's t (blocks - 1). */
export function blockStat(xs: readonly number[]): BlockStat {
  const n = xs.length;
  if (!n) return { blocks: 0, mean: null, t: null, p: 1, firstHalf: null, secondHalf: null };
  const mu = meanOf(xs), half = Math.floor(n / 2);
  const firstHalf = half ? meanOf(xs.slice(0, half)) : null, secondHalf = meanOf(xs.slice(half));
  if (n < 3) return { blocks: n, mean: mu, t: null, p: 1, firstHalf, secondHalf };
  const e = xs.map((x) => x - mu);
  let v = meanOf(e.map((x) => x * x)), c = 0;
  for (let i = 1; i < n; i++) c += e[i] * e[i - 1];
  v += c / n; // 2 x (1 - 1/2) x autocovariance
  const se = Math.sqrt(Math.max(0, v) / n);
  const t = se > 0 ? mu / se : null;
  return { blocks: n, mean: mu, t, p: t == null ? 1 : studentUpper(t, n - 1), firstHalf, secondHalf };
}

export type Cell = { arm: string; h: number; discG: BlockStat; confD: BlockStat; confG: BlockStat };
/** The p the register-wide correction reads: the larger of the two confirmation p values (1 when too few blocks). */
export const cellP = (c: Cell): number => (c.confD.blocks < B2.minBlocks ? 1 : Math.max(c.confD.p, c.confG.p));

export function cellVerdict(c: Cell, bhAdjusted: number): { verdict: "passed" | "did not pass" | "too few to tell"; why: string } {
  if (c.confD.blocks < B2.minBlocks || c.confG.blocks < B2.minBlocks) return { verdict: "too few to tell", why: `${Math.min(c.confD.blocks, c.confG.blocks)} separate ${c.h}-session stretches from 2019, ${B2.minBlocks} needed` };
  const clear = (s: BlockStat) => (s.mean ?? 0) > 0 && (s.t ?? -Infinity) >= B2.tMin;
  const fails: string[] = [];
  if (!clear(c.confD)) fails.push((c.confD.mean ?? 0) > 0 ? "ahead of SPY but not clear of chance" : "behind SPY after costs");
  if (!clear(c.confG)) fails.push((c.confG.mean ?? 0) > 0 ? "ahead of other liquid companies but not clear of chance" : "no better than other liquid companies");
  if (!((c.discG.mean ?? 0) > 0)) fails.push("no better than other liquid companies before 2019");
  if (!((c.confG.firstHalf ?? 0) > 0 && (c.confG.secondHalf ?? 0) > 0)) fails.push("ahead in only one half of the later period");
  if (!fails.length && !(bhAdjusted <= B2.alpha)) fails.push("not clear of chance once every idea in the register is counted");
  return fails.length ? { verdict: "did not pass", why: fails.join("; ") } : { verdict: "passed", why: "ahead of SPY and of other liquid companies after costs in both periods" };
}

// ------------------------------------------------------------------ the revenue signal

export type RevRow = { t: string; cls: string; grow: number | null; pace: string; x: ArrayLike<number> | null };
/** A company's rows with the session each may first be used on: the first session after the acceptance's calendar day. */
export type RevEntry = { m: number; row: RevRow };

/** The newest entry usable at session m and at most `maxAge` sessions old; never an older row in its place. */
export function newestAt<T extends { m: number }>(rows: readonly T[], m: number, maxAge: number): T | null {
  let lo = 0, hi = rows.length;
  while (lo < hi) { const q = (lo + hi) >> 1; if (rows[q].m <= m) lo = q + 1; else hi = q; }
  const r = rows[lo - 1];
  return r && m - r.m <= maxAge ? r : null;
}

export const isAcceleration = (r: RevRow, floor: number = B2.growFloor, pace = "speeding up"): boolean => r.cls === "ok" && r.grow != null && r.grow >= floor && r.pace === pace;

// ------------------------------------------------------------------ quality and value scores

/** [input, +1 when high is good, -1 when low is good]. */
export const QUALITY: ReadonlyArray<readonly [string, 1 | -1]> = [["gross_prof", 1], ["accruals", -1], ["asset_growth", -1], ["share_chg_12m", -1], ["fscore", 1]];
export const VALUE: ReadonlyArray<readonly [string, 1 | -1]> = [["ttm_ni", 1], ["ttm_cfo", 1], ["ttm_rev", 1], ["equity", 1]];

/** Ranks 0 to 1 of the finite values (ties share their mean rank); null where missing. */
export function rank01(xs: ReadonlyArray<number | null>): Array<number | null> {
  const idx = xs.map((x, i) => [x, i] as const).filter((p): p is readonly [number, number] => p[0] != null && Number.isFinite(p[0])).sort((a, b) => a[0] - b[0]);
  const out = new Array<number | null>(xs.length).fill(null);
  if (idx.length === 1) { out[idx[0][1]] = 0.5; return out; }
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let q = i; q <= j; q++) out[idx[q][1]] = (i + j) / 2 / (idx.length - 1);
    i = j + 1;
  }
  return out;
}

/** Mean rank over the inputs a company has (at least `min` of them), each turned so that high is good. */
export function scoreOf(inputs: ReadonlyArray<ReadonlyArray<number | null>>, signs: ReadonlyArray<1 | -1>, min: number = B2.minInputs): Array<number | null> {
  const n = inputs[0]?.length ?? 0;
  const rk = inputs.map((xs, k) => rank01(xs).map((r) => (r == null ? null : signs[k] > 0 ? r : 1 - r)));
  return Array.from({ length: n }, (_, i) => {
    const have = rk.map((r) => r[i]).filter((r): r is number => r != null);
    return have.length >= min ? meanOf(have) : null;
  });
}

/** Which names sit in the top `share` of the scored names. */
export function topShare(scores: ReadonlyArray<number | null>, share: number): boolean[] {
  const have = scores.map((s, i) => [s, i] as const).filter((p): p is readonly [number, number] => p[0] != null).sort((a, b) => b[0] - a[0]);
  const n = Math.floor(have.length * share);
  const out = new Array<boolean>(scores.length).fill(false);
  if (n < 1) return out;
  const cut = have[n - 1][0];
  for (const [s, i] of have) if (s >= cut) out[i] = true;
  return out;
}

/** Whether every calendar year of the trigger has its share of company-dates with both scores. */
export const qualityTrigger = (years: ReadonlyArray<{ year: string; quality: number; value: number }>): boolean => {
  for (let y = B2.triggerYears[0]; y <= B2.triggerYears[1]; y++) {
    const r = years.find((x) => x.year === String(y));
    if (!r || !(r.quality >= B2.triggerShare) || !(r.value >= B2.triggerShare)) return false;
  }
  return true;
};
