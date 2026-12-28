// buys11 item 2 (register 2026-12-28-buys11-strict-buy-crowding): how many separate stocks a list has moved like. Pure:
// the study, the nightly count and the tests share it. Counts only: no return after the session, no size, no order.

export const CROWD_ID = "2026-12-28-buys11-strict-buy-crowding";
export const CROWD = { returns: 60, minNames: 5, draws: 20, seed: 20261229, sectorShare: 0.3 } as const;

/** The newest 60 daily returns scaled to mean 0 and swing 1; null with fewer closes, a gap, or a price that never moved. */
export function scaledReturns(closes: readonly number[], less?: readonly number[]): Float64Array | null {
  const n = CROWD.returns, c = closes.slice(-(n + 1)), b = less?.slice(-(n + 1));
  if (c.length < n + 1 || c.some((x) => !(x > 0)) || (b && (b.length < n + 1 || b.some((x) => !(x > 0))))) return null;
  const r = Float64Array.from({ length: n }, (_, i) => c[i + 1] / c[i] - 1 - (b ? b[i + 1] / b[i] - 1 : 0));
  const mean = r.reduce((a, x) => a + x, 0) / n;
  const sd = Math.sqrt(r.reduce((a, x) => a + (x - mean) ** 2, 0) / n);
  return sd > 1e-9 ? r.map((x) => (x - mean) / sd) : null;
}

/** The average of all pairwise correlations. */
export function averageCorrelation(z: ReadonlyArray<Float64Array>): number | null {
  const n = z.length;
  if (n < 2) return null;
  const days = z[0].length;
  let s = 0;
  for (let t = 0; t < days; t++) { let a = 0; for (const x of z) a += x[t]; s += a * a; }
  return (s / days - n) / (n * (n - 1));
}
/** n names that move this alike swing, held in equal parts, like this many unrelated ones. */
export const separateBets = (n: number, r: number): number => (r <= 0 ? n : n / (1 + (n - 1) * r));

export type Crowd = { n: number; r: number; bets: number };
export function crowdOf(z: ReadonlyArray<Float64Array | null>): Crowd | null {
  const got = z.filter((x): x is Float64Array => x != null);
  if (got.length < CROWD.minNames) return null;
  const r = averageCorrelation(got)!;
  return { n: got.length, r, bets: separateBets(got.length, r) };
}

/** The largest named sector and its share of the names given (names without a sector stay in the total). */
export function topSector(sectors: ReadonlyArray<string | null | undefined>): { sector: string; n: number; share: number } | null {
  const by = new Map<string, number>();
  for (const s of sectors) if (s) by.set(s, (by.get(s) ?? 0) + 1);
  const [top] = [...by].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return top ? { sector: top[0], n: top[1], share: top[1] / sectors.length } : null;
}
