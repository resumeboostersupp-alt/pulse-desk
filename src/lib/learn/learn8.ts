// learn8 (owner 2026-12-21: "Can we do a search to see if we have an current edges we can win with"): the pure parts of
// scripts/learn8.mjs. Registers 2026-12-21-learn8-formula-fair-ties, -rating-base-rates and -edge-scan fix every number
// here; none is tuned after a run. No I/O, no server or network imports.
import { topOf, type PoolName } from "./learn5.ts";
import { neweyWest, rng } from "./wl-model.ts";

export const IDS8 = {
  ties: "2026-12-21-learn8-formula-fair-ties",
  bases: "2026-12-21-learn8-rating-base-rates",
  edges: "2026-12-21-learn8-edge-scan",
} as const;

export const TIES = { shuffles: 2000, shuffleSeed: 20261221, draws: 2000, drawSeed: 20261222, minDates: 40, leanShare: 0.05 } as const;

const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// ------------------------------------------------------------------ fair ties
export type Weighted<T> = T & { w: number };

/**
 * The top `n` places with no list order in them: names with the same chance share a rank (learn5's sharedRanks), names
 * level on score and chance are one group, and the group that crosses the last place shares the places left equally.
 */
export function fairTop<T extends PoolName>(pool: readonly T[], wS: number, wI: number, n = 10): Array<Weighted<T & { S: number }>> {
  const all = topOf(pool, wS, wI, pool.length, true);
  const out: Array<Weighted<T & { S: number }>> = [];
  let left = n;
  for (let i = 0, j = 0; i < all.length && left > 0; i = j) {
    for (j = i + 1; j < all.length && all[j].S === all[i].S && all[j].chance === all[i].chance; ) j++;
    const w = Math.min(1, left / (j - i));
    for (let k = i; k < j; k++) out.push({ ...all[k], w });
    left -= Math.min(left, j - i);
  }
  return out;
}

/** The weighted mean of the labelled names at h; null when none is labelled. */
export function fairMean(top: ReadonlyArray<{ w: number; ex: Record<number, number> }>, h: number): number | null {
  let s = 0, w = 0;
  for (const x of top) if (Number.isFinite(x.ex[h])) { s += x.w * x.ex[h]; w += x.w; }
  return w > 0 ? s / w : null;
}

/** How tied a pool is: the share at its commonest chance, and the places (of n) given out as part of a shared group. */
export function tieStats<T extends PoolName>(pool: readonly T[], top: ReadonlyArray<{ w: number }>): { atCommonest: number; placesShared: number } {
  const c = new Map<number, number>();
  for (const x of pool) c.set(x.chance, (c.get(x.chance) ?? 0) + 1);
  return { atCommonest: pool.length ? Math.max(...c.values()) / pool.length : 0, placesShared: top.filter((x) => x.w < 1).reduce((a, x) => a + x.w, 0) };
}

export function shuffled<T>(xs: readonly T[], R: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const quantile = (xs: readonly number[], q: number): number | null => {
  if (!xs.length) return null;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))];
};

export type PoolDate = { day: string; pool: PoolName[] };

/** The mean over dates of one way of choosing, at h (dates with no label left out). */
export const overDates = (dates: readonly PoolDate[], pick: (d: PoolDate) => number | null): number[] => dates.map(pick).filter((v): v is number => v != null && Number.isFinite(v));

/** P1: the scored ranking on seeded shuffles of each date's pool order. */
export function shuffleTies(dates: readonly PoolDate[], wS: number, wI: number, hs: readonly number[], paths: number = TIES.shuffles, seed: number = TIES.shuffleSeed): Record<number, number[]> {
  const R = rng(seed);
  const out: Record<number, number[]> = Object.fromEntries(hs.map((h) => [h, [] as number[]]));
  for (let p = 0; p < paths; p++) {
    const tops = dates.map((d) => topOf(shuffled(d.pool, R), wS, wI));
    for (const h of hs) { const m = mean(tops.map((t) => mean(t.map((x) => x.ex[h]).filter(Number.isFinite))).filter((v): v is number => v != null)); if (m != null) out[h].push(m); }
  }
  return out;
}

/** P2: ten names drawn at random from each date's pool. */
export function randomTops(dates: readonly PoolDate[], hs: readonly number[], paths: number = TIES.draws, seed: number = TIES.drawSeed, n = 10): Record<number, number[]> {
  const R = rng(seed);
  const out: Record<number, number[]> = Object.fromEntries(hs.map((h) => [h, [] as number[]]));
  for (let p = 0; p < paths; p++) {
    const picks = dates.map((d) => { const ids = d.pool.map((_, i) => i); for (let i = 0; i < Math.min(n, ids.length); i++) { const j = i + Math.floor(R() * (ids.length - i)); [ids[i], ids[j]] = [ids[j], ids[i]]; } return ids.slice(0, n).map((i) => d.pool[i]); });
    for (const h of hs) { const m = mean(picks.map((t) => mean(t.map((x) => x.ex[h]).filter(Number.isFinite))).filter((v): v is number => v != null)); if (m != null) out[h].push(m); }
  }
  return out;
}

export const shareAtOrAbove = (xs: readonly number[], v: number | null): number | null => (v == null || !xs.length ? null : xs.filter((x) => x >= v).length / xs.length);

export function tieVerdict(c: { dates: number; mean: number | null; t: number | null; holm: boolean; placeboT: number | null }): "holds" | "does not hold" | "too few to tell" | "void" {
  if (c.placeboT != null && Math.abs(c.placeboT) >= 3) return "void";
  if (c.dates < TIES.minDates) return "too few to tell";
  return c.mean != null && c.mean > 0 && (c.t ?? -Infinity) >= 2 && c.holm ? "holds" : "does not hold";
}

// ------------------------------------------------------------------ base rates
export type Outcome8 = { ex: number; cost: number; in: boolean };
export type Side = "buy" | "sell";
export const wentItsWay = (x: { ex: number; cost: number }, side: Side): boolean => (side === "buy" ? x.ex - x.cost > 0 : x.ex < -x.cost);

export type BaseCell = { n: number; dates: number; from: string | null; to: string | null; hit: number | null; base: number | null; gap: number | null; gapT: number | null };

/** One rating's hit rate beside the date-matched base rate. Each date holds every stock read, `in` marking the rating's. */
export function baseCell(dates: ReadonlyArray<{ day: string; rows: readonly Outcome8[] }>, side: Side, lag: number): BaseCell {
  let n = 0, hits = 0, based = 0;
  const gaps: number[] = [], days: string[] = [];
  for (const d of dates) {
    const all = d.rows.filter((x) => Number.isFinite(x.ex));
    const mine = all.filter((x) => x.in);
    if (!mine.length) continue;
    const b = all.filter((x) => wentItsWay(x, side)).length / all.length;
    const k = mine.filter((x) => wentItsWay(x, side)).length;
    n += mine.length; hits += k; based += b * mine.length;
    gaps.push(k / mine.length - b); days.push(d.day);
  }
  const nw = neweyWest(gaps, lag);
  return { n, dates: days.length, from: days[0] ?? null, to: days.at(-1) ?? null, hit: n ? hits / n : null, base: n ? based / n : null, gap: n ? (hits - based) / n : null, gapT: Number.isFinite(nw.t) ? nw.t : null };
}

// ------------------------------------------------------------------ the edge scan
export type EdgeId = "SPLIT" | "LATE" | "OFFERING" | "ACTIVIST" | "BOND-END" | "REBALANCE";
export type EdgeRule = { id: EdgeId; side: "buy" | "sell" | "pair"; h: number; train: readonly [string, string]; holdout: readonly [string, string]; lag: number; minHoldout: number; unit: "month" | "quarter" };
export const EDGES: readonly EdgeRule[] = [
  { id: "SPLIT", side: "buy", h: 60, train: ["2012-01", "2019-12"], holdout: ["2020-01", "9999-12"], lag: 2, minHoldout: 16, unit: "quarter" },
  { id: "LATE", side: "sell", h: 20, train: ["2012-01", "2019-12"], holdout: ["2020-01", "9999-12"], lag: 2, minHoldout: 36, unit: "month" },
  { id: "OFFERING", side: "sell", h: 60, train: ["2019-04", "2022-12"], holdout: ["2023-01", "9999-12"], lag: 4, minHoldout: 36, unit: "month" },
  { id: "ACTIVIST", side: "buy", h: 60, train: ["2020-01", "2022-12"], holdout: ["2023-01", "9999-12"], lag: 4, minHoldout: 36, unit: "month" },
  { id: "BOND-END", side: "buy", h: 4, train: ["2007-06", "2016-12"], holdout: ["2017-01", "2026-11"], lag: 1, minHoldout: 36, unit: "month" },
  { id: "REBALANCE", side: "pair", h: 4, train: ["2002-08", "2014-12"], holdout: ["2015-01", "2026-11"], lag: 1, minHoldout: 36, unit: "month" },
];
export const EDGE = { splitMin: 1.5, lateAfter: 7, lateYear: 364, lateBefore: 45, lateLook: 380, lateMin: 3, offerGap: 90, activistGap: 365, borrowYear: 0.03, bondCost: 0.0005, pairCost: 0.001, monthEnd: 4, placeboPaths: 200, placeboSeed: 20261223, placeboVoid: 0.1, tMin: 2, alpha: 0.05 } as const;

export const inSpan = (month: string, [a, b]: readonly [string, string]): boolean => month >= a && month <= b;
export const unitOf = (day: string, unit: "month" | "quarter"): string => (unit === "month" ? day.slice(0, 7) : `${day.slice(0, 4)}Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`);

/** Event days (day numbers) with no other in the `gap` days before them, from `from` on. */
export function firstInDays(days: readonly number[], gap: number, from: number): number[] {
  const a = [...new Set(days)].sort((x, y) => x - y);
  return a.filter((d, i) => d >= from && (i === 0 || d - a[i - 1] > gap));
}

/**
 * LATE: the day numbers on which a stock is seven days past last year's timetable with no report yet. `reports`: the
 * stock's report day numbers, one per report. The caller moves each to the first session on or after it, and must pass
 * `firstSession` so a report dated on that session counts as made.
 */
export function lateDays(reports: readonly number[], firstSession: (day: number) => number): number[] {
  const a = [...reports].sort((x, y) => x - y);
  const out: number[] = [];
  for (const r of a) {
    const due = r + EDGE.lateYear, fire = firstSession(due + EDGE.lateAfter), open = due - EDGE.lateBefore;
    if (!Number.isFinite(fire)) continue;
    if (a.some((x) => x >= open && x <= fire)) continue;
    if (a.filter((x) => x >= open - EDGE.lateLook && x < open).length < EDGE.lateMin) continue;
    out.push(fire);
  }
  return [...new Set(out)].sort((x, y) => x - y);
}

/** Entries at least h sessions apart (one position per stock at a time). */
export function spaced(ms: readonly number[], h: number): number[] {
  const out: number[] = [];
  for (const m of [...ms].sort((a, b) => a - b)) if (!out.length || m - out[out.length - 1] >= h) out.push(m);
  return out;
}

/** An event's net result: bought, or sold short (its cost and the borrow charged). */
export const edgeNet = (gross: number, cost: number, side: "buy" | "sell", h: number): number => (side === "buy" ? gross - cost : -gross - cost - (EDGE.borrowYear * h) / 252);

/** Month-end windows on a shared calendar: for each month, the index of the last session, the entry four sessions before it and the month before's last session. */
export function monthWindows(days: readonly string[], k: number = EDGE.monthEnd): Array<{ month: string; prev: number; entry: number; last: number }> {
  const last: number[] = [];
  for (let i = 0; i + 1 < days.length; i++) if (days[i].slice(0, 7) !== days[i + 1].slice(0, 7)) last.push(i);
  return last.slice(1).map((L, q) => ({ month: days[L].slice(0, 7), prev: last[q], entry: L - k, last: L })).filter((w) => w.entry > w.prev);
}

export type EdgeStat = { n: number; mean: number | null; t: number | null; p: number | null; firstHalf: number | null; secondHalf: number | null };
export type EdgeVerdict = "survives" | "did not survive" | "too few to tell" | "void";
export function edgeVerdict(train: EdgeStat, hold: EdgeStat, holm: boolean, placebo: number | null, minHoldout: number): { verdict: EdgeVerdict; why: string } {
  if (hold.n < minHoldout) return { verdict: "too few to tell", why: `${hold.n} later periods, ${minHoldout} needed` };
  const fails: string[] = [];
  if (!((train.mean ?? 0) > 0)) fails.push("lost in the earlier years");
  if (!((hold.mean ?? 0) > 0)) fails.push("lost in the later years");
  else if (!((hold.t ?? -Infinity) >= EDGE.tMin)) fails.push("not clear of chance in the later years");
  else if (!holm) fails.push("not clear of chance once all six ideas are counted");
  if (!fails.length && !((hold.firstHalf ?? 0) > 0 && (hold.secondHalf ?? 0) > 0)) fails.push("paid in only one half of the later years");
  if (fails.length) return { verdict: "did not survive", why: fails.join("; ") };
  if (placebo == null || placebo >= EDGE.placeboVoid) return { verdict: "void", why: "random dates did as well" };
  return { verdict: "survives", why: "paid after costs in both periods; forward test needed" };
}
