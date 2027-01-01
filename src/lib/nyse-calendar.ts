// The New York Stock Exchange calendar, in one place. Pure arithmetic from the published rules: no network and no
// clock (every function that needs "now" is handed it as milliseconds).
//
// This module replaces two that were written separately in the 2026-12 audit: nyse-session.ts (a hand-typed
// 2026-2028 holiday list, New York close times) and this file (rule-based holidays, but a fixed 21:00 UTC close,
// which is 17:00 in New York in summer). It keeps the rules of one and the New York clock of the other. Everything
// that asks "has today's session closed?", "is the market open?" or "is this day a session?" asks here.
//
// Full-day holidays: New Year's Day, Martin Luther King Jr. Day (third Monday of January), Washington's Birthday
// (third Monday of February), Good Friday, Memorial Day (last Monday of May), Juneteenth (from 2022), Independence
// Day, Labor Day (first Monday of September), Thanksgiving (fourth Thursday of November) and Christmas. A holiday on
// a Sunday is kept on the Monday after; on a Saturday, on the Friday before, except New Year's Day (the exchange does
// not close on the last Friday of the old year).
//
// Early closes (1 p.m. New York time) are sessions: the day after Thanksgiving; Christmas Eve when it is a weekday
// session; and July 3 when it is a weekday session and the Fourth is a weekday too.
//
// Special closures (a national day of mourning, a storm) cannot be known in advance. They are listed in SPECIAL_CLOSURES,
// and isSession, nextSession, previousSession and sessionsBetween do NOT know them: open tests were registered on that
// count, so changing it would change their rows (audit35). Code that looks up a close beside a past day asks traded,
// tradedBefore and tradedAfter instead.

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const dow = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** Minutes after New York midnight. */
export const OPEN_MINUTE = 9 * 60 + 30;
export const CLOSE_MINUTE = 16 * 60;
export const HALF_DAY_CLOSE_MINUTE = 13 * 60;

export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The nth weekday (0 Sunday .. 6 Saturday) of a month; n = -1 for the last. */
function nthWeekday(y: number, m: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = dow(y, m, 1);
    return ymd(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = dow(y, m, lastDay);
  return ymd(y, m, lastDay - ((last - weekday + 7) % 7));
}

/** Easter Sunday (Gregorian, anonymous algorithm). */
function easter(y: number): { m: number; d: number } {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return { m: month, d: day };
}

/** A fixed-date holiday moved to the weekday it is kept on; null when it is not kept that year (New Year's on a Saturday). */
function observed(y: number, m: number, d: number, newYear = false): string | null {
  const w = dow(y, m, d);
  const t = Date.UTC(y, m - 1, d);
  if (w === 6) return newYear ? null : new Date(t - DAY_MS).toISOString().slice(0, 10);
  if (w === 0) return new Date(t + DAY_MS).toISOString().slice(0, 10);
  return ymd(y, m, d);
}

const holidayCache = new Map<number, Set<string>>();

/** Every full-day closure in a calendar year, as YYYY-MM-DD. */
export function nyseHolidays(y: number): Set<string> {
  const hit = holidayCache.get(y);
  if (hit) return hit;
  const e = easter(y);
  const goodFriday = new Date(Date.UTC(y, e.m - 1, e.d) - 2 * DAY_MS).toISOString().slice(0, 10);
  const days = [
    observed(y, 1, 1, true),
    nthWeekday(y, 1, 1, 3),
    nthWeekday(y, 2, 1, 3),
    goodFriday,
    nthWeekday(y, 5, 1, -1),
    y >= 2022 ? observed(y, 6, 19) : null,
    observed(y, 7, 4),
    nthWeekday(y, 9, 1, 1),
    nthWeekday(y, 11, 4, 4),
    observed(y, 12, 25),
  ].filter((x): x is string => x != null);
  const set = new Set(days);
  holidayCache.set(y, set);
  return set;
}

/** Whether the exchange holds a session on this date (YYYY-MM-DD). */
export function isSession(day: string): boolean {
  const t = Date.parse(`${day}T12:00:00Z`);
  if (!Number.isFinite(t)) return false;
  const w = new Date(t).getUTCDay();
  if (w === 0 || w === 6) return false;
  return !nyseHolidays(Number(day.slice(0, 4))).has(day);
}

const halfDayCache = new Map<number, Set<string>>();

/** Every early close (1 p.m. New York time) in a calendar year, by rule. */
export function nyseHalfDays(y: number): Set<string> {
  const hit = halfDayCache.get(y);
  if (hit) return hit;
  const out = new Set<string>();
  // The day after Thanksgiving.
  out.add(addDays(nthWeekday(y, 11, 4, 4), 1));
  // Christmas Eve, when it is a weekday session (on a Friday it is the observed Christmas holiday instead).
  const eve = ymd(y, 12, 24);
  if (isSession(eve)) out.add(eve);
  // July 3, when it is a weekday session and the Fourth is a weekday too.
  const third = ymd(y, 7, 3);
  const fourth = dow(y, 7, 4);
  if (isSession(third) && fourth !== 0 && fourth !== 6) out.add(third);
  halfDayCache.set(y, out);
  return out;
}

/** Whether the session on this date closes early, at 1 p.m. New York time. */
export const isHalfDay = (day: string): boolean => isSession(day) && nyseHalfDays(Number(day.slice(0, 4))).has(day);

const yearsSet = (of: (y: number) => Set<string>, from: number, to: number): ReadonlySet<string> => {
  const all = new Set<string>();
  for (let y = from; y <= to; y++) for (const d of of(y)) all.add(d);
  return all;
};

/** Full-day closures 2000 to 2100 from the rules above, for callers that look days up with `.has`. */
export const NYSE_HOLIDAYS: ReadonlySet<string> = yearsSet(nyseHolidays, 2000, 2100);
/** Early closes 2000 to 2100 from the rules above. */
export const NYSE_HALF_DAYS: ReadonlySet<string> = yearsSet(nyseHalfDays, 2000, 2100);

/** The minute of the New York day the session on `day` closes at, or null when there is no session. */
export const closeMinuteOf = (day: string): number | null => (!isSession(day) ? null : isHalfDay(day) ? HALF_DAY_CLOSE_MINUTE : CLOSE_MINUTE);

/** The session after this date (not counting the date itself). */
export function nextSession(day: string): string {
  let d = addDays(day, 1);
  for (let i = 0; i < 15 && !isSession(d); i++) d = addDays(d, 1);
  return d;
}

/** The session before this date (not counting the date itself). */
export function previousSession(day: string): string {
  let d = addDays(day, -1);
  for (let i = 0; i < 15 && !isSession(d); i++) d = addDays(d, -1);
  return d;
}

/** Weekdays the exchange stayed shut outside its own yearly rules. Type a new one in the same day: two records grade on the next real session by it (audit37/due-day.ts). Days before 2026 are out of reach of every record that started since. */
export const SPECIAL_CLOSURES: ReadonlySet<string> = new Set(["2001-09-11", "2001-09-12", "2001-09-13", "2001-09-14", "2004-06-11", "2007-01-02", "2012-10-29", "2012-10-30", "2018-12-05", "2025-01-09"]);
/** Whether the exchange really traded on this date: a session by the rules, and no special closure. */
export const traded = (day: string): boolean => isSession(day) && !SPECIAL_CLOSURES.has(day);
const past = (step: (day: string) => string) => (day: string): string => {
  let d = step(day);
  while (SPECIAL_CLOSURES.has(d)) d = step(d);
  return d;
};
/** The last day before this one on which the exchange really traded. */
export const tradedBefore = past(previousSession);
/** The first day after this one on which the exchange really traded. */
export const tradedAfter = past(nextSession);

/** Sessions strictly after `from` and up to and including `to`. 0 when `to` is not after `from`. */
export function sessionsBetween(from: string, to: string): number {
  if (!(to > from)) return 0;
  let n = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (isSession(d)) n++;
  return n;
}

/** The last session on or before `day`. */
export function sessionOnOrBefore(day: string): string {
  let d = day;
  for (let i = 0; i < 15 && !isSession(d); i++) d = addDays(d, -1);
  return d;
}

const NY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** The New York calendar day and minute of the day for a moment, daylight saving included. */
export function newYorkNow(ms: number): { day: string; minute: number } {
  const parts: Record<string, string> = {};
  for (const part of NY.formatToParts(new Date(ms))) parts[part.type] = part.value;
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minute: (Number(parts.hour) % 24) * 60 + Number(parts.minute) };
}

/**
 * The moment (ms) a session's regular trading closes: 16:00 New York time, 13:00 on a half day, daylight saving
 * included. Null for a day with no session (dataaudit5 D4).
 */
export function sessionCloseMs(day: string): number | null {
  const minute = closeMinuteOf(day);
  if (minute == null) return null;
  for (const offsetHours of [5, 4]) {
    const t = Date.parse(`${day}T00:00:00Z`) + (minute + offsetHours * 60) * 60_000;
    const ny = newYorkNow(t);
    if (ny.day === day && ny.minute === minute) return t;
  }
  return null;
}

/** Whether the regular session (9:30 to 16:00, or 13:00 on a half day) is under way at this moment. */
export function isMarketOpen(ms: number): boolean {
  const { day, minute } = newYorkNow(ms);
  const close = closeMinuteOf(day);
  return close != null && minute >= OPEN_MINUTE && minute < close;
}

/**
 * The newest session whose close (New York time, half days included) has passed by at least `settleMinutes` at
 * this moment. Daily bars for that session are final; anything after it is unfinished or does not exist yet.
 */
export function lastClosedSession(ms: number, settleMinutes = 15): string {
  const { day, minute } = newYorkNow(ms);
  const close = closeMinuteOf(day);
  if (close != null && minute >= close + settleMinutes) return day;
  return previousSession(day);
}

/** Whether the session on `day` has closed (plus `settleMinutes`) by this moment. */
export const hasClosed = (day: string, ms: number, settleMinutes = 15): boolean => day <= lastClosedSession(ms, settleMinutes);

/** The last session of the calendar month that holds `day`. */
export function lastSessionOfMonth(day: string): string {
  const [y, m] = day.slice(0, 7).split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return sessionOnOrBefore(lastDay);
}

/** Weekdays (Monday to Friday) from `from` to `to`, not counting `from`: 0 when `to` is not later. */
export function weekdaysBetween(from: number, to: number): number {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return 0;
  let n = 0;
  let t = Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth(), new Date(from).getUTCDate()) + DAY_MS;
  for (; t <= to && n < 10_000; t += DAY_MS) {
    const w = new Date(t).getUTCDay();
    if (w !== 0 && w !== 6) n++;
  }
  return n;
}
