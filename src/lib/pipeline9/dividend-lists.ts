// pipeline9: two faults in the payment list the Dividends tab is worked from (Yahoo's), found on stored rows of
// 2026-12-21. Pure.
//   repeats   one payment listed on two sessions in a row with the same amount (BAP 8.803 on 2020-04-08 and 04-09, AU
//             0.19 on 2024-03-13 and 03-14): counted once (amendment 2026-12-21-pipeline9-holes-and-repeats, rule B).
//   missing   a payment of the last twelve months that Marketstack's stored list holds and Yahoo's lacks (SCCO
//             2026-11-03, HMC 2026-03-30 and 09-30). Named on the row, never added to a figure: Marketstack's
//             dividends are shown nowhere until their own comparison passes.
import { previousSession } from "../nyse-calendar.ts";

type Event = { day: string; amount: number };
const DAY_MS = 86_400_000;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS;
/** A payer whose usual gap is this or less pays weekly: two payments close together are two payments. */
const SHORT_GAP = 10;

/** The list with a payment repeated on the next session counted once, on the later day. `events` in any order. */
export function oncePerPayment<T extends Event>(events: readonly T[]): T[] {
  const ev = [...events].sort((a, b) => (a.day < b.day ? -1 : 1));
  if (ev.length < 2) return ev;
  const repeat = ev.map((e, i) => i + 1 < ev.length && e.amount > 0 && Math.abs(ev[i + 1].amount / e.amount - 1) < 1e-9 && e.day < ev[i + 1].day && previousSession(ev[i + 1].day) === e.day);
  if (!repeat.includes(true)) return ev;
  const gaps = ev.slice(1).map((e, i) => daysApart(ev[i].day, e.day)).filter((_, i) => !repeat[i]).sort((a, b) => a - b);
  if (gaps.length && gaps[gaps.length >> 1] <= SHORT_GAP) return ev;
  return ev.filter((_, i) => !repeat[i]);
}

/** Ex-days within this of each other are one payment: the two lists can date one a few days apart. */
export const SAME_PAYMENT_DAYS = 10;
/** Two of Marketstack's own ex-days this close are one payment (SCCO 2026-05-12 and 05-13, both 1). */
const THEIR_REPEAT_DAYS = 4;
/** Marketstack ex-days in the year to `asOf` with no payment of ours within SAME_PAYMENT_DAYS, oldest first. */
export function missingPayments(ours: readonly Event[], theirs: readonly string[], asOf: string): string[] {
  const from = new Date(Date.parse(`${asOf}T00:00:00Z`) - 365 * DAY_MS).toISOString().slice(0, 10);
  const out: string[] = [];
  for (const d of [...new Set(theirs)].sort()) {
    if (d <= from || d > asOf) continue;
    if (ours.some((e) => daysApart(e.day, d) <= SAME_PAYMENT_DAYS)) continue;
    if (out.length && daysApart(out[out.length - 1], d) <= THEIR_REPEAT_DAYS) out[out.length - 1] = d;
    else out.push(d);
  }
  return out;
}
