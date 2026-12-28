// src21-d (2026-12-28): Marketstack's stored end-of-day prices beside the stored Yahoo closes the graders and the
// screener read (closes_daily). Pure: rows in, counts and gaps out. It judges nothing and moves nothing: no page, grade
// or registered record reads the result. It exists so the owner can decide about a move with figures (plan:
// research/src21/yahoo-nasdaq-plan.md).
import { splitAdjusted } from "../marketstack.ts";
import { symbolKey } from "../reconcile/reconcile.ts";

/** A stored Yahoo close, already on the store's own share basis (close * adj_factor). */
export type YahooRow = { symbol: string; day: string; close: number };
/** A stored Marketstack bar as sent; `splitFactor` sits on the split's effective day. */
export type MsRow = { symbol: string; day: string; close: number; splitFactor: number };

/** Upper edges of the gap buckets, in percent (closes) or percentage points (returns). The last bucket is open. */
export const EDGES = [0.1, 0.5, 1, 5] as const;
export const BUCKETS = ["up to 0.1", "0.1 to 0.5", "0.5 to 1", "1 to 5", "over 5"] as const;
export const RETURN_SESSIONS = 5;
export const WINDOW_SESSIONS = 30;

export type Gaps = { pairs: number; buckets: number[]; median: number | null };
export type Session = { day: string; yahoo: number; both: number; missing: number; onlyMarketstack: number };
export type Compare = {
  days: { from: string; to: string; n: number };
  sessions: Session[];
  /** |Marketstack / Yahoo - 1| of one stock's close on one day, in percent. */
  closes: Gaps;
  /** The same stock's return over five sessions by each source, the difference in percentage points. */
  returns: Gaps & { /** Pairs where one source says up and the other down. */ opposite: number };
  /** Stocks with a close gap over 1% on every shared day while their returns agree: another share basis, not a wrong price. */
  basis: number;
  stocks: { yahoo: number; both: number; never: number };
  /** The widest gap of the stocks furthest apart. No price is kept here. */
  widest: Array<{ symbol: string; day: string; gapPct: number; days: number }>;
};

const round = (x: number, dp = 3) => Number(x.toFixed(dp));
export function gapsOf(values: readonly number[]): Gaps {
  const buckets = BUCKETS.map(() => 0);
  for (const v of values) {
    // A gap of exactly an edge belongs under it, whatever the division left behind.
    const at = EDGES.findIndex((e) => v <= e + 1e-9);
    buckets[at < 0 ? EDGES.length : at]++;
  }
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return { pairs: s.length, buckets, median: s.length ? round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2) : null };
}

const ok = (x: number) => Number.isFinite(x) && x > 0;

/** `days`: the sessions compared, oldest first. */
export function compareCloses(yahoo: readonly YahooRow[], ms: readonly MsRow[], days: readonly string[]): Compare {
  const wanted = new Set(days);
  const y = new Map<string, Map<string, number>>();
  for (const r of yahoo) {
    if (!wanted.has(r.day) || !ok(r.close)) continue;
    const k = symbolKey(r.symbol);
    (y.get(k) ?? y.set(k, new Map()).get(k)!).set(r.day, r.close);
  }
  const raw = new Map<string, MsRow[]>();
  for (const r of ms) {
    if (!wanted.has(r.day) || !ok(r.close)) continue;
    const k = symbolKey(r.symbol);
    (raw.get(k) ?? raw.set(k, []).get(k)!).push(r);
  }
  // The Yahoo store has later splits undone; Marketstack's bars get the same before they are compared.
  const m = new Map([...raw].map(([k, rows]) => [k, new Map(splitAdjusted(rows).map((r) => [r.day, r.close]))] as const));

  const sessions = days.map((day): Session => {
    const s = { day, yahoo: 0, both: 0, missing: 0, onlyMarketstack: 0 };
    for (const [k, by] of y) if (by.has(day)) { s.yahoo++; if (m.get(k)?.has(day)) s.both++; else s.missing++; }
    for (const [k, by] of m) if (by.has(day) && !y.get(k)?.has(day)) s.onlyMarketstack++;
    return s;
  });

  const closeGaps: number[] = [];
  const returnGaps: number[] = [];
  let opposite = 0;
  let basis = 0;
  let both = 0;
  const widest: Compare["widest"] = [];
  for (const [k, by] of y) {
    const other = m.get(k);
    const shared = other ? days.filter((d) => by.has(d) && other.has(d)) : [];
    if (!other || !shared.length) continue;
    both++;
    const gaps = shared.map((d) => Math.abs(other.get(d)! / by.get(d)! - 1) * 100);
    closeGaps.push(...gaps);
    const at = gaps.indexOf(Math.max(...gaps));
    if (gaps[at] > 1) widest.push({ symbol: k, day: shared[at], gapPct: round(gaps[at], 2), days: gaps.filter((g) => g > 1).length });
    const mine: number[] = [];
    for (let i = RETURN_SESSIONS; i < days.length; i++) {
      const [a, b] = [days[i - RETURN_SESSIONS], days[i]];
      if (!by.has(a) || !by.has(b) || !other.has(a) || !other.has(b)) continue;
      const [ry, rm] = [by.get(b)! / by.get(a)! - 1, other.get(b)! / other.get(a)! - 1];
      mine.push(Math.abs(rm - ry) * 100);
      if (ry * rm < 0) opposite++;
    }
    returnGaps.push(...mine);
    if (gaps.every((g) => g > 1) && mine.length && mine.every((g) => g <= 0.5)) basis++;
  }
  widest.sort((a, b) => b.gapPct - a.gapPct || (a.symbol < b.symbol ? -1 : 1));
  return {
    days: { from: days[0] ?? "", to: days.at(-1) ?? "", n: days.length },
    sessions,
    closes: gapsOf(closeGaps),
    returns: { ...gapsOf(returnGaps), opposite },
    basis,
    stocks: { yahoo: y.size, both, never: y.size - both },
    widest: widest.slice(0, 20),
  };
}
