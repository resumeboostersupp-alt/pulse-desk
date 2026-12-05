// How fresh a price should be, by market and by the hour, and how long a quote may be kept (owner 2026-12-05: "the
// most accurate and timely prices"). Pure: pages, server readers, the daily health check and tests share it.
// The stock session is the NYSE calendar's (src/lib/nyse-calendar.ts), holidays and half days included.
//
// Trading hours used here (New York time):
// - stocks and funds: the regular NYSE session, 9:30 to 16:00 (13:00 on a half day);
// - coins: always;
// - currencies: Sunday 17:00 to Friday 17:00;
// - futures, world stock indexes and Treasury yields: Sunday 18:00 to Friday 17:00, less the daily 17:00 to 18:00
//   break. World indexes and yields are read the same way because their prints arrive in that window; a quiet
//   index on its own exchange's holiday reads "late" rather than being silently passed.
import { closeMinuteOf, isMarketOpen, lastClosedSession, newYorkNow } from "./nyse-calendar.ts";

export type PriceKind = "equity" | "crypto" | "fx" | "futures";
export type Freshness = "live" | "recent" | "late" | "closed" | "unknown";

/** The longest gap between prints that still counts as on time while the market trades, by kind (ms). */
export const ON_TIME_MS: Record<PriceKind, number> = {
  // Yahoo's US stock prices are real time; a quote 20 minutes old in the session is a feed problem or a halt.
  equity: 20 * 60_000,
  crypto: 10 * 60_000,
  fx: 15 * 60_000,
  // Yahoo's futures and many world index prints are delayed 10 to 20 minutes by the exchanges.
  futures: 30 * 60_000,
};
/** A print this new is called live. */
export const LIVE_MS = 2 * 60_000;

const weekdayNY = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** Whether the market for this kind is trading at this moment. */
export function tradingNow(kind: PriceKind, ms: number): boolean {
  if (kind === "crypto") return true;
  if (kind === "equity") return isMarketOpen(ms);
  const { day, minute } = newYorkNow(ms);
  const wd = weekdayNY(day);
  if (kind === "fx") return (wd >= 1 && wd <= 4) || (wd === 5 && minute < 17 * 60) || (wd === 0 && minute >= 17 * 60);
  // futures
  if (wd === 6) return false;
  if (wd === 0) return minute >= 18 * 60;
  if (wd === 5) return minute < 17 * 60;
  return minute < 17 * 60 || minute >= 18 * 60;
}

/** The newest moment (ms) a market of this kind last stopped trading, at or before `ms`; `ms` itself while trading. */
export function lastTradingMoment(kind: PriceKind, ms: number): number {
  if (tradingNow(kind, ms)) return ms;
  if (kind === "equity") {
    // The close of the newest session that has closed (settle 0).
    const day = lastClosedSession(ms, 0);
    const close = closeMinuteOf(day) ?? 16 * 60;
    return nyMoment(day, close);
  }
  // Step back a quarter hour at a time to the last trading minute (at most four days back).
  let t = Math.floor(ms / 900_000) * 900_000;
  for (let i = 0; i < 4 * 96 && !tradingNow(kind, t - 1); i++) t -= 900_000;
  return t;
}

/** The ms of a New York wall-clock minute on a day (daylight saving included). */
export function nyMoment(day: string, minute: number): number {
  const guess = Date.parse(`${day}T00:00:00Z`) + minute * 60_000 + 5 * 3600_000;
  for (const offsetH of [5, 4]) {
    const t = Date.parse(`${day}T00:00:00Z`) + minute * 60_000 + offsetH * 3600_000;
    const n = newYorkNow(t);
    if (n.day === day && n.minute === minute) return t;
  }
  return guess;
}

export type PriceAge = { state: Freshness; ageMs: number | null; text: string };

/** "5 minutes", "3 hours", "2 days". */
export function spanText(ms: number): string {
  if (!(ms >= 60_000)) return "under a minute";
  const m = Math.round(ms / 60_000);
  if (m < 90) return `${m} minute${m === 1 ? "" : "s"}`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hours`;
  return `${Math.round(h / 24)} days`;
}

/**
 * How fresh a price is, in plain English. `asOf` is the source's own trade time (ms), never the time of the read.
 * - live: under two minutes old;
 * - recent: inside the kind's on-time gap while it trades;
 * - closed: the market is shut and the print is from its last trading stretch;
 * - late: older than it should be (shown with a stale badge);
 * - unknown: the source gave no time.
 */
export function priceAge(asOf: number | null | undefined, kind: PriceKind, now: number): PriceAge {
  if (asOf == null || !Number.isFinite(asOf) || asOf <= 0) return { state: "unknown", ageMs: null, text: "The source gave no trade time." };
  const age = Math.max(0, now - asOf);
  if (age <= LIVE_MS) return { state: "live", ageMs: age, text: "Live." };
  const limit = ON_TIME_MS[kind];
  if (tradingNow(kind, now)) {
    return age <= limit
      ? { state: "recent", ageMs: age, text: `Last trade ${spanText(age)} ago.` }
      : { state: "late", ageMs: age, text: `Last trade ${spanText(age)} ago, later than the ${spanText(limit)} expected while the market is open.` };
  }
  const stopped = lastTradingMoment(kind, now);
  return asOf >= stopped - limit
    ? { state: "closed", ageMs: age, text: `Market closed; this is the last trade before it shut (${spanText(age)} ago).` }
    : { state: "late", ageMs: age, text: `Last trade ${spanText(age)} ago, before the market's last trading stretch ended.` };
}

/** How long a quote may be kept and shared: one minute while its market trades, ten minutes while it is shut. */
export function quoteKeepMs(kind: PriceKind, now: number): number {
  return tradingNow(kind, now) ? 60_000 : 10 * 60_000;
}

/** Keep length for something priced off the stock session (an option chain, a stock's quote): `open` in the session, `shut` otherwise. */
export function sessionKeepMs(now: number, open: number, shut: number): number {
  return isMarketOpen(now) ? open : shut;
}

const NY_CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const NY_STAMP = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "3:42 PM ET" for a time today in New York, "Dec 4, 3:42 PM ET" otherwise; "–" for no time. */
export function nyTime(ms: number | null | undefined, now: number = Date.now()): string {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return "–";
  const sameDay = newYorkNow(ms).day === newYorkNow(now).day;
  return `${(sameDay ? NY_CLOCK : NY_STAMP).format(new Date(ms))} ET`;
}
