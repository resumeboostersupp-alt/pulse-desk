// tabs23 (every tab, next round): pure helpers for this round's decision aids. Tested in tabs23.test.ts.
import { previousSession } from "./nyse-calendar.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;

/**
 * Dividends: the last session to buy and still be paid the next (estimated) dividend. A share bought on the ex-day or
 * later does not carry it, so the buyer must own it by the close of the session before. On an estimated ex-day that is
 * not a session (a weekend or holiday), the payer's real ex-day is likely the next session, and the buy-by day is the
 * last session before the estimate. Null with no estimate, or when the estimate is not after today (a late payment).
 */
export function buyByDay(nextEst: string | null | undefined, today: string): { day: string; words: string } | null {
  if (!nextEst || !/^\d{4}-\d{2}-\d{2}$/.test(nextEst) || nextEst <= today) return null;
  const before = previousSession(nextEst);
  if (before < today) return null;
  return { day: before, words: before === today ? "buy by today's close" : `buy by ${short(before)}` };
}
