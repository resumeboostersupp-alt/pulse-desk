// learn3 (owner, repeated: "Keep upgrading all tabs and our predictions"; "We need to be as reliable as possible with our
// predictions"): the pure parts of the second-source split screen (register 2026-12-20-learn3-second-source-rerun) and
// of the laggard cells (2026-12-20-learn3-laggard-where). scripts/learn3.mjs (GitHub Actions only) runs them.
// No I/O, no server or network imports.
import { L2, screenSeries, splitLike, type Period } from "./learn2.ts";

export const RERUN_ID = "2026-12-20-learn3-second-source-rerun";
export const WHERE_ID = "2026-12-20-learn3-laggard-where";

export const L3 = {
  agree: Math.log(1.25),
  splitMatch: 0.05,
  calibMin: 30,
  cellMinNames: 5,
  cellMinPeriods: 36,
  /** 2: the registered rerun's export; 3: the same with the split repair step logged (learn3 stage B). */
  exportVersions: [2, 3] as readonly number[],
} as const;

export type JumpClass = "confirmed" | "disagree" | "unclear" | "split-record" | "uncovered-whole" | "extreme";
export type Jump = { i: number; q: number; r: number; cls: JumpClass; whole: boolean; storedMatch: boolean };

/** Does a stored split factor match the jump r (either direction) within 5%. */
export function factorMatches(r: number, f: number): boolean {
  if (!(r > 0 && f > 0)) return false;
  const R = Math.max(r, 1 / r), F = Math.max(f, 1 / f);
  return F > 1 && Math.abs(R / F - 1) <= L3.splitMatch;
}

/**
 * S3b's classes for every candidate day of one series (after S2). `kept` are the indices S2 kept, in order; `other` is
 * the second source's close by day (null: none); `splits` the stored split factors by day (either source).
 */
export function classifyJumps(
  d: readonly string[],
  c: ArrayLike<number>,
  kept: readonly number[],
  other: ReadonlyMap<string, number> | null,
  splits: ReadonlyMap<string, readonly number[]>,
): Jump[] {
  const out: Jump[] = [];
  const n = d.length;
  const matchNear = (i: number, r: number) => {
    for (let j = Math.max(0, i - L2.splitWindow); j <= Math.min(n - 1, i + L2.splitWindow); j++) {
      for (const f of splits.get(d[j]) ?? []) if (factorMatches(r, f)) return true;
    }
    return false;
  };
  for (let q = 1; q < kept.length; q++) {
    const i = kept[q], p = kept[q - 1];
    const r = c[i] / c[p];
    if (!(r > 0) || !(Math.max(r, 1 / r) >= L2.splitMove)) continue;
    const whole = splitLike(r);
    const storedMatch = matchNear(i, r);
    const a = other?.get(d[p]), b = other?.get(d[i]);
    let cls: JumpClass;
    if (a != null && b != null && a > 0 && b > 0) {
      const z = r / (b / a);
      if (Math.abs(Math.log(z)) < L3.agree) cls = "confirmed";
      else if (splitLike(z)) cls = "disagree";
      else cls = "unclear";
    } else if (storedMatch) cls = "split-record";
    else if (whole) cls = "uncovered-whole";
    else cls = "extreme";
    out.push({ i, q, r, cls, whole, storedMatch });
  }
  return out;
}

/** The run-wide decision for UNCOVERED WHOLE days from the covered ones (A confirmed, B disagree, like with like). */
export function uncoveredDecision(all: readonly Jump[]): { a: number; b: number; keep: boolean } {
  let a = 0, b = 0;
  for (const j of all) {
    if (!j.whole || j.storedMatch) continue;
    if (j.cls === "confirmed") a++;
    else if (j.cls === "disagree") b++;
  }
  return { a, b, keep: a + b >= L3.calibMin && a >= b };
}

export type Screened3 = { keep: number[]; badPrints: number[]; cutAt: number | null; cuts: number };

/** S2 as learn2, then S3b's cuts (disagree, split record, and uncovered whole unless kept), keeping the longest stretch. */
export function screen3(kept: readonly number[], badPrints: readonly number[], jumps: readonly Jump[], keepUncovered: boolean): Screened3 {
  const cutQ = jumps.filter((j) => j.cls === "disagree" || j.cls === "split-record" || (j.cls === "uncovered-whole" && !keepUncovered)).map((j) => j.q).sort((x, y) => x - y);
  let keep = [...kept];
  let cutAt: number | null = null;
  if (cutQ.length) {
    const bounds = [0, ...cutQ, kept.length];
    let best = 0;
    for (let z = 1; z < bounds.length - 1; z++) if (bounds[z + 1] - bounds[z] > bounds[best + 1] - bounds[best]) best = z;
    keep = kept.slice(bounds[best], bounds[best + 1]);
    cutAt = kept[cutQ[0]];
  }
  return { keep, badPrints: [...badPrints], cutAt, cuts: cutQ.length };
}

/** S2 alone (learn2's pass, unchanged): the indices kept and the bad prints removed. */
export function s2(c: ArrayLike<number>): { kept: number[]; badPrints: number[] } {
  const r = screenSeries(c, null);
  const bad = new Set(r.badPrints);
  return { kept: Array.from({ length: c.length }, (_, i) => i).filter((i) => !bad.has(i)), badPrints: r.badPrints };
}

// ------------------------------------------------------------------ the laggard cells

export type ListName = { s: number; cost: number; cells: readonly string[] };
export type MonthlyList = { m: number; names: readonly ListName[] };

/**
 * One cell's part of the monthly list (rule M): at each check the list's names in the cell, equal weights; entries and
 * exits of the LIST are charged half their round trip at the cell's weights (after / before); a name that stays on the
 * list and changes cell pays nothing. Checks with fewer than `minNames` names in the cell give no period.
 */
export function cellPeriods(lists: readonly MonthlyList[], cell: string, side: "BUY" | "SELL", ret: (s: number, m0: number, m1: number) => number, spy: (m0: number, m1: number) => number, minNames: number = L3.cellMinNames): Period[] {
  const out: Period[] = [];
  let prevList = new Set<number>();
  let prevCell = new Map<number, number>(); // the cell's names at the previous check -> cost
  for (let q = 0; q < lists.length; q++) {
    const { m, names } = lists[q];
    const list = new Set(names.map((x) => x.s));
    const now = new Map(names.filter((x) => x.cells.includes(cell)).map((x) => [x.s, x.cost] as const));
    let exitCost = 0, exits = 0, entryCost = 0, entries = 0;
    for (const [s, c] of prevCell) if (!list.has(s)) { exitCost += c / 2; exits++; }
    for (const [s, c] of now) if (!prevList.has(s)) { entryCost += c / 2; entries++; }
    const tradeCost = (prevCell.size ? exitCost / prevCell.size : 0) + (now.size ? entryCost / now.size : 0);
    prevList = list;
    prevCell = now;
    if (q + 1 >= lists.length || now.size < minNames) continue;
    const m1 = lists[q + 1].m;
    let g = 0, k = 0;
    for (const s of now.keys()) { const r = ret(s, m, m1); if (Number.isFinite(r)) { g += r; k++; } }
    const ex = (k ? g / k : 0) - spy(m, m1);
    const gross = side === "BUY" ? ex : -ex;
    out.push({ m0: m, m1, held: now.size, gross, cost: tradeCost, net: gross - tradeCost, entries, exits });
  }
  return out;
}

/** Size thirds of one check's names by dollar volume: 0 small, 1 middle, 2 large (ties to the lower third). */
export function sizeThirds(dv: readonly number[]): number[] {
  const order = dv.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(dv.length);
  order.forEach(([, i], r) => { out[i] = Math.min(2, Math.floor((3 * r) / dv.length)); });
  return out;
}
