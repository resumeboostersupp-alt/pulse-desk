// tabs10 (2026-12-20; owner: "make sure the screener covers every single stock we have"): one BUY / NOT A BUY reading
// per stock, site-wide. The stored "signals1-today" view reads the nightly scan's stocks; every other US stock's reading
// is the Screener's own row (screener_rows, written by the every-stock build with the same rule: screener-every.ts
// measurePack). The lists and the Today strip take the view's reading where it has one and the Screener's row
// otherwise, never a second computation, so a stock reads the same on every tab and in the Screener. Pure; the store
// read is wide-cells.server.ts. Tested in one-reading.test.ts.
import { REASON_WORDS, verdictRank, type Reading, type VerdictCode } from "./asset-signal.ts";
import type { Board } from "../rating-words.ts";

/** One Screener row's reading: [reading, rank, verdict code, day of its close, 1 when thinly traded, the session the word is for when it is another, 1 for a fund, preferred or warrant (the older rule)]. */
export type WideReading = [Reading, number, VerdictCode, string, 0 | 1, (string | null)?, 1?];
export type WideAnswer = { rows: Record<string, WideReading>; notRead: Record<string, string>; unavailable: string | null };

/** The most symbols one page asks for at once (the widest list, All stocks under $10, holds about 2,500). */
export const WIDE_MAX = 4000;

/**
 * The Screener's spelling of a list's symbol: upper case, a class share's dot or slash as a dash (BRK.B -> BRK-B), and
 * Nasdaq's warrant, unit and right suffixes as the listing directory writes them (ABC-W -> ABC-WT, -U -> -UN, -R -> -RI).
 */
export function screenerSymbol(raw: string): string {
  const s = String(raw ?? "").trim().toUpperCase().replace(/[/. ]/g, "-");
  const m = s.match(/^([A-Z0-9]+)-(W|U|R)$/);
  if (!m) return s;
  return `${m[1]}-${m[2] === "W" ? "WT" : m[2] === "U" ? "UN" : "RI"}`;
}

/** The symbols a list still needs a reading for: not in `have`, not asked already, cleaned, at most WIDE_MAX. */
export function wideAsk(symbols: readonly string[], have: { has(s: string): boolean }, asked: { has(s: string): boolean } = new Set()): string[] {
  const out = new Set<string>();
  for (const raw of symbols) {
    const s = String(raw ?? "").trim().toUpperCase();
    // Coins, futures, currencies and indexes are never Screener rows.
    if (!s || s.length > 16 || /[=^$]/.test(s) || /-USDT?$/.test(s) || have.has(s) || asked.has(s)) continue;
    out.add(s);
    if (out.size >= WIDE_MAX) break;
  }
  return [...out];
}

/** The list cell the Signal column draws, the same shape signals-today.tsx keeps for the view's readings. */
export type ReadCell = { reading: Reading; rank: number; why: string | null; day: string; code: VerdictCode; reason: string; wordDay?: string; /** tests1: whose words the badge takes, where the row is not a common stock. */ board?: Board };

/** A Screener row as a list cell: the rank the view would give it (verdictRank), the reason words, the day it was read on. */
export function wideCell(w: WideReading): ReadCell {
  const [reading, rank, code, day, thin, wordDay, other] = w;
  return {
    reading,
    rank: Number.isFinite(rank) ? rank : verdictRank(code, reading, 0) ?? 0,
    why: `Read in the Screener from this stock's own stored closes (it is outside the nightly $1B+ scan), close of ${day}${thin ? "; thinly traded (under $1M a day), so a small order can move its price a long way" : ""}.`,
    day,
    code,
    reason: REASON_WORDS[code] ?? "",
    ...(wordDay ? { wordDay } : {}),
    ...(other ? { board: "funds" as const } : {}),
  };
}

/**
 * The view's cells with each Screener reading added for a symbol the view does not read. The view's own reading is
 * never replaced: for the nightly scan's stocks the Screener shows that same reading (screener-every.server.ts rowOf).
 */
export function mergeWide<C>(cells: ReadonlyMap<string, C>, wide: ReadonlyMap<string, WideReading>, toCell: (w: WideReading) => C): Map<string, C> {
  const out = new Map(cells);
  for (const [s, w] of wide) if (!out.has(s)) out.set(s, toCell(w));
  return out;
}
