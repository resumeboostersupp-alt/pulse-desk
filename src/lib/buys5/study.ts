// buys5 (accurate BUY ratings, round 5, 2026-12-28): the pure parts of the filing-day test, register
// 2026-12-28-buys5-filing-day-shift. Every number here is fixed by that entry. No I/O. The run is scripts/buys5.mjs
// (GitHub Actions only).
import { blockStat, type BlockStat } from "../learn/buys2.ts";

export const ID5 = "2026-12-28-buys5-filing-day-shift";
export const B5 = {
  cut: 5,
  yearDays: 364,
  matchDays: 40,
  pandemic: ["2020-03-01", "2020-08-15"],
  horizons: [20, 60, 120],
  minClose: 5,
  minDollarVol: 20_000_000,
  cost: 0.005,
  jump: 3,
  discoveryFrom: "2013-07-01",
  discoveryTo: "2018-12-31",
  confirmFrom: "2019-01-02",
  minBlockEvents: 10,
  minBlocks: 8,
  tMin: 2,
  avoidGap: 0.005,
  alpha: 0.05,
  paths: 200,
  seed: 20261228,
  placeboMax: 0.05,
} as const;

export type Arm = "EARLY" | "LATE";
export const ARMS: readonly Arm[] = ["EARLY", "LATE"];

const dayNo = (d: string) => Math.round(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86_400_000);
const relief = (day: string) => day >= B5.pandemic[0] && day <= B5.pandemic[1];

export type Shift = { t: string; shift: number; pandemic: boolean };
/** Each filing's day shift against the company's own filing nearest to 364 days before (within 40 days), when it has one. */
export function shiftsOf(accepted: readonly string[]): Shift[] {
  const ts = [...accepted].sort(), nos = ts.map(dayNo);
  const out: Shift[] = [];
  ts.forEach((t, i) => {
    const want = nos[i] - B5.yearDays;
    let best = -1;
    for (let j = 0; j < i; j++) if (Math.abs(nos[j] - want) <= B5.matchDays && (best < 0 || Math.abs(nos[j] - want) < Math.abs(nos[best] - want))) best = j;
    if (best >= 0) out.push({ t, shift: nos[i] - nos[best] - B5.yearDays, pandemic: relief(t.slice(0, 10)) || relief(ts[best].slice(0, 10)) });
  });
  return out;
}

export const armOf = (shift: number, cut: number = B5.cut): Arm | null => (shift <= -cut ? "EARLY" : shift >= cut ? "LATE" : null);

/** Index of the first session that opens (9:30 New York) strictly after an acceptance time on the SEC's New York clock. */
export function entryIndex(master: readonly string[], accepted: string): number {
  const day = accepted.slice(0, 10), minute = Number(accepted.slice(11, 13)) * 60 + Number(accepted.slice(14, 16));
  let lo = 0, hi = master.length;
  while (lo < hi) { const q = (lo + hi) >> 1; if (master[q] < day) lo = q + 1; else hi = q; }
  return master[lo] === day && !(minute < 570) ? lo + 1 : lo;
}

export type Ev = { m: number; d: number; g: number };
/** The mean of each block of h sessions counted from the period's first session; blocks with too few events left out. */
export function eventBlocks(evs: readonly Ev[], key: "d" | "g", h: number, firstM: number, min: number = B5.minBlockEvents): number[] {
  const by = new Map<number, number[]>();
  for (const e of evs) { const b = Math.floor((e.m - firstM) / h); const a = by.get(b); if (a) a.push(e[key]); else by.set(b, [e[key]]); }
  return [...by.keys()].sort((a, b) => a - b).map((b) => by.get(b)!).filter((a) => a.length >= min).map((a) => a.reduce((x, y) => x + y, 0) / a.length);
}
export const statOf = (evs: readonly Ev[], key: "d" | "g", h: number, firstM: number, min?: number): BlockStat => blockStat(eventBlocks(evs, key, h, firstM, min));

/** LATE is judged on its own side: every sign turned, and no cost taken from d (staying out costs nothing). */
export function sided(arm: Arm, evs: readonly Ev[]): Ev[] {
  return arm === "EARLY" ? [...evs] : evs.map((e) => ({ m: e.m, d: -(e.d + B5.cost), g: -e.g }));
}

/** An event is skipped while the company is still held in the same arm. */
export function spaced<T extends { m: number }>(evs: readonly T[], h: number): T[] {
  const out: T[] = [];
  let last = -Infinity;
  for (const e of [...evs].sort((a, b) => a.m - b.m)) if (e.m - last >= h) { out.push(e); last = e.m; }
  return out;
}

/** The third by dollar volume (0 lowest) of each company of a session. */
export function thirds(dv: ArrayLike<number>): Uint8Array {
  const n = dv.length, idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => dv[a] - dv[b] || a - b), out = new Uint8Array(n);
  idx.forEach((i, r) => { out[i] = Math.min(2, Math.floor((3 * r) / n)); });
  return out;
}

export type Judged = { arm: Arm; confD: BlockStat; confG: BlockStat; discG: BlockStat; placebo: number | null };
export const cellP5 = (c: Judged, minBlocks: number = B5.minBlocks): number => (Math.min(c.confD.blocks, c.confG.blocks) < minBlocks ? 1 : Math.max(c.confD.p, c.confG.p));
/** The statistics are on the arm's own side (sided), so "good" is above zero for both arms. */
export function verdict5(c: Judged, bhAdjusted: number, minBlocks: number = B5.minBlocks): { verdict: "passed" | "did not pass" | "too few to tell"; why: string } {
  const n = Math.min(c.confD.blocks, c.confG.blocks);
  if (n < minBlocks) return { verdict: "too few to tell", why: `${n} separate stretches from 2019, ${minBlocks} needed` };
  const late = c.arm === "LATE", f: string[] = [];
  const clear = (s: BlockStat) => (s.t ?? -Infinity) >= B5.tMin;
  if (!((c.confD.mean ?? 0) > 0)) f.push(late ? "did not trail SPY" : "behind SPY after costs");
  else if (!clear(c.confD)) f.push(late ? "trailed SPY but not clear of chance" : "ahead of SPY but not clear of chance");
  if (!((c.confG.mean ?? 0) > 0)) f.push(late ? "did not trail equally tradable companies" : "no better than equally tradable companies");
  else {
    if (late && (c.confG.mean ?? 0) < B5.avoidGap) f.push("trailed equally tradable companies by less than one round trip");
    if (!clear(c.confG)) f.push(late ? "the gap to equally tradable companies is not clear of chance" : "ahead of equally tradable companies but not clear of chance");
  }
  if (!((c.discG.mean ?? 0) > 0)) f.push("the other way round before 2019");
  if (!((c.confG.firstHalf ?? 0) > 0 && (c.confG.secondHalf ?? 0) > 0)) f.push("holds in only one half of the later period or neither");
  if (!(c.placebo != null && c.placebo < B5.placeboMax)) f.push("random days of the same companies did as well too often");
  if (!f.length && !(bhAdjusted <= B5.alpha)) f.push("not clear of chance once every idea in the register is counted");
  return f.length ? { verdict: "did not pass", why: f.join("; ") } : { verdict: "passed", why: "clear of SPY and of equally tradable companies in both periods" };
}

/** mulberry32. */
export function rng5(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
