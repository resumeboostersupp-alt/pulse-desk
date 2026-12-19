// Which markets are open at a moment, and how much open time lies between two moments (rt2, from ops1's findings,
// 2026-12-19: "add a market-hours calendar ... so a closed market is never amber or red"). Pure; New York time,
// daylight saving included (nyse-calendar.ts newYorkNow).
//
//   us-equity  the NYSE regular session (9:30 to 16:00, 13:00 on a half day; holidays shut)
//   cme        CME Globex futures: Sunday 18:00 to Friday 17:00 New York, with the daily 17:00 to 18:00 pause; NYSE
//              full holidays are taken as shut (CME trades shortened hours on some of them: shut is the side that never
//              calls a figure late when it may not be)
//   fx         Sunday 17:00 to Friday 17:00 New York; 25 December and 1 January shut
//   crypto     always open
import { isMarketOpen, newYorkNow, NYSE_HOLIDAYS } from "./nyse-calendar.ts";

export type Market = "us-equity" | "cme" | "fx" | "crypto";

const MIN = 60_000;
/** Weekday of a New York calendar day (0 Sunday). */
const dow = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

export function marketOpen(market: Market, ms: number): boolean {
  if (market === "crypto") return true;
  if (market === "us-equity") return isMarketOpen(ms);
  const { day, minute } = newYorkNow(ms);
  const d = dow(day);
  if (market === "fx") {
    if (day.endsWith("-12-25") || day.endsWith("-01-01")) return false;
    if (d === 6) return false;
    if (d === 0) return minute >= 17 * 60;
    if (d === 5) return minute < 17 * 60;
    return true;
  }
  // cme
  if (NYSE_HOLIDAYS.has(day)) return false;
  if (d === 6) return false;
  if (d === 0) return minute >= 18 * 60;
  if (d === 5) return minute < 17 * 60;
  return minute < 17 * 60 || minute >= 18 * 60;
}

/** Open milliseconds in [fromMs, toMs), counted in 5-minute steps (at most 21 days back). */
export function openMsBetween(market: Market, fromMs: number, toMs: number): number {
  if (!(toMs > fromMs)) return 0;
  if (market === "crypto") return toMs - fromMs;
  const STEP = 5 * MIN;
  const start = Math.max(fromMs, toMs - 21 * 86400_000);
  let open = 0;
  for (let t = start; t < toMs; t += STEP) if (marketOpen(market, t)) open += Math.min(STEP, toMs - t);
  return open;
}
