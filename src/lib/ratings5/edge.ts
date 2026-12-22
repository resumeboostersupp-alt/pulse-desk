// ratings5: the edge family's pure parts (register 2026-12-22-ratings5-edge-family), the insider-cluster forward
// record's formation (2026-12-22-ratings5-insider-cluster-forward) and the one jump rule of the test bed. Every number
// here is fixed by those entries. Pure: no I/O. The scorer is scripts/ratings5.mjs (GitHub Actions only).
import { neweyWest } from "../learn/wl-model.ts";
import { pOf } from "../learn/events.ts";
import { JUMP_TIMES } from "../ratings4/newest-jump.ts";

import { IDS5 } from "./ids.ts";
export { IDS5 };

export type CellId = "LAG-SHORT-20" | "LAG-SHORT-60" | "LAG-SHORT-120" | "SPIN-120" | "SPIN-250" | "NOTICE-60";
export type Cell5 = {
  id: CellId;
  idea: "LAG-SHORT" | "SPIN" | "NOTICE";
  side: "buy" | "sell";
  h: number;
  /** Newey-West lag of the cell's observations. */
  lag: number;
  unit: "date" | "quarter" | "month";
  /** Fewest events an observation may hold. */
  minPer: number;
  /** Fewest later observations. */
  minLater: number;
  borrowYear: number;
  earlier?: readonly [string, string];
  later?: readonly [string, string];
};

export const R5 = {
  borrowable: { minClose: 5, minDollarVolume: 5e6 },
  eligible: { minClose: 1, minDollarVolume: 1e6 },
  /** The one jump rule's threshold (ratings4/newest-jump.ts, which takes pipeline13's). */
  jump: JUMP_TIMES,
  noticeGap: 180,
  noticeFrom: "2019-04-01",
  placeboPaths: 200,
  placeboSeed: 20261222,
  placeboVoid: 0.1,
  lagPlaceboMinGap: 50,
  tMin: 2,
  alpha: 0.05,
  capacityMin: 5e6,
  laggardShare: 0.1,
} as const;

export const CELLS5: readonly Cell5[] = [
  { id: "LAG-SHORT-20", idea: "LAG-SHORT", side: "sell", h: 20, lag: 3, unit: "date", minPer: 10, minLater: 40, borrowYear: 0.03 },
  { id: "LAG-SHORT-60", idea: "LAG-SHORT", side: "sell", h: 60, lag: 11, unit: "date", minPer: 10, minLater: 40, borrowYear: 0.03 },
  { id: "LAG-SHORT-120", idea: "LAG-SHORT", side: "sell", h: 120, lag: 23, unit: "date", minPer: 10, minLater: 40, borrowYear: 0.03 },
  { id: "SPIN-120", idea: "SPIN", side: "buy", h: 120, lag: 1, unit: "quarter", minPer: 3, minLater: 16, borrowYear: 0, earlier: ["2011-01", "2018-12"], later: ["2019-01", "9999-12"] },
  { id: "SPIN-250", idea: "SPIN", side: "buy", h: 250, lag: 3, unit: "quarter", minPer: 3, minLater: 16, borrowYear: 0, earlier: ["2011-01", "2018-12"], later: ["2019-01", "9999-12"] },
  { id: "NOTICE-60", idea: "NOTICE", side: "sell", h: 60, lag: 4, unit: "month", minPer: 5, minLater: 36, borrowYear: 0.1, earlier: ["2019-04", "2022-12"], later: ["2023-01", "9999-12"] },
];

/** LAG-SHORT's Newey-West lag: ceil(h / 5) - 1 on dates five sessions apart (the register). */
export const lagForDates = (h: number): number => Math.max(1, Math.ceil(h / 5) - 1);

// ------------------------------------------------------------------ the one jump rule
/** True when no close in c[from..to] is more than `jump` times, or less than 1/jump of, the close before it. */
export function jumpFree(c: ArrayLike<number>, from: number, to: number, jump: number = R5.jump): boolean {
  for (let q = Math.max(1, from + 1); q <= to && q < c.length; q++) {
    const a = c[q - 1], b = c[q];
    if (!(a > 0) || !(b > 0)) return false;
    const r = b / a;
    if (r > jump || r < 1 / jump) return false;
  }
  return true;
}

// ------------------------------------------------------------------ SPIN: which split factors are spin-offs
/** True when a stored split factor is a spin-off's price ratio, not a split, a reverse split or a stock dividend. */
export function spinRatio(sf: number): boolean {
  if (!Number.isFinite(sf) || !(sf > 1.005) || sf > 3) return false;
  for (let q = 1; q <= 10; q++) for (let p = 1; p <= 30; p++) if (Math.abs(sf - p / q) < 0.0005) return false;
  if (sf < 1.25 && Math.abs(sf * 100 - Math.round(sf * 100)) < 0.05) return false;
  return true;
}

// ------------------------------------------------------------------ outcomes
/** A short's net: the stock trailed SPY by -gross, less the round trip and the borrow for h sessions. */
export const shortNet = (gross: number, cost: number, borrowYear: number, h: number): number => -gross - cost - (borrowYear * h) / 252;
export const netOf5 = (gross: number, cost: number, cell: Pick<Cell5, "side" | "borrowYear" | "h">, borrowScale = 1): number =>
  cell.side === "buy" ? gross - cost : shortNet(gross, cost, cell.borrowYear * borrowScale, cell.h);

export const quarterOf = (day: string): string => `${day.slice(0, 4)}Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
export const unitKey = (day: string, unit: Cell5["unit"]): string => (unit === "quarter" ? quarterOf(day) : unit === "month" ? day.slice(0, 7) : day);
export const inSpan = (month: string, [a, b]: readonly [string, string]): boolean => month >= a && month <= b;

/** Events grouped by period: each period's mean, periods with fewer than `min` events left out (counted). */
export function groupMeans<T extends { key: string; v: number }>(xs: readonly T[], min: number): { keys: string[]; means: number[]; thin: number } {
  const g = new Map<string, number[]>();
  for (const x of xs) { if (!Number.isFinite(x.v)) continue; const a = g.get(x.key); if (a) a.push(x.v); else g.set(x.key, [x.v]); }
  const keys: string[] = [], means: number[] = [];
  let thin = 0;
  for (const k of [...g.keys()].sort()) {
    const a = g.get(k) as number[];
    if (a.length < min) { thin++; continue; }
    keys.push(k);
    means.push(a.reduce((p, q) => p + q, 0) / a.length);
  }
  return { keys, means, thin };
}

export type Stat5 = { n: number; mean: number | null; t: number | null; p: number | null; firstHalf: number | null; secondHalf: number | null; newest: number | null };
const avg = (a: readonly number[]): number | null => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : null);

/** Mean, Newey-West t, one-sided p, the two halves and the newest stretch (the last `newestN` observations). */
export function stat5(xs: readonly number[], lag: number, newestN: number): Stat5 {
  if (xs.length < 3) return { n: xs.length, mean: avg(xs), t: null, p: null, firstHalf: null, secondHalf: null, newest: null };
  const r = neweyWest(xs, lag);
  const h = Math.floor(xs.length / 2);
  const t = Number.isFinite(r.t) ? r.t : null;
  return { n: xs.length, mean: r.mean, t, p: t == null ? null : pOf(t), firstHalf: avg(xs.slice(0, h)), secondHalf: avg(xs.slice(h)), newest: avg(xs.slice(-Math.max(1, newestN))) };
}

/** Mean of observations by calendar year (decay). */
export function byYear(keys: readonly string[], xs: readonly number[]): Array<{ year: string; n: number; mean: number }> {
  const g = new Map<string, number[]>();
  keys.forEach((k, i) => { const y = k.slice(0, 4); const a = g.get(y); if (a) a.push(xs[i]); else g.set(y, [xs[i]]); });
  return [...g.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([year, a]) => ({ year, n: a.length, mean: a.reduce((p, q) => p + q, 0) / a.length }));
}

export function quantile5(xs: readonly number[], q: number): number | null {
  const a = xs.filter(Number.isFinite).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const at = q * (a.length - 1), lo = Math.floor(at), hi = Math.ceil(at);
  return a[lo] + (a[hi] - a[lo]) * (at - lo);
}

export type Verdict5 = "survives" | "did not survive" | "too few to tell" | "void";

/** The family's pass rule (register 2026-12-22-ratings5-edge-family passRule), in its order. */
export function verdict5(c: {
  cell: Cell5;
  earlier: Stat5;
  later: Stat5;
  gap?: Stat5 | null;
  bhAdjusted: number | null;
  placebo: number | null;
  medianDollarVolume: number | null;
}): { verdict: Verdict5; why: string } {
  const { cell, earlier, later } = c;
  if (later.n < cell.minLater) return { verdict: "too few to tell", why: `${later.n} later ${cell.unit === "date" ? "dates" : `${cell.unit}s`}, ${cell.minLater} needed` };
  const fails: string[] = [];
  if (!((earlier.mean ?? 0) > 0)) fails.push("lost in the earlier period");
  if (!((later.mean ?? 0) > 0)) fails.push("lost in the later period");
  else if (!((later.t ?? -Infinity) >= R5.tMin)) fails.push("not clear of chance in the later period");
  if (cell.idea === "LAG-SHORT" && !((c.gap?.mean ?? 0) > 0 && (c.gap?.t ?? -Infinity) >= R5.tMin)) fails.push("no better than shorting any stock");
  if (!fails.length && !(c.bhAdjusted != null && c.bhAdjusted <= R5.alpha)) fails.push("not clear of chance once every idea in the register is counted");
  if (!fails.length && !((later.firstHalf ?? 0) > 0 && (later.secondHalf ?? 0) > 0)) fails.push("paid in only one half of the later period");
  if (!fails.length && !((later.newest ?? 0) > 0)) fails.push("decayed: lost in the newest stretch");
  if (!fails.length && !((c.medianDollarVolume ?? 0) >= R5.capacityMin)) fails.push("too thinly traded to carry size");
  if (fails.length) return { verdict: "did not survive", why: fails.join("; ") };
  if (c.placebo == null || c.placebo >= R5.placeboVoid) return { verdict: "void", why: "the placebo did as well" };
  return { verdict: "survives", why: "paid after costs in both periods and survived the whole-register correction; a forward test is needed before it is shown" };
}

/** For LAG-SHORT's placebo: another index at least `gap` away, drawn at random (null when none exists). */
export function otherIndex(i: number, n: number, gap: number, R: () => number): number | null {
  const ok: number[] = [];
  for (let j = 0; j < n; j++) if (Math.abs(j - i) >= gap) ok.push(j);
  return ok.length ? ok[Math.floor(R() * ok.length)] : null;
}

// ------------------------------------------------------------------ whole-register correction
/** Benjamini-Hochberg adjusted p values (step-up, monotone), same order as given. */
export function bhAdjust(ps: readonly number[]): number[] {
  const m = ps.length;
  const idx = ps.map((p, i) => [Number.isFinite(p) ? p : 1, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(m).fill(1);
  let run = 1;
  for (let r = m - 1; r >= 0; r--) {
    const [p, i] = idx[r];
    run = Math.min(run, (p * m) / (r + 1));
    out[i] = Math.min(1, run);
  }
  return out;
}

/**
 * The family of 2026-12-14-m6-register-wide-fdr on the register as it stands, with this entry's one p = 1 cell replaced
 * by its own cells and learn8's edge scan and learn3's event family counted at six cells each (register multipleTesting).
 */
export function wholeRegisterFamily(m6Cells: ReadonlyArray<{ registerId: string; p: number }>, own: ReadonlyArray<{ label: string; p: number | null }>): { m: number; adjusted: number[]; bar: number } {
  const SIX = new Set(["2026-12-21-learn8-edge-scan", "2026-12-20-learn3-event-family"]);
  const cells: number[] = [];
  for (const c of m6Cells) {
    if (c.registerId === IDS5.family) continue;
    if (SIX.has(c.registerId)) { for (let k = 0; k < 6; k++) cells.push(1); continue; }
    cells.push(c.p);
  }
  const start = cells.length;
  for (const c of own) cells.push(c.p ?? 1);
  const adj = bhAdjust(cells);
  return { m: cells.length, adjusted: own.map((_, i) => adj[start + i]), bar: R5.alpha / cells.length };
}

// ------------------------------------------------------------------ the insider-cluster forward record's formation
export type Purchase = { symbol: string; owner: string; code: string; plan: boolean | null; shares: number | null; price: number | null; tradeDay: string; knownSession: string };
export const CLUSTER = { minOwners: 3, withinSessions: 10, minValue: 25_000, spacing: 60 } as const;

/** A row that counts as an open-market purchase for the cluster rule. */
export function isPurchase(p: Purchase): boolean {
  return p.code === "P" && p.plan !== true && (p.shares ?? 0) * (p.price ?? 0) >= CLUSTER.minValue && p.owner.trim() !== "";
}

/**
 * Clusters of one company: the first session (in `sessions`, NYSE days ascending) on which three or more different
 * owners have known purchases whose trade days lie within 10 sessions of each other; then none for 60 sessions.
 * A purchase counts from its known session (the first close after the later of its acceptance and its storage).
 */
export function clustersOf(purchases: readonly Purchase[], sessions: readonly string[], firstAllowed: string): string[] {
  const idx = new Map(sessions.map((d, i) => [d, i]));
  const atOrAfter = (d: string) => { let lo = 0, hi = sessions.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sessions[m] < d) lo = m + 1; else hi = m; } return lo; };
  const rows = purchases.filter(isPurchase).map((p) => ({ owner: p.owner.trim().toLowerCase(), trade: idx.get(p.tradeDay) ?? atOrAfter(p.tradeDay), known: atOrAfter(p.knownSession) })).sort((a, b) => a.known - b.known);
  const out: string[] = [];
  let last = -Infinity;
  const knownSessions = [...new Set(rows.map((r) => r.known))].sort((a, b) => a - b);
  for (const k of knownSessions) {
    if (k >= sessions.length || sessions[k] <= firstAllowed || k - last < CLUSTER.spacing) continue;
    const seen = rows.filter((r) => r.known <= k);
    const newest = rows.filter((r) => r.known === k);
    // completed by a purchase made known on k: three owners whose trade days all lie in one span of 10 sessions with it
    const fires = newest.some((n) => {
      for (let w = n.trade - CLUSTER.withinSessions; w <= n.trade; w++) {
        const owners = new Set(seen.filter((r) => r.trade >= w && r.trade <= w + CLUSTER.withinSessions).map((r) => r.owner));
        if (owners.size >= CLUSTER.minOwners) return true;
      }
      return false;
    });
    if (fires) { out.push(sessions[k]); last = k; }
  }
  return out;
}

export { pOf };
