// The Toronto Stock Exchange calendar, for the board's Toronto listings (".TO", src/lib/market-lists.ts CANADA_TSX).
// Pure arithmetic from the published rules: no network, no clock (callers hand in "now" as milliseconds).
//
// Hours: 9:30 to 16:00 Toronto time, which is New York time all year (both follow Eastern time and the same daylight
// saving dates), so the New York clock from nyse-calendar.ts is used.
//
// Full-day holidays (TMX's published list): New Year's Day, Family Day (third Monday of February), Good Friday,
// Victoria Day (the Monday on or before May 24), Canada Day, the Civic Holiday (first Monday of August), Labour Day
// (first Monday of September), Thanksgiving (second Monday of October), Christmas Day and Boxing Day. A holiday on a
// weekend is kept on the next weekday(s): Christmas on a Saturday closes Monday the 27th and (Boxing Day) Tuesday the
// 28th. Early closes: 1 p.m. on December 24 and December 31 when they are sessions. Where an early close was not
// certain the EARLIER close is used: that can only call a quiet print "closed", never call a fresh one "late".
import { addDays, newYorkNow, OPEN_MINUTE, CLOSE_MINUTE, HALF_DAY_CLOSE_MINUTE } from "./nyse-calendar.ts";

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const dow = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

function nthMonday(y: number, m: number, n: number): string {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return ymd(y, m, 1 + ((1 - first + 7) % 7) + (n - 1) * 7);
}

function goodFriday(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(y, month - 1, day) - 2 * DAY_MS).toISOString().slice(0, 10);
}

/** A weekend holiday moves to the first weekday not already taken. */
function keep(day: string, taken: Set<string>): string {
  let d = day;
  while (dow(d) === 0 || dow(d) === 6 || taken.has(d)) d = addDays(d, 1);
  return d;
}

/** The ms of a New York wall-clock minute on a day (daylight saving included). */
function nyMomentOf(day: string, minute: number): number {
  for (const offsetH of [5, 4]) {
    const t = Date.parse(`${day}T00:00:00Z`) + minute * 60_000 + offsetH * 3600_000;
    const n = newYorkNow(t);
    if (n.day === day && n.minute === minute) return t;
  }
  return Date.parse(`${day}T00:00:00Z`) + minute * 60_000 + 5 * 3600_000;
}

const cache = new Map<number, Set<string>>();

/** Every full-day TSX closure in a calendar year, as YYYY-MM-DD. */
export function tsxHolidays(y: number): Set<string> {
  const hit = cache.get(y);
  if (hit) return hit;
  const out = new Set<string>();
  out.add(keep(ymd(y, 1, 1), out));
  out.add(nthMonday(y, 2, 3));
  out.add(goodFriday(y));
  // Victoria Day: the Monday on or before May 24.
  const may24 = ymd(y, 5, 24);
  out.add(addDays(may24, -((dow(may24) + 6) % 7)));
  out.add(keep(ymd(y, 7, 1), out));
  out.add(nthMonday(y, 8, 1));
  out.add(nthMonday(y, 9, 1));
  out.add(nthMonday(y, 10, 2));
  // Christmas first, then Boxing Day on the next free weekday.
  out.add(keep(ymd(y, 12, 25), out));
  out.add(keep(ymd(y, 12, 26), out));
  cache.set(y, out);
  return out;
}

/** Whether the TSX holds a session on this date. */
export function isTsxSession(day: string): boolean {
  const t = Date.parse(`${day}T12:00:00Z`);
  if (!Number.isFinite(t)) return false;
  const w = new Date(t).getUTCDay();
  if (w === 0 || w === 6) return false;
  return !tsxHolidays(Number(day.slice(0, 4))).has(day);
}

/** The minute of the Toronto (= New York) day the TSX session closes, or null when there is none. */
export function tsxCloseMinute(day: string): number | null {
  if (!isTsxSession(day)) return null;
  const md = day.slice(5);
  return md === "12-24" || md === "12-31" ? HALF_DAY_CLOSE_MINUTE : CLOSE_MINUTE;
}

/** Whether the TSX regular session is under way at this moment. */
export function tsxOpen(ms: number): boolean {
  const { day, minute } = newYorkNow(ms);
  const close = tsxCloseMinute(day);
  return close != null && minute >= OPEN_MINUTE && minute < close;
}

/** The newest moment the TSX was trading, at or before `ms`: `ms` itself in a session, else the last close. */
export function tsxLastTradingMoment(ms: number): number {
  if (tsxOpen(ms)) return ms;
  const { day, minute } = newYorkNow(ms);
  const today = tsxCloseMinute(day);
  if (today != null && minute >= today) return nyMomentOf(day, today);
  let d = addDays(day, -1);
  for (let i = 0; i < 15 && tsxCloseMinute(d) == null; i++) d = addDays(d, -1);
  return nyMomentOf(d, tsxCloseMinute(d) ?? CLOSE_MINUTE);
}
