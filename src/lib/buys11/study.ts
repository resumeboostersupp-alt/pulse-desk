// buys11 (accurate BUY ratings, round 11): the pure parts of scripts/buys11.mjs. Registers
// 2026-12-28-buys11-strict-buy-bad-stretches, -strict-buy-crowding and -spy-line-flips fix every number here; they were
// pushed before this file. Descriptive: nothing here passes or fails, and no rule rests on it. No I/O.
import { mulberry } from "../ratings6/study.ts";

export const IDS_B11 = { bad: "2026-12-28-buys11-strict-buy-bad-stretches", crowd: "2026-12-28-buys11-strict-buy-crowding", flips: "2026-12-28-buys11-spy-line-flips" } as const;
export const K11 = {
  from: "2012-12-14", h: 20, cost: 0.005, minNames: 5, join: 20, worst: 0.1, step: 5,
  nearLine: 0.01, atLine: 0.005, wild: 0.2, reboundBack: 40, reboundFall: 0.07, reboundRise: 0.05, sector: 0.4, sectorNames: 10, hotTop: 0.2, back: 10,
  spyFell: -0.03, spyRose: 0.05, winnersBehind: -0.03,
  shifts: 2000, shiftMin: 60, shiftSeed: 20261228,
  page: { half: 0.5, stretches: 8, ratio: 1.5, chance: 0.05, most: 2 },
  short: 10, tooFew: 8, shadowGap: -0.01, today: [0.003, 0.006],
} as const;

/** Sorted session numbers cut into stretches: a gap of more than `join` sessions starts a new one. */
export function stretchesOf(ms: readonly number[], join: number = K11.join): number[][] {
  const out: number[][] = [];
  for (const m of ms) {
    const last = out.at(-1);
    if (last && m - last[last.length - 1] <= join) last.push(m);
    else out.push([m]);
  }
  return out;
}

/** The positions of the worst tenth (ties to the earlier session), in calendar order. */
export function worstOf(values: readonly number[], share: number = K11.worst): number[] {
  const n = Math.floor(values.length * share);
  return values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, n).map((x) => x[1]).sort((a, b) => a - b);
}

export type Circumstance = { id: string; when: "known" | "after"; label: string; worstShare: number | null; allShare: number | null; ratio: number | null; stretches: number; ofStretches: number; shiftsAsHigh: number | null };
/**
 * One circumstance against the worst sessions. `is[i]`: whether it held at counted session i (null: it could not be
 * told). `m[i]`: that session's place in the calendar.
 */
export function circumstance(x: { id: string; when: "known" | "after"; label: string }, is: ReadonlyArray<boolean | null>, worst: readonly number[], m: readonly number[], shifts: number = K11.shifts): Circumstance {
  const share = (at: readonly number[], off = 0): number | null => {
    let n = 0, k = 0;
    for (const i of at) { const v = is[(i + off) % is.length]; if (v == null) continue; n++; if (v) k++; }
    return n ? k / n : null;
  };
  const w = share(worst), a = share(is.map((_, i) => i));
  const at = new Map(m.map((v, i) => [v, i]));
  const groups = stretchesOf(worst.map((i) => m[i])).map((g) => g.map((v) => at.get(v)!));
  const R = mulberry(K11.shiftSeed);
  let reach = 0, drawn = 0;
  const room = is.length - 2 * K11.shiftMin;
  if (w != null && room > 0) for (let s = 0; s < shifts; s++) { const v = share(worst, K11.shiftMin + Math.floor(R() * room)); drawn++; if (v != null && v >= w) reach++; }
  return { ...x, worstShare: w, allShare: a, ratio: w != null && a ? w / a : null, stretches: groups.filter((g) => (share(g) ?? 0) >= 0.5).length, ofStretches: groups.length, shiftsAsHigh: drawn ? reach / drawn : null };
}
/** The registered page rule: which circumstances may be named, at most two, the most telling first. */
export const mayName = (xs: readonly Circumstance[]): Circumstance[] =>
  xs.filter((x) => x.stretches >= K11.page.stretches && x.stretches >= x.ofStretches * K11.page.half && (x.ratio ?? 0) >= K11.page.ratio && x.shiftsAsHigh != null && x.shiftsAsHigh <= K11.page.chance)
    .sort((a, b) => b.ratio! - a.ratio!).slice(0, K11.page.most);

/** A sharp rebound: 7% or more under the 252-session high at some close of the last 40, now 5% or more over their lowest. */
export function rebound(c: ArrayLike<number>, m: number): boolean | null {
  if (m < K11.reboundBack + 250) return null;
  let low = Infinity, fell = false;
  for (let j = m - K11.reboundBack + 1; j <= m; j++) {
    if (c[j] < low) low = c[j];
    let hi = 0;
    for (let i = j - 251; i <= j; i++) if (c[i] > hi) hi = c[i];
    if (c[j] / hi - 1 <= -K11.reboundFall) fell = true;
  }
  return fell && c[m] / low - 1 >= K11.reboundRise;
}

export type Flip = { m: number; on: boolean };
/** Sessions whose state differs from the session before. */
export const flipsOf = (up: ReadonlyArray<boolean | null>): Flip[] => up.flatMap((v, m) => (m > 0 && v != null && up[m - 1] != null && v !== up[m - 1] ? [{ m, on: v }] : []));
/** How many sessions each spell lasted: from a flip to the next one (the last spell is still running and is left out). */
export const spells = (flips: readonly Flip[], on: boolean): number[] => flips.flatMap((f, i) => (f.on === on && i + 1 < flips.length ? [flips[i + 1].m - f.m] : []));

export type Cell = { sessions: number; names: number; stretches: number; gap: number | null; spy: number | null; early: number | null; late: number | null; tooFew: boolean };
/** One cell of the flips entry: every stretch has one vote; `block` cuts ordinary sessions into blocks of 20. */
export function cellOf(rows: ReadonlyArray<{ m: number; n: number; gap: number; net: number }>, block = false): Cell {
  const by = new Map(rows.map((r) => [r.m, r]));
  const groups = block ? [...rows.reduce((a, r) => { const k = Math.floor(r.m / K11.h); a.set(k, [...(a.get(k) ?? []), r.m]); return a; }, new Map<number, number[]>()).values()] : stretchesOf(rows.map((r) => r.m));
  const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const g = groups.map((ms) => mean(ms.map((m) => by.get(m)!.gap))!), s = groups.map((ms) => mean(ms.map((m) => by.get(m)!.net))!), half = Math.floor(g.length / 2);
  return { sessions: rows.length, names: rows.reduce((a, r) => a + r.n, 0), stretches: groups.length, gap: mean(g), spy: mean(s), early: mean(g.slice(0, half)), late: mean(g.slice(half)), tooFew: groups.length < K11.tooFew };
}
/** The registered condition for a forward shadow. */
export const shadowFollows = (c: Cell): boolean => !c.tooFew && (c.gap ?? 0) <= K11.shadowGap && (c.early ?? 0) <= K11.shadowGap && (c.late ?? 0) <= K11.shadowGap;
