// pipeline9: two faults in the payment list the Dividends tab is worked from (Yahoo's), found on stored rows of
// 2026-12-21. Pure.
//   repeats   one payment listed on two sessions in a row with the same amount (BAP 8.803 on 2020-04-08 and 04-09, AU
//             0.19 on 2024-03-13 and 03-14): counted once (amendment 2026-12-21-pipeline9-holes-and-repeats, rule B).
//   missing   a payment of the last twelve months that Marketstack's stored list holds and Yahoo's lacks (SCCO
//             2026-11-03, HMC 2026-03-30 and 09-30), when it is the payer's own (pipeline10 b). Named on the row, never added to a figure: Marketstack's
//             dividends are shown nowhere until their own comparison passes.
import { previousSession } from "../nyse-calendar.ts";

type Event = { day: string; amount: number };
const DAY_MS = 86_400_000;
const daysApart = (a: string, b: string) => Math.abs(Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS;
/** A payer whose usual gap is this or less pays weekly: two payments close together are two payments. */
const SHORT_GAP = 10;

const yearBefore = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 365 * DAY_MS).toISOString().slice(0, 10);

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
/** Marketstack payments in the year to `asOf` with no payment of ours within SAME_PAYMENT_DAYS, oldest first. */
export function unmatchedPayments(ours: readonly Event[], theirs: readonly Event[], asOf: string): Event[] {
  const from = yearBefore(asOf);
  const out: Event[] = [];
  for (const e of [...theirs].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    if (e.day <= from || e.day > asOf) continue;
    if (ours.some((o) => daysApart(o.day, e.day) <= SAME_PAYMENT_DAYS)) continue;
    if (out.length && daysApart(out[out.length - 1].day, e.day) <= THEIR_REPEAT_DAYS) out[out.length - 1] = e;
    else out.push(e);
  }
  return out;
}

// pipeline10 b: on 2026-12-21 the plain list above flagged 206 of 2,096 payers, many of them for a preferred share's
// dividend filed under the common ticker (F 0.41 beside 0.15) or a spin-off (HON 110.51). A payment is now named only
// when its amount and its ex-day both fit the payer's own; a list that is short as a whole is said to be so instead.
/** Within this share of one of the payer's own regular payments of the last two years. */
export const AMOUNT_FITS = 0.25;
/** An ex-day within this share of a usual gap of where a payment is due. */
export const DAY_FITS = 0.35;

/**
 * How far, in usual gaps, a payment on `day` is from where one is due in the regular payments (`regular` ascending,
 * `gap` days apart as a rule); null when it fills no space in them or is over DAY_FITS off.
 */
export function offRhythm(regular: readonly string[], gap: number | null, day: string): number | null {
  if (!(gap != null && gap > 0)) return null;
  const before = regular.filter((d) => d < day).pop();
  if (!before) return null;
  const after = regular.find((d) => d > day);
  const steps = after ? Math.round(daysApart(before, after) / gap) : Infinity;
  if (steps < 2) return null;
  const at = daysApart(before, day) / (after ? daysApart(before, after) / steps : gap);
  const slot = Math.round(at);
  return slot >= 1 && slot < steps && Math.abs(at - slot) <= DAY_FITS ? Math.abs(at - slot) : null;
}

export type Missing = { days: string[]; /** Set when the list as a whole is short: how many payments of the year it has, and how many the two lists hold together. */ short?: { ours: number; both: number } };
/** The payments of the year to `asOf` that our list lacks and that are the payer's own; null when there are none. `rhythm`: dividends.ts's. */
export function missingPayments(ours: readonly Event[], theirs: readonly Event[], asOf: string, rhythm: { gap: number | null; payments: ReadonlyArray<{ day: string; amount: number; special: boolean }> }): Missing | null {
  const un = unmatchedPayments(ours, theirs, asOf);
  if (!un.length) return null;
  const from = yearBefore(asOf);
  const have = ours.filter((e) => e.day > from && e.day <= asOf).length;
  const usual = rhythm.gap != null && rhythm.gap > 0 ? 365 / rhythm.gap : null;
  if (have < (have + un.length) / 2 && (have === 0 || (usual != null && have < 0.6 * usual))) return { days: un.map((e) => e.day), short: { ours: have, both: have + un.length } };
  const twoYears = yearBefore(from);
  const regular = rhythm.payments.filter((x) => !x.special);
  const recent = regular.filter((e) => e.day > twoYears && e.day <= asOf && e.amount > 0);
  const out: Array<{ day: string; off: number }> = [];
  for (const e of un) {
    const off = recent.some((o) => Math.abs(e.amount / o.amount - 1) <= AMOUNT_FITS) ? offRhythm(regular.map((x) => x.day), rhythm.gap, e.day) : null;
    if (off == null) continue;
    // Two of theirs for one due day (GFL 2026-01-13 and 01-31): the nearer to it.
    const last = out[out.length - 1];
    if (last && daysApart(last.day, e.day) < rhythm.gap! / 2) {
      if (off < last.off) out[out.length - 1] = { day: e.day, off };
    } else out.push({ day: e.day, off });
  }
  return out.length ? { days: out.map((x) => x.day) } : null;
}
