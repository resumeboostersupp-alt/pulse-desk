// audit13 item 2 (formulas, section B): the ticker header's figures recomputed two ways from the same stored daily
// closes, for named stocks: by the header's own function (ticker-header.ts headerFigures, what the page runs on the
// bars it is given) and by plain SQL arithmetic written apart from it (header-recompute.server.ts). Any figure the two
// give differently is a formula mismatch, named with both values. Pure; store reads only in the server half.
//
// Scope, honestly: closes_daily holds a close and a volume per session, no high or low, so the day range is not
// recomputed here and the 52-week high and low are the highest and lowest CLOSE (the header uses the bars' highs and
// lows when the bars carry them). The figures compared: price (the newest close), the previous close, the day's
// change, the 52-week high and low of closes and where the price sits in that range, the newest volume, the 30-session
// average volume before it, and the change since the last close of the previous calendar year.
import { headerFigures, type HeaderBar } from "../ticker-header.ts";

export type StoredClose = { day: string; c: number; v: number | null };
export type SqlFigures = { day: string | null; price: number | null; prev: number | null; yearHigh: number | null; yearLow: number | null; yearBars: number; volume: number | null; avg30: number | null; ytdBase: number | null };
export type FigureCheck = { figure: string; page: number | string | null; recomputed: number | string | null; same: boolean };
export type HeaderCheck = { symbol: string; day: string | null; sessions: number; checks: FigureCheck[]; mismatches: number };

const fin = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Two figures agree to a part in a billion, or both are missing. */
export function sameFigure(a: number | string | null | undefined, b: number | string | null | undefined): boolean {
  if (a == null || b == null) return a == null && b == null;
  if (typeof a === "string" || typeof b === "string") return a === b;
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

/** The header's bars from stored closes, oldest first, stamped at noon UTC of their session. */
export function barsOf(rows: readonly StoredClose[]): HeaderBar[] {
  return [...rows].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)).map((r): HeaderBar => (fin(r.v) ? { t: Date.parse(`${r.day}T12:00:00Z`), c: r.c, v: r.v } : { t: Date.parse(`${r.day}T12:00:00Z`), c: r.c }));
}

/** Compares headerFigures on the stored bars with the SQL figures. Pure. */
export function compareHeader(symbol: string, rows: readonly StoredClose[], q: SqlFigures): HeaderCheck {
  const f = headerFigures(barsOf(rows));
  const yearPos = fin(q.price) && fin(q.yearHigh) && fin(q.yearLow) && q.yearHigh > q.yearLow ? (q.price - q.yearLow) / (q.yearHigh - q.yearLow) : null;
  const pairs: Array<[string, number | string | null, number | string | null]> = [
    ["session", f.day, q.day],
    ["price (newest close)", f.price, q.price],
    ["previous close", f.prevClose, q.prev],
    ["day change", f.dayChange, fin(q.price) && fin(q.prev) && q.prev > 0 ? q.price / q.prev - 1 : null],
    ["52-week high (closes)", f.yearHigh, q.yearHigh],
    ["52-week low (closes)", f.yearLow, q.yearLow],
    ["place in the 52-week range", f.yearRange, yearPos],
    ["sessions in the 52 weeks", f.yearBars, q.yearBars],
    ["volume", f.volume, q.volume],
    ["30-session average volume", f.avgVolume30, q.avg30],
    ["change this calendar year", f.ytd, fin(q.price) && fin(q.ytdBase) && q.ytdBase > 0 ? q.price / q.ytdBase - 1 : null],
  ];
  const checks = pairs.map(([figure, page, recomputed]) => ({ figure, page, recomputed, same: sameFigure(page, recomputed) }));
  return { symbol, day: q.day, sessions: rows.length, checks, mismatches: checks.filter((c) => !c.same).length };
}
