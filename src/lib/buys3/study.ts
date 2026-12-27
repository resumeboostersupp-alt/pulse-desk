// buys3 (accurate BUY ratings, round 3 of 20): the pure parts of scripts/buys3.mjs. Registers
// 2026-12-27-buys3-company-base-recheck, -round-trip-cost-record, -failed-companies-bound and -long-hold-liquid fix every
// number here; they were written and pushed before this file. No I/O, nothing tuned after a run.
import { blockMeans, blockStat, type BlockStat } from "../learn/buys2.ts";

export const IDS3 = {
  base: "2026-12-27-buys3-company-base-recheck",
  cost: "2026-12-27-buys3-round-trip-cost-record",
  failed: "2026-12-27-buys3-failed-companies-bound",
  hold: "2026-12-27-buys3-long-hold-liquid",
} as const;

export const B3 = {
  step: 5, horizons: [120, 250], minClose: 5, minDollarVol: 2e7, jump: 3, costInUse: 0.005,
  minBuys: 5, minBase: 30, minBlocks: 8, tMin: 2, alpha: 0.05,
  discoveryTo: "2016-12-30", confirmFrom: "2017-01-03",
  cost: { minDays: 15, maxMove: 0.25, z: 1.645, slippage: 0.001, step: 0.0005, min: 0.0015, max: 0.005 },
  failed: { from: "2013-07-01", rowAge: 70, goneAfter: 63, stoppedDays: 485, tail: 250, slowLoss: 0.9, horizons: [20, 60, 120, 250] },
} as const;

// ------------------------------------------------------------------ the gap between bid and offer, from daily prices
export type Ohlc = { o: number; h: number; l: number; c: number };
const meanOf = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** A day whose four prices can be true together. */
export const usable = (b: Ohlc): boolean => b.l > 0 && [b.o, b.h, b.l, b.c].every(Number.isFinite) && b.h >= b.l && b.l <= Math.min(b.o, b.c) * 1.0001 && b.h >= Math.max(b.o, b.c) * 0.9999;

/** Abdi and Ranaldo (2017): the signed squared gap from pairs of consecutive days. `pairs`: [day, next day]. */
export function arSquared(pairs: ReadonlyArray<readonly [Ohlc, Ohlc]>): number | null {
  if (!pairs.length) return null;
  const m = (b: Ohlc) => (Math.log(b.h) + Math.log(b.l)) / 2;
  return meanOf(pairs.map(([a, b]) => { const c = Math.log(a.c); return 4 * (c - m(a)) * (c - m(b)); }));
}

/** Ardia, Guidotti and Kroencke (2024), EDGE: the signed squared gap from the same pairs. */
export function edgeSquared(pairs: ReadonlyArray<readonly [Ohlc, Ohlc]>): number | null {
  const n = pairs.length;
  if (n < 2) return null;
  const rows = pairs.map(([p, q]) => {
    const o = Math.log(q.o), h = Math.log(q.h), l = Math.log(q.l), m = (h + l) / 2;
    const h1 = Math.log(p.h), l1 = Math.log(p.l), c1 = Math.log(p.c), m1 = (h1 + l1) / 2;
    const tau = h !== l || l !== c1 ? 1 : 0;
    return { r1: m - o, r2: o - m1, r3: m - c1, r4: c1 - m1, r5: o - c1, tau, po: tau * ((o !== h ? 1 : 0) + (o !== l ? 1 : 0)), pc: tau * ((c1 !== h1 ? 1 : 0) + (c1 !== l1 ? 1 : 0)) };
  });
  const avg = (f: (r: (typeof rows)[number]) => number) => meanOf(rows.map(f));
  const pt = avg((r) => r.tau), po = avg((r) => r.po), pc = avg((r) => r.pc);
  if (pt * n < 2 || !(po > 0) || !(pc > 0)) return null;
  const a1 = avg((r) => r.r1) / pt, a3 = avg((r) => r.r3) / pt, a5 = avg((r) => r.r5) / pt;
  const x1 = rows.map((r) => (-4 / po) * (r.r1 - a1 * r.tau) * r.r2 + (-4 / pc) * (r.r3 - a3 * r.tau) * r.r4);
  const x2 = rows.map((r) => (-4 / po) * (r.r1 - a1 * r.tau) * r.r5 + (-4 / pc) * (r.r5 - a5 * r.tau) * r.r4);
  const e1 = meanOf(x1), e2 = meanOf(x2);
  const v1 = meanOf(x1.map((x) => x * x)) - e1 * e1, v2 = meanOf(x2.map((x) => x * x)) - e2 * e2, v = v1 + v2;
  return v > 0 ? (v2 * e1 + v1 * e2) / v : (e1 + e2) / 2;
}

/** Mean of a monthly series with its Newey-West standard error at lag 1. */
export function nwMean(xs: readonly number[]): { n: number; mean: number | null; se: number | null } {
  const n = xs.length;
  if (n < 3) return { n, mean: n ? meanOf(xs) : null, se: null };
  const mu = meanOf(xs), e = xs.map((x) => x - mu);
  let c = 0;
  for (let i = 1; i < n; i++) c += e[i] * e[i - 1];
  return { n, mean: mu, se: Math.sqrt(Math.max(0, meanOf(e.map((x) => x * x)) + c / n) / n) };
}

export type Gap = { months: number; mean2: number | null; gap: number | null; high: number | null };
/** The gap and its upper end from monthly means of the signed squared gap. A mean at or below zero reads as no visible gap. */
export function gapOf(months: readonly number[]): Gap {
  const s = nwMean(months), root = (x: number) => Math.sqrt(Math.max(0, x));
  return { months: s.n, mean2: s.mean, gap: s.mean == null ? null : root(s.mean), high: s.mean == null || s.se == null ? null : root(s.mean + B3.cost.z * s.se) };
}

/** The registered round-trip charge of one band. */
export function costRule(arHigh: number, edgeHigh: number, cent: number): number {
  const K = B3.cost;
  const raw = Math.max(arHigh, edgeHigh, cent) + K.slippage;
  const up = Math.ceil(raw / K.step - 1e-9) * K.step;
  return Math.round(Math.min(K.max, Math.max(K.min, up)) * 1e6) / 1e6;
}

export const DV_BANDS = [["$1M to $5M", 1e6, 5e6], ["$5M to $20M", 5e6, 2e7], ["$20M to $100M", 2e7, 1e8], ["$100M to $500M", 1e8, 5e8], ["$500M or more", 5e8, Infinity]] as const;
export const PX_BANDS = [["under $5", 0, 5], ["$5 to $20", 5, 20], ["$20 or more", 20, Infinity]] as const;
export type HoldBand = "mid" | "large";
/** The two bands the long-hold test charges by (dollar volume a day at the decision date). */
export const holdBand = (dv: number): HoldBand => (dv >= 1e8 ? "large" : "mid");

// ------------------------------------------------------------------ made-up prices with a known gap
/** Daily bars of a random walk traded at bid or offer: `gap` is the whole bid-offer gap as a share of the price. */
export function madeUpBars(rand: () => number, days: number, gap: number, dayVol: number, trades = 390): Ohlc[] {
  const norm = () => Math.sqrt(-2 * Math.log(rand() + 1e-300)) * Math.cos(2 * Math.PI * rand());
  const out: Ohlc[] = [];
  let p = Math.log(50);
  const s = dayVol / Math.sqrt(trades);
  for (let d = 0; d < days; d++) {
    let o = 0, h = -Infinity, l = Infinity, c = 0;
    for (let k = 0; k < trades; k++) {
      p += s * norm();
      const x = p + (rand() < 0.5 ? -gap / 2 : gap / 2);
      if (!k) o = x;
      h = Math.max(h, x); l = Math.min(l, x); c = x;
    }
    out.push({ o: Math.exp(o), h: Math.exp(h), l: Math.exp(l), c: Math.exp(c) });
  }
  return out;
}

// ------------------------------------------------------------------ companies missing from the prices
/** What a window earns against SPY when the price falls by `loss` in it. */
export const lossNet = (loss: number, spy: number, cost: number): number => -loss - spy - cost;

export type BoundIn = { net: number; spy: number; cost: number; h: number; gone: number; goneLater: number };
/** Worst case A and B for a result against SPY: what it could have been, given the share of missing companies gone in the window (`gone`) and in it or the 250 sessions after (`goneLater`). */
export function levelBound(x: BoundIn, loss = 1): { a: number; b: number } {
  const hit = lossNet(loss, x.spy, x.cost) - x.net;
  const slow = lossNet(1 - (1 - B3.failed.slowLoss) ** (Math.min(x.h, B3.failed.tail) / B3.failed.tail), x.spy, x.cost) - x.net;
  const a = x.net + x.gone * hit;
  return { a, b: a + Math.max(0, x.goneLater - x.gone) * Math.min(0, slow) };
}

/** A gap to other stocks when the BUYs lose names at `buyGone` and the others at `gone`, each losing `loss`. */
export const gapBound = (gap: number, buyGone: number, gone: number, net: number, spy: number, cost: number, loss = 1): number => gap + (buyGone - gone) * (lossNet(loss, spy, cost) - net);

/** How many times the others' rate the BUYs would have to vanish at for the gap to reach zero (null: no missing names). */
export function breakEvenMultiple(gap: number, gone: number, net: number, spy: number, cost: number, loss = 1): number | null {
  const per = gone * (lossNet(loss, spy, cost) - net);
  return per < 0 ? 1 - gap / per : null;
}

// ------------------------------------------------------------------ the long-hold test
export type DateStat = { m: number; day: string; n: number; d: number; g: number; hits: number; baseHits: number; nb: number };
export const inPeriod = (d: { m: number; day: string }, h: number, which: "disc" | "conf", master: readonly string[]): boolean =>
  which === "disc" ? d.m + h < master.length && master[d.m + h] <= B3.discoveryTo : d.day >= B3.confirmFrom;
export const statOf = (ds: readonly DateStat[], key: "d" | "g", h: number, firstM: number): BlockStat => blockStat(blockMeans(ds.map((d) => ({ m: d.m, v: d[key] })), h, firstM, B3.step));

export type HoldCell = { discG: BlockStat; confD: BlockStat; confG: BlockStat };
export const holdP = (c: HoldCell): number => (Math.min(c.confD.blocks, c.confG.blocks) < B3.minBlocks ? 1 : Math.max(c.confD.p, c.confG.p));
export function holdVerdict(c: HoldCell, h: number, bh: number): { verdict: "passed" | "did not pass" | "too few to tell"; why: string } {
  const blocks = Math.min(c.confD.blocks, c.confG.blocks);
  if (blocks < B3.minBlocks) return { verdict: "too few to tell", why: `${blocks} separate ${h}-session stretches from 2017, ${B3.minBlocks} needed` };
  const up = (s: BlockStat) => (s.mean ?? 0) > 0, clear = (s: BlockStat) => up(s) && (s.t ?? -Infinity) >= B3.tMin;
  const no: string[] = [];
  if (!clear(c.confD)) no.push(up(c.confD) ? "ahead of SPY but not clear of chance" : "behind SPY after costs");
  if (!clear(c.confG)) no.push(up(c.confG) ? "ahead of other liquid companies but not clear of chance" : "no better than other liquid companies");
  if (!up(c.discG)) no.push("no better than other liquid companies before 2017");
  if (!((c.confG.firstHalf ?? 0) > 0 && (c.confG.secondHalf ?? 0) > 0)) no.push("ahead in only one half of the later period, or neither");
  if (!no.length && !(bh <= B3.alpha)) no.push("not clear of chance once every idea in the register is counted");
  return no.length ? { verdict: "did not pass", why: no.join("; ") } : { verdict: "passed", why: "ahead of SPY and of other liquid companies after costs in both periods" };
}

/** A dividend-adjusted series turned back into price only: `steps` are [ex-dividend day, adjusted-to-price ratio step]. */
export function priceOnly(days: readonly string[], adjusted: ArrayLike<number>, steps: ReadonlyArray<readonly [string, number]>): Float64Array {
  const out = new Float64Array(days.length);
  let f = 1, k = steps.length - 1;
  for (let i = days.length - 1; i >= 0; i--) { while (k >= 0 && steps[k][0] > days[i]) f *= steps[k--][1]; out[i] = adjusted[i] * f; }
  return out;
}
