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
// - EXCEPT cash stock indexes with a symbol in INDEX_SESSIONS (2026-12-06 fix): those are judged by their own
//   exchange's weekday session in its own time zone (lunch breaks included), so the Sydney or Amsterdam index is not
//   called late at 3 PM New York, hours after its exchange closed. Where an exchange's hours were uncertain the
//   EARLIER close is used: that can only call a quiet print "closed", never call a fresh one "late".
// - AND Toronto listings (a stock or fund whose symbol ends ".TO", 2026-12-07): the TSX session and Canadian holidays
//   (src/lib/tsx-calendar.ts), so Family Day or Canada Day does not call every Toronto price late.
// - AND the other world listings (".L", ".DE", ".SW", ".T", ".HK", ".TW", ".AX", ".NS", ".SA", 2026-12-07 assets round
//   2): their exchange's own session and holidays (src/lib/world-exchanges.ts), on time up to WORLD_ON_TIME_MS because
//   Yahoo's prints for them arrive 15 to 20 minutes late. The cash indexes of those exchanges (^FTSE, ^N225 ...) keep
//   their INDEX_SESSIONS hours and now also skip their exchange's holidays.
import { exchangeOfListing, holidayGapNote, localTime, WORLD_EXCHANGES, worldHoliday, worldLastTradingMoment, worldOpen } from "./world-exchanges.ts";
import { closeMinuteOf, isMarketOpen, lastClosedSession, newYorkNow } from "./nyse-calendar.ts";
import { tsxLastTradingMoment, tsxOpen } from "./tsx-calendar.ts";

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
/**
 * Currencies Yahoo quotes continuously while the currency market trades (the G10, then the liquid emerging ones). A pair
 * with any other currency is quoted irregularly by the source (Afghan afghani: hours apart; Albanian lek: days apart,
 * read 2026-12-07), so the daily check reports those pairs apart instead of counting them as a late feed. Pages still
 * show each quote's own age.
 */
export const LIQUID_FX: ReadonlySet<string> = new Set([
  "USD", "EUR", "JPY", "GBP", "CHF", "AUD", "NZD", "CAD", "SEK", "NOK", "DKK",
  "HKD", "SGD", "CNY", "CNH", "MXN", "ZAR", "TRY", "PLN", "HUF", "CZK", "INR", "KRW", "BRL", "ILS", "THB", "TWD", "IDR", "PHP", "MYR",
]);

/** Whether a currency pair (symbol "AFN" against the dollar, "EURGBP", "EUR/USD") has a currency outside LIQUID_FX. */
export function thinFxPair(symbol: string | null | undefined): boolean {
  const letters = (symbol ?? "").toUpperCase().replace(/[^A-Z]/g, "");
  if (!letters || letters.length % 3 !== 0) return false;
  for (let i = 0; i < letters.length; i += 3) if (!LIQUID_FX.has(letters.slice(i, i + 3))) return true;
  return false;
}

/** On-time gap for a world listing while its exchange trades: Yahoo's prints arrive 15 to 20 minutes late (measured
 * 2026-12-08 on Tokyo and Sydney: 20 minutes), so 35 minutes still counts as on time. */
export const WORLD_ON_TIME_MS = 35 * 60_000;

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

/**
 * A market's session in its exchange's own time zone: minutes from local midnight, Monday to Friday, with an optional
 * lunch break. `windows` replaces that for markets with several stretches a day (weekday 0 = Sunday; `to` may be 1440).
 */
export type IndexSession = { tz: string; open: number; close: number; lunch?: [number, number]; windows?: Array<[days: number[], from: number, to: number]> };
const hm = (h: number, m = 0) => h * 60 + m;
/** CBOT grains: Sunday to Thursday 19:00 to 07:45 the next morning, and 08:30 to 13:20 Monday to Friday (Chicago). */
const GRAIN_WINDOWS: Array<[number[], number, number]> = [[[0, 1, 2, 3, 4], hm(19), hm(24)], [[1, 2, 3, 4, 5], 0, hm(7, 45)], [[1, 2, 3, 4, 5], hm(8, 30), hm(13, 20)]];
/** Regular sessions of the world stock indexes, yield indexes and short-session futures the board reads, checked 2026-12-06. */
export const INDEX_SESSIONS: Readonly<Record<string, IndexSession>> = {
  "^GSPC": { tz: "America/New_York", open: hm(9, 30), close: hm(16) },
  "^DJI": { tz: "America/New_York", open: hm(9, 30), close: hm(16) },
  "^IXIC": { tz: "America/New_York", open: hm(9, 30), close: hm(16) },
  "^RUT": { tz: "America/New_York", open: hm(9, 30), close: hm(16) },
  "^GSPTSE": { tz: "America/Toronto", open: hm(9, 30), close: hm(16) },
  "^MXX": { tz: "America/Mexico_City", open: hm(8, 30), close: hm(15) },
  "^BVSP": { tz: "America/Sao_Paulo", open: hm(10), close: hm(17) },
  "^FTSE": { tz: "Europe/London", open: hm(8), close: hm(16, 35) },
  "^GDAXI": { tz: "Europe/Berlin", open: hm(9), close: hm(17, 35) },
  "^FCHI": { tz: "Europe/Paris", open: hm(9), close: hm(17, 35) },
  "^STOXX50E": { tz: "Europe/Zurich", open: hm(9), close: hm(17, 30) },
  "^STOXX": { tz: "Europe/Zurich", open: hm(9), close: hm(17, 30) },
  "^N100": { tz: "Europe/Paris", open: hm(9), close: hm(17, 35) },
  "^AEX": { tz: "Europe/Amsterdam", open: hm(9), close: hm(17, 35) },
  "^BFX": { tz: "Europe/Brussels", open: hm(9), close: hm(17, 35) },
  "^IBEX": { tz: "Europe/Madrid", open: hm(9), close: hm(17, 35) },
  "FTSEMIB.MI": { tz: "Europe/Rome", open: hm(9), close: hm(17, 35) },
  "^SSMI": { tz: "Europe/Zurich", open: hm(9), close: hm(17, 30) },
  "^OMXC25": { tz: "Europe/Copenhagen", open: hm(9), close: hm(17) },
  "^TA125.TA": { tz: "Asia/Jerusalem", open: hm(10), close: hm(14) },
  "^N225": { tz: "Asia/Tokyo", open: hm(9), close: hm(15, 30), lunch: [hm(11, 30), hm(12, 30)] },
  "^HSI": { tz: "Asia/Hong_Kong", open: hm(9, 30), close: hm(16, 10), lunch: [hm(12), hm(13)] },
  "000001.SS": { tz: "Asia/Shanghai", open: hm(9, 30), close: hm(15), lunch: [hm(11, 30), hm(13)] },
  "^KS11": { tz: "Asia/Seoul", open: hm(9), close: hm(15, 30) },
  "^TWII": { tz: "Asia/Taipei", open: hm(9), close: hm(13, 30) },
  "^BSESN": { tz: "Asia/Kolkata", open: hm(9, 15), close: hm(15, 30) },
  "^NSEI": { tz: "Asia/Kolkata", open: hm(9, 15), close: hm(15, 30) },
  "^STI": { tz: "Asia/Singapore", open: hm(9), close: hm(17), lunch: [hm(12), hm(13)] },
  "^KLSE": { tz: "Asia/Kuala_Lumpur", open: hm(9), close: hm(17), lunch: [hm(12, 30), hm(14, 30)] },
  "^JKSE": { tz: "Asia/Jakarta", open: hm(9), close: hm(16), lunch: [hm(11, 30), hm(14)] },
  "^SET.BK": { tz: "Asia/Bangkok", open: hm(10), close: hm(16, 30), lunch: [hm(12, 30), hm(14, 30)] },
  "^AXJO": { tz: "Australia/Sydney", open: hm(10), close: hm(16, 10) },
  "^NZ50": { tz: "Pacific/Auckland", open: hm(10), close: hm(16, 45) },
  // The VIX's regular session (its overnight prints are newer, so leaving them out can only read "closed", not "late").
  "^VIX": { tz: "America/New_York", open: hm(9, 30), close: hm(16) },
  // Cboe's Treasury yield indexes print in the US day only.
  ...Object.fromEntries(["^IRX", "^FVX", "^TNX", "^TYX"].map((id) => [id, { tz: "America/New_York", open: hm(8), close: hm(15) }])),
  // Futures that do not trade nearly round the clock (CME and ICE contract specs, checked 2026-12-06): CBOT grains and
  // oilseeds, an evening and a day session (Chicago time); CME livestock and lumber, day only; ICE softs, New York time.
  ...Object.fromEntries(["ZC=F", "ZW=F", "KE=F", "ZS=F", "ZM=F", "ZL=F", "ZO=F", "ZR=F"].map((id) => [id, { tz: "America/Chicago", open: 0, close: 0, windows: GRAIN_WINDOWS }])),
  ...Object.fromEntries(["LE=F", "HE=F", "GF=F"].map((id) => [id, { tz: "America/Chicago", open: hm(8, 30), close: hm(13, 5) }])),
  "LBR=F": { tz: "America/Chicago", open: hm(9), close: hm(15, 5) },
  "KC=F": { tz: "America/New_York", open: hm(4, 15), close: hm(13, 30) },
  "SB=F": { tz: "America/New_York", open: hm(3, 30), close: hm(13) },
  "CC=F": { tz: "America/New_York", open: hm(4, 45), close: hm(13, 30) },
  "OJ=F": { tz: "America/New_York", open: hm(8), close: hm(14) },
  "CT=F": { tz: "America/New_York", open: 0, close: 0, windows: [[[0, 1, 2, 3, 4], hm(21), hm(24)], [[1, 2, 3, 4, 5], 0, hm(14, 20)]] },
};
const LOCAL_CLOCKS = new Map<string, Intl.DateTimeFormat>();
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** Weekday (0 Sunday) and minute of the day at `ms` in a time zone. */
export function localClock(tz: string, ms: number): { wd: number; minute: number } {
  let f = LOCAL_CLOCKS.get(tz);
  if (!f) LOCAL_CLOCKS.set(tz, (f = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })));
  const parts = Object.fromEntries(f.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return { wd: WD[parts.weekday] ?? 0, minute: Number(parts.hour) * 60 + Number(parts.minute) };
}
/** Whether a cash index's exchange is in its session (lunch break excluded) at `ms`. Holidays are not known here. */
export function indexTradingNow(s: IndexSession, ms: number): boolean {
  const { wd, minute } = localClock(s.tz, ms);
  if (s.windows) return s.windows.some(([days, from, to]) => days.includes(wd) && minute >= from && minute < to);
  if (wd === 0 || wd === 6 || minute < s.open || minute >= s.close) return false;
  return !(s.lunch && minute >= s.lunch[0] && minute < s.lunch[1]);
}
/** The session a symbol is judged by, when it is a cash index in the table and its kind is "futures". */
const sessionOf = (kind: PriceKind, symbol?: string | null): IndexSession | null => (kind === "futures" && symbol ? INDEX_SESSIONS[symbol] ?? null : null);
/** A Toronto listing: a stock or fund whose symbol ends ".TO". */
const torontoOf = (kind: PriceKind, symbol?: string | null): boolean => kind === "equity" && /\.TO$/i.test(String(symbol ?? ""));
/** A world listing outside Toronto (".L", ".T" ...): its exchange code, else null. */
const worldOf = (kind: PriceKind, symbol?: string | null): string | null => {
  if (kind !== "equity") return null;
  const x = exchangeOfListing(symbol);
  return x && x.code !== "TO" ? x.code : null;
};
/** The exchange whose holidays a cash index skips (^FTSE is London's), from world-exchanges.ts. */
const INDEX_EXCHANGE: ReadonlyMap<string, string> = new Map(Object.values(WORLD_EXCHANGES).flatMap((x) => x.indexes.map((id) => [id, x.code] as [string, string])));
/** A cash index in its session and not on its exchange's known holiday. */
function indexOpen(s: IndexSession, ms: number, symbol?: string | null): boolean {
  if (!indexTradingNow(s, ms)) return false;
  const code = symbol ? INDEX_EXCHANGE.get(symbol) : undefined;
  return !(code && code !== "TO" && worldHoliday(code, localTime(s.tz, ms).day) === true);
}
const tradingAt = (kind: PriceKind, ms: number, s: IndexSession | null, toronto = false, world: string | null = null, symbol?: string | null) =>
  toronto ? tsxOpen(ms) : world ? worldOpen(world, ms) : s ? indexOpen(s, ms, symbol) : tradingNow(kind, ms);
/** The last moment a cash index traded, at or before `ms` (five minutes at a time, at most twelve days back). */
function indexLastTrading(s: IndexSession, ms: number, symbol?: string | null): number {
  if (indexOpen(s, ms, symbol)) return ms;
  let t = Math.floor(ms / 300_000) * 300_000;
  for (let i = 0; i < 12 * 288 && !indexOpen(s, t - 1, symbol); i++) t -= 300_000;
  return t;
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
export function priceAge(asOf: number | null | undefined, kind: PriceKind, now: number, symbol?: string | null): PriceAge {
  const session = sessionOf(kind, symbol);
  const toronto = torontoOf(kind, symbol);
  const world = worldOf(kind, symbol);
  if (asOf == null || !Number.isFinite(asOf) || asOf <= 0) return { state: "unknown", ageMs: null, text: "The source gave no trade time." };
  const age = Math.max(0, now - asOf);
  if (age <= LIVE_MS) return { state: "live", ageMs: age, text: "Live." };
  const limit = world ? WORLD_ON_TIME_MS : ON_TIME_MS[kind];
  if (tradingAt(kind, now, session, toronto, world, symbol)) {
    return age <= limit
      ? { state: "recent", ageMs: age, text: `Last trade ${spanText(age)} ago.` }
      : { state: "late", ageMs: age, text: `Last trade ${spanText(age)} ago, later than the ${spanText(limit)} expected while the market is open.${world ? (holidayGapNote(world, now) ? ` ${holidayGapNote(world, now)}` : "") : ""}` };
  }
  const stopped = toronto ? tsxLastTradingMoment(now) : world ? worldLastTradingMoment(world, now) : session ? indexLastTrading(session, now, symbol) : lastTradingMoment(kind, now);
  return asOf >= stopped - limit
    ? { state: "closed", ageMs: age, text: `Market closed; this is the last trade before it shut (${spanText(age)} ago).` }
    : { state: "late", ageMs: age, text: `Last trade ${spanText(age)} ago, before the market's last trading stretch ended.` };
}

/** How long a quote may be kept and shared: one minute while its market trades, ten minutes while it is shut. */
export function quoteKeepMs(kind: PriceKind, now: number, symbol?: string | null): number {
  return tradingAt(kind, now, sessionOf(kind, symbol), torontoOf(kind, symbol), worldOf(kind, symbol), symbol) ? 60_000 : 10 * 60_000;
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
