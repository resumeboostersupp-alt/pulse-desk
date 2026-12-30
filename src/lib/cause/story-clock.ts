// cause2 (2026-12-30-cause2-when-the-move-began, "storyClock"): is a story's time its own, or that of a half-hourly batch? And
// how late is it beside the same release on our own newswire and beside the SEC's minute? Moments in, counts out. Pure.
export const SPREAD = Object.freeze({ half: 30, run: 5, batch: 0.5, single: 0.25, site: 100, pairs: 50, lateTo: 35, lateShare: 0.8, earlyFrom: -2, earlyShare: 0.05, dayShare: 0.9 });
export type Spread = { n: number; byMinute: number[]; fullest: { from: number; share: number } | null; reading: "a batch" | "mixed: treated as a batch" | "not a batch" | "too few to tell" };

/** How moments (ms) lie over the thirty minutes of the half hour. */
export function spreadOf(times: readonly number[], least = SPREAD.site): Spread {
  const by = new Array<number>(SPREAD.half).fill(0);
  for (const t of times) by[Math.floor(t / 60_000) % SPREAD.half]++;
  const n = times.length;
  if (!n) return { n, byMinute: by, fullest: null, reading: "too few to tell" };
  let from = 0, most = -1;
  for (let a = 0; a < SPREAD.half; a++) { let s = 0; for (let k = 0; k < SPREAD.run; k++) s += by[(a + k) % SPREAD.half]; if (s > most) { most = s; from = a; } }
  const share = most / n;
  return { n, byMinute: by, fullest: { from, share: Math.round(share * 1000) / 1000 }, reading: n < least ? "too few to tell" : share >= SPREAD.batch ? "a batch" : share < SPREAD.single ? "not a batch" : "mixed: treated as a batch" };
}
/** The same by some name of each moment; names with too few moments are counted together as "other". */
export function spreadBy<T>(rows: readonly T[], name: (r: T) => string, time: (r: T) => number, least = SPREAD.site): Record<string, Spread> {
  const by = new Map<string, number[]>();
  for (const r of rows) { const k = name(r); (by.get(k) ?? by.set(k, []).get(k)!).push(time(r)); }
  const out: Record<string, Spread> = {}, rest: number[] = [];
  for (const [k, v] of [...by].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))) { if (v.length >= least) out[k] = spreadOf(v, least); else rest.push(...v); }
  if (rest.length) out.other = spreadOf(rest, least);
  return out;
}

const mid = (x: readonly number[], q: number): number | null => { if (!x.length) return null; const s = [...x].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10; };
export const spots = (x: readonly number[]) => ({ n: x.length, tenth: mid(x, 0.1), quarter: mid(x, 0.25), middle: mid(x, 0.5), threeQuarters: mid(x, 0.75), ninetieth: mid(x, 0.9) });
/** One pair: minutes from the release to the story, and whether the story still stood before the next session's opening bell. */
export type Pair = { late: number; sameDay: boolean };
/** What a story's time may be used for, by the register's lines. `batch`: how the times of all stories read. */
export function fitFor(pairs: readonly Pair[], reading: Spread["reading"], passesB: boolean): { use: "to the minute" | "to the half hour" | "to the day" | "not at all" | "too few to tell"; late: ReturnType<typeof spots>; within35: number; early: number; sameDay: number } {
  const n = pairs.length || 1, late = spots(pairs.map((p) => p.late)), share = (f: (p: Pair) => boolean) => Math.round((1000 * pairs.filter(f).length) / n) / 1000;
  const within35 = share((p) => p.late >= 0 && p.late <= SPREAD.lateTo), early = share((p) => p.late < SPREAD.earlyFrom), sameDay = share((p) => p.sameDay);
  const use = pairs.length < SPREAD.pairs ? "too few to tell" : reading === "not a batch" && passesB ? "to the minute" : within35 >= SPREAD.lateShare && early <= SPREAD.earlyShare ? "to the half hour" : sameDay >= SPREAD.dayShare ? "to the day" : "not at all";
  return { use, late, within35, early, sameDay };
}
