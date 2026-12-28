// buys13 (accurate BUY ratings, round 13): the pure parts of scripts/buys13.mjs and of the steadier list. Registers
// 2026-12-28-buys13-noise-split and 2026-12-28-buys13-steady-buy-noise fix every number here; both were pushed before this
// file. Nothing here returns an average gain or loss: only swings, shares, months, weights and counts. No I/O.

export const IDS_B13 = { split: "2026-12-28-buys13-noise-split", steady: "2026-12-28-buys13-steady-buy-noise" } as const;
export const K13 = {
  from: "2012-12-14", h: 20, step: 5, minNames: 5, minReadings: 2, recentFrom: "2021-12-01",
  pool: 500, big: 50, extra: 0.01, vol: 63, beta: 252, minCell: 5, bands: [50_000, 10_000, 2_000],
  ten: 10, tenDraws: 20, tenSeed: 20261230, lotDraws: 5, lotSeed: 20261231, cost: 0.005,
  gains: { half: 0.005, one: 0.01 }, under: 24,
} as const;

const sum = (xs: Iterable<number>): number => { let s = 0; for (const x of xs) s += x; return s; };
const mean = (xs: readonly number[]): number => sum(xs) / xs.length;

/** The slope of a stock's daily returns on SPY's, pulled a third of the way to 1; null when SPY did not move. */
export function betaOf(r: ArrayLike<number>, spy: ArrayLike<number>): number | null {
  const n = r.length;
  let a = 0, b = 0, ab = 0, bb = 0;
  for (let i = 0; i < n; i++) { a += r[i]; b += spy[i]; ab += r[i] * spy[i]; bb += spy[i] * spy[i]; }
  const v = bb - (b * b) / n;
  return n > 1 && v > 0 ? 1 / 3 + ((2 / 3) * (ab - (a * b) / n)) / v : null;
}
/** Size band by market value in $ millions: 0 the largest, 3 the smallest or not known. */
export const bandOf = (cap: number | null | undefined): number => { const i = K13.bands.findIndex((x) => cap != null && cap >= x); return i < 0 ? K13.bands.length : i; };

export type Candidate = { id: string; company: string; cap: number; dv: number; sector: string };
export type PoolName = { id: string; sector: string; cell: string; share: number };
/** SPY's stand-in: one class a company (the most traded), the 500 largest, each at its share of their value; cells by sector and the 50 largest. */
export function poolOf(xs: readonly Candidate[]): PoolName[] {
  const by = new Map<string, Candidate>();
  for (const x of xs) { const o = by.get(x.company); if (x.cap > 0 && (!o || x.dv > o.dv || (x.dv === o.dv && x.id < o.id))) by.set(x.company, x); }
  const top = [...by.values()].sort((a, b) => b.cap - a.cap || (a.id < b.id ? -1 : 1)).slice(0, K13.pool), all = sum(top.map((x) => x.cap));
  return top.map((x, i) => ({ id: x.id, sector: x.sector, cell: `${x.sector}|${i < K13.big ? "big" : "rest"}`, share: x.cap / all }));
}

/** `total` cut over the names by `want`, none above `cap`; what a capped name cannot take goes to the others. */
export function shareOut(total: number, want: readonly number[], cap: number): number[] {
  const out = want.map(() => 0), open = new Set(want.map((_, i) => i));
  let left = Math.min(total, cap * want.length);
  while (open.size && left > 1e-15) {
    const w = sum([...open].map((i) => want[i])), full = [...open].filter((i) => (left * want[i]) / w >= cap - 1e-15);
    if (!full.length) { for (const i of open) out[i] = (left * want[i]) / w; break; }
    for (const i of full) { out[i] = cap; open.delete(i); left -= cap; }
  }
  return out;
}
/** steady-v1's weights: the pool's shares, with each cell's BUYs given extra money taken from the cell's other companies. They add to 1. */
export function steadyWeights(pool: ReadonlyArray<PoolName & { buy: boolean; vol: number }>): Map<string, number> {
  const cells = new Map<string, Array<PoolName & { buy: boolean; vol: number }>>(), out = new Map<string, number>();
  for (const x of pool) cells.set(x.cell, [...(cells.get(x.cell) ?? []), x]);
  for (const xs of cells.values()) {
    const buys = xs.filter((x) => x.buy && x.vol > 0), rest = xs.filter((x) => !(x.buy && x.vol > 0)), free = sum(rest.map((x) => x.share));
    const extra = shareOut(free, buys.map((x) => 1 / x.vol), K13.extra), used = sum(extra);
    buys.forEach((x, i) => out.set(x.id, x.share + extra[i]));
    for (const x of rest) out.set(x.id, buys.length ? x.share * (1 - used / free) : x.share);
  }
  return out;
}
/** Share of the money that sits elsewhere than in the pool. */
export const activeShare = (w: ReadonlyMap<string, number>, pool: readonly PoolName[]): number => sum(pool.map((x) => Math.abs((w.get(x.id) ?? 0) - x.share))) / 2;
/** Share of the money that changes companies: the old list after its prices have run, against the new one. `grew`: a name's end price over its start. */
export function turnover(old: ReadonlyMap<string, number>, now: ReadonlyMap<string, number>, grew: (id: string) => number): number {
  const run = new Map([...old].map(([id, w]) => [id, w * grew(id)])), all = sum(run.values());
  return sum([...new Set([...old.keys(), ...now.keys()])].map((id) => Math.abs((now.get(id) ?? 0) - (run.get(id) ?? 0) / all))) / 2;
}

/** The parts of one session's value, in the register's order; they add to the list's return minus SPY's. */
export const PARTS = ["market", "sector", "size", "single", "rest"] as const;
export type Part = (typeof PARTS)[number];
export type Held = { weight: number; ret: number; beta: number; sector: string; /** The mean beta-free return of the name's sector and size cell. */ cell: number };
/** `sectors`: the pool's beta-free return and share of money by sector. A sector the pool lacks counts as 0 and falls to size. */
export function splitOf(held: readonly Held[], spy: number, sectors: ReadonlyMap<string, { ret: number; share: number }>): Record<Part, number> & { separate: number } {
  const rs = (s: string) => sectors.get(s)?.ret ?? 0, pool = sum([...sectors.values()].map((x) => x.ret * x.share));
  const own = held.map((x) => x.weight * (x.ret - x.beta * spy - x.cell));
  return {
    market: (sum(held.map((x) => x.weight * x.beta)) - 1) * spy,
    sector: sum(held.map((x) => x.weight * rs(x.sector))) - pool,
    size: sum(held.map((x) => x.weight * (x.cell - rs(x.sector)))),
    single: sum(own), rest: pool,
    separate: sum(own.map((x) => x * x)),
  };
}

export type Reading = { m: number };
/** Consecutive blocks of 20 sessions from `first`: the mean of each field over a block's readings; blocks with too few are dropped. */
export function blocksOf<T extends Reading>(rows: readonly T[], first: number, keys: ReadonlyArray<keyof T & string>): Array<Record<string, number>> {
  const by = new Map<number, T[]>();
  for (const r of rows) { const b = Math.floor((r.m - first) / K13.h); by.set(b, [...(by.get(b) ?? []), r]); }
  return [...by].filter(([, v]) => v.length >= K13.minReadings).sort((a, b) => a[0] - b[0]).map(([, v]) => Object.fromEntries(keys.map((k) => [k, mean(v.map((r) => Number(r[k])))])));
}
/** The long-run covariance of two block series, Newey-West lag 1 (weight one half, both ways). */
export function longRunCov(x: readonly number[], y: readonly number[]): number {
  const n = x.length, a = mean(x), b = mean(y);
  let c0 = 0, c1 = 0;
  for (let i = 0; i < n; i++) { c0 += (x[i] - a) * (y[i] - b); if (i) c1 += ((x[i] - a) * (y[i - 1] - b) + (x[i - 1] - a) * (y[i] - b)) / 2; }
  return (c0 + c1) / n;
}
export const noiseOf = (x: readonly number[]): number => Math.sqrt(Math.max(0, longRunCov(x, x)));

const Z975 = 1.959964, Z80 = 0.841621;
/** Months a forward test needs to find a true gain of `g` a block four times in five; `z` the bar (one-sided 2.5% unless given). */
export const monthsFor = (noise: number, g: number, z: number = Z975): number => ((((z + Z80) * noise) / g) ** 2 * K13.h * 12) / 252;
export type Months = { half: number; one: number };
export const monthsOf = (noise: number): Months => ({ half: monthsFor(noise, K13.gains.half), one: monthsFor(noise, K13.gains.one) });
/** Months from a stored test: its smallest findable gain over its own hold, and its separate stretches. */
export const monthsFromStored = (smallest: number, h: number, stretches: number): Months => {
  const f = (g: number) => ((smallest / ((g * h) / K13.h)) ** 2 * stretches * h * 12) / 252;
  return { half: f(K13.gains.half), one: f(K13.gains.one) };
};

export type SplitRead = { blocks: number; noise: number; months: Months; shares: Record<Part, number>; without: Record<Part | "allTilts", { noise: number; months: Months }> };
/** One list's blocks read as registered. No average is returned. */
export function readSplit(blocks: ReadonlyArray<Record<string, number>>): SplitRead {
  const col = (k: string) => blocks.map((b) => b[k]), whole = col("value"), v = longRunCov(whole, whole);
  const less = (ps: readonly Part[]) => { const noise = noiseOf(blocks.map((b) => b.value - sum(ps.map((p) => b[p])))); return { noise, months: monthsOf(noise) }; };
  return {
    blocks: blocks.length, noise: Math.sqrt(Math.max(0, v)), months: monthsOf(Math.sqrt(Math.max(0, v))),
    shares: Object.fromEntries(PARTS.map((p) => [p, longRunCov(col(p), whole) / v])) as Record<Part, number>,
    without: { ...(Object.fromEntries(PARTS.map((p) => [p, less([p])])) as Record<Part, { noise: number; months: Months }>), allTilts: less(["market", "sector", "size"]) },
  };
}
/** The registered choice: the tilt whose removal leaves the fewest months; within one month the simpler one. */
export function shortens(s: SplitRead): Part {
  const order: Part[] = ["market", "sector", "size", "single"], least = Math.min(...order.map((p) => s.without[p].months.half));
  return order.find((p) => s.without[p].months.half <= least + 1)!;
}
/** The registered condition for a forward shadow. */
export const forwardFollows = (months: number): boolean => months < K13.under;
