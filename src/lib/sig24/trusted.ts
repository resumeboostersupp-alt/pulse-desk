// sig24: which stored Marketstack closes may be drawn or copied into another store. The history step keeps one row a
// day per ticker, and two faults were found in it on 2026-12-30 (research/sig24/audit.md): older closes that already
// carry a split its own factor is then applied to again (AAPL before 2014-06-09), or lack one; and, from 2026-02-25 on,
// another listing's rows under the same ticker (RTX, FTAI). So a stretch no other source covers is used only where the
// two sources agree at the join and no unexplained step lies between. Nothing here writes or invents a price.
import { REPAIR_MATCH, REPAIR_MOVE, REPAIR_WINDOW, repairSplits } from "../learn/split-repair.ts";

/** Two sources' closes for one day are the same price within this. */
export const TRUST_AGREE = 0.02;
/** The join is judged on the middle of this many shared sessions, and on no fewer than JOIN_MIN. */
export const JOIN_SESSIONS = 60;
export const JOIN_MIN = 5;
/** A step this big beside a stored split of the same size is that split, not applied or applied twice. */
export const SPLIT_STEP = 1.2;

export type TrustedDay = { day: string; close: number };
export type Trusted = {
  /** The closes to use, oldest first, split repairs applied. */
  rows: TrustedDay[];
  /** Days left out because the other source holds another price that day. */
  wrong: Array<{ day: string; close: number; other: number }>;
  /** Set when older closes were left out: the first day used (null when none is), the reason, and how many. */
  cut: { from: string | null; why: "basis" | "step"; days: number } | null;
  /** With `mark`: the day of the newest large step nothing explains; the closes before it are kept, not confirmed. */
  unsure: string | null;
};

/**
 * `rows`: one listing's closes on today's share basis, oldest first (splitAdjusted, bad runs out). `splits`: its stored
 * split factors by day. `second`: the other source's closes on the same basis (null when there is none: then only a step
 * the size of a stored split cuts, because a large move with nothing to compare it with may be real). `mark`: a large
 * step no stored split explains is named in `unsure` instead of cutting (a page that lists what the store holds).
 */
export function trustedCloses(rows: readonly TrustedDay[], splits: ReadonlyMap<string, readonly number[]>, second: ReadonlyMap<string, number> | null, opts: { mark?: boolean } = {}): Trusted {
  const days = rows.map((r) => r.day);
  const c = repairSplits(days, rows.map((r) => r.close), splits, "marketstack split_factor", second).c;
  const other = (i: number) => { const y = second?.get(days[i]); return y != null && y > 0 ? y : null; };
  const wrong: Trusted["wrong"] = [];
  const keep: number[] = [];
  const shared: number[] = [];
  for (let i = 0; i < days.length; i++) {
    const y = other(i);
    if (y != null) shared.push(i);
    if (y != null && Math.abs(c[i] / y - 1) > TRUST_AGREE) wrong.push({ day: days[i], close: c[i], other: y });
    else keep.push(i);
  }
  const at = (list: readonly number[]) => list.map((i) => ({ day: days[i], close: c[i] }));
  const hasOther = second != null && second.size > 0;
  const first = shared.length ? shared[0] : days.length; // the first day both hold
  if (hasOther) {
    const r = shared.slice(0, JOIN_SESSIONS).map((i) => c[i] / other(i)!).sort((a, b) => a - b);
    if (r.length < JOIN_MIN || Math.abs(r[r.length >> 1] - 1) > TRUST_AGREE) {
      const left = keep.filter((i) => i >= first);
      const gone = keep.length - left.length;
      return { rows: at(left), wrong, cut: gone ? { from: left.length ? days[left[0]] : null, why: "basis", days: gone } : null, unsure: null };
    }
  }
  let from = 0;
  let unsure: string | null = null;
  for (let k = 1; k < keep.length; k++) {
    const i = keep[k], p = keep[k - 1];
    if (hasOther && p >= first) break; // both sources hold it from here on
    const x = c[i] / c[p], R = Math.max(x, 1 / x);
    let split = false;
    for (let j = Math.max(0, i - REPAIR_WINDOW); j <= Math.min(days.length - 1, i + REPAIR_WINDOW) && !split; j++)
      for (const f of splits.get(days[j]) ?? []) { const F = Math.max(f, 1 / f); if (F >= SPLIT_STEP && Math.abs(R / F - 1) <= REPAIR_MATCH) split = true; }
    if (split || (hasOther && !opts.mark && R >= REPAIR_MOVE)) { from = k; unsure = null; }
    else if (R >= REPAIR_MOVE) unsure = days[i];
  }
  return { rows: at(keep.slice(from)), wrong, cut: from ? { from: days[keep[from]], why: "step", days: from } : null, unsure: opts.mark ? unsure : null };
}

/** The stored split factors by day, as repairSplits and trustedCloses read them. */
export function splitsOf(bars: ReadonlyArray<{ day: string; splitFactor: number }>): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const b of bars) if (b.splitFactor !== 1 && b.splitFactor > 0) out.set(b.day, [...(out.get(b.day) ?? []), b.splitFactor]);
  return out;
}

/** Why a chart leaves older stored closes out, in words (empty when none was left out). */
export function cutText(cut: Trusted["cut"], source: string): string {
  if (!cut) return "";
  const n = `${cut.days.toLocaleString("en-US")} older close${cut.days === 1 ? "" : "s"} from ${source} left out`;
  if (cut.why === "basis") return `${n}: they do not agree with the other source where the two meet`;
  return `${n}${cut.from ? `, before ${cut.from}` : ""}: a price step there is explained by no stored split`;
}

// Closes copied into another store (the Screener's packs). From 2026-02-25 Marketstack's history answers carried other
// listings' rows under some US tickers (RTX, FTAI, WEX, AMX), on some days and not on others; none of 8,575 daily rows
// read since 2026-12-11 did. A close from that stretch is copied only when a third store holds the same price that day.
export const MIXED_FROM = "2026-02-25";
export const MIXED_TO = "2026-12-10";
/** A copied close between two of the pack's own days may stand this far outside them, no further. */
export const GAP_OUTSIDE = 0.05;

/**
 * The days of `add` that may be copied into a pack: every day judged, not the middle one alone. `own`: the pack's own
 * closes. `third`: another store's closes (closes_daily), where it holds the day.
 */
export function mayCopy(own: ReadonlyMap<string, number>, ms: readonly TrustedDay[], third: ReadonlyMap<string, number> | null): Set<string> {
  const ok = new Set<string>();
  const days = [...own.keys()].sort();
  if (!days.length) return ok;
  const t = trustedCloses(ms, new Map(), own);
  let k = 0;
  for (const r of t.rows) {
    if (own.has(r.day)) continue;
    const x = third?.get(r.day);
    if (x != null && x > 0) { if (Math.abs(r.close / x - 1) <= TRUST_AGREE) ok.add(r.day); continue; }
    if (r.day >= MIXED_FROM && r.day <= MIXED_TO) continue;
    while (k < days.length && days[k] < r.day) k++;
    if (k > 0 && k < days.length) {
      const a = own.get(days[k - 1])!, b = own.get(days[k])!;
      if (r.close < Math.min(a, b) * (1 - GAP_OUTSIDE) || r.close > Math.max(a, b) * (1 + GAP_OUTSIDE)) continue;
    }
    ok.add(r.day);
  }
  return ok;
}
