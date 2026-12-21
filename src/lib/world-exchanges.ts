// The world exchanges whose largest listings sit on the board (assets round 2, owner 2026-12-07: "add more stocks and
// assets"): each one's currency, trading hours and holiday calendar, so a price is shown in its own currency and a
// closed exchange reads as closed, never as late. Pure: no request, no clock (callers hand in "now" in ms).
//
// The listings themselves are in world-listings-data.ts (scripts/build-world-listings.mjs, each from the exchange's own
// free list, each priced live once before it was kept) and become board rows in world-listings.ts. This file carries
// no listing, so the price pages can judge sessions without loading the list. Display, search and single pages only:
// nothing scored reads any of them.
//
// HOURS are the regular session in the exchange's own time zone, closing auction included, lunch breaks left out.
// Where a close or a half day was uncertain the EARLIER close is used: that can only call a quiet print "closed",
// never call a fresh one "late".
//
// HOLIDAYS. Computed from the published rules for London, Frankfurt (Xetra), Zurich (SIX), Tokyo, Sydney and São Paulo;
// read from the official calendars for Hong Kong (the government's general holidays, which HKEX follows), Taipei (TWSE's
// schedule) and Mumbai (NSE's list), for the years those lists cover. Outside a list's years the holidays are not
// known: `holidayKnown` says so and the page says the price may read late on a holiday. Toronto keeps its own calendar
// (tsx-calendar.ts).
//
// DELAY. Yahoo's prices for these exchanges arrive about 15 to 20 minutes after the trade (measured 2026-12-08 on
// Tokyo and Sydney: 20 minutes), so their rows say "Delayed by the exchange" and are on time up to 35 minutes.
import { WORLD_HOLIDAY_LISTS } from "./world-holidays-data.ts";

export type WorldExchange = {
  /** The Yahoo suffix without the dot ("L" for ".L"). */
  code: string;
  city: string;
  exchange: string;
  country: string;
  /** The currency Yahoo prices in, as the page shows it after a price. */
  currency: string;
  /** Plain words for the currency, for notes. */
  currencyName: string;
  tz: string;
  /** Minutes from local midnight. */
  open: number;
  close: number;
  lunch?: [number, number];
  /** The close on a half day (Christmas Eve and the like), when the exchange has them. */
  halfClose?: number;
  /** The exchange's own index levels on the board (Yahoo ids). */
  indexes: string[];
  /** Yahoo's prices arrive 15 to 20 minutes late. */
  delayed: boolean;
};

const hm = (h: number, m = 0) => h * 60 + m;

export const WORLD_EXCHANGES: Readonly<Record<string, WorldExchange>> = {
  L: { code: "L", city: "London", exchange: "London Stock Exchange", country: "United Kingdom", currency: "GBp", currencyName: "pence (a hundredth of a pound)", tz: "Europe/London", open: hm(8), close: hm(16, 35), halfClose: hm(12, 30), indexes: ["^FTSE"], delayed: true },
  DE: { code: "DE", city: "Frankfurt", exchange: "Xetra (Deutsche Börse)", country: "Germany", currency: "EUR", currencyName: "euros", tz: "Europe/Berlin", open: hm(9), close: hm(17, 35), halfClose: hm(14), indexes: ["^GDAXI"], delayed: true },
  SW: { code: "SW", city: "Zurich", exchange: "SIX Swiss Exchange", country: "Switzerland", currency: "CHF", currencyName: "Swiss francs", tz: "Europe/Zurich", open: hm(9), close: hm(17, 30), indexes: ["^SSMI"], delayed: true },
  T: { code: "T", city: "Tokyo", exchange: "Tokyo Stock Exchange", country: "Japan", currency: "JPY", currencyName: "yen", tz: "Asia/Tokyo", open: hm(9), close: hm(15, 30), lunch: [hm(11, 30), hm(12, 30)], indexes: ["^N225"], delayed: true },
  HK: { code: "HK", city: "Hong Kong", exchange: "Hong Kong Exchanges (HKEX)", country: "Hong Kong", currency: "HKD", currencyName: "Hong Kong dollars", tz: "Asia/Hong_Kong", open: hm(9, 30), close: hm(16, 10), lunch: [hm(12), hm(13)], halfClose: hm(12), indexes: ["^HSI"], delayed: true },
  TW: { code: "TW", city: "Taipei", exchange: "Taiwan Stock Exchange", country: "Taiwan", currency: "TWD", currencyName: "Taiwan dollars", tz: "Asia/Taipei", open: hm(9), close: hm(13, 30), indexes: ["^TWII"], delayed: true },
  AX: { code: "AX", city: "Sydney", exchange: "ASX", country: "Australia", currency: "AUD", currencyName: "Australian dollars", tz: "Australia/Sydney", open: hm(10), close: hm(16, 10), halfClose: hm(14, 10), indexes: ["^AXJO"], delayed: true },
  TO: { code: "TO", city: "Toronto", exchange: "Toronto Stock Exchange", country: "Canada", currency: "CAD", currencyName: "Canadian dollars", tz: "America/Toronto", open: hm(9, 30), close: hm(16), indexes: ["^GSPTSE"], delayed: false },
  NS: { code: "NS", city: "Mumbai", exchange: "National Stock Exchange of India", country: "India", currency: "INR", currencyName: "rupees", tz: "Asia/Kolkata", open: hm(9, 15), close: hm(15, 30), indexes: ["^NSEI", "^BSESN"], delayed: true },
  SA: { code: "SA", city: "São Paulo", exchange: "B3", country: "Brazil", currency: "BRL", currencyName: "reais", tz: "America/Sao_Paulo", open: hm(10), close: hm(17), indexes: ["^BVSP"], delayed: true },
};

/** The board group a world listing sits in: city, the list it came from, and its currency. */
export function worldGroup(code: string): string {
  const x = WORLD_EXCHANGES[code];
  if (!x) return "";
  return code === "TO" ? "Canada: Toronto (prices in CAD)" : `${x.country}: ${x.city} (prices in ${x.currency})`;
}

/** The exchange of a world listing by its Yahoo suffix (".L", ".T" ...); null for a US symbol or an index. */
export function exchangeOfListing(id: string | null | undefined): WorldExchange | null {
  const s = String(id ?? "");
  if (s.startsWith("^")) return null;
  const m = s.match(/\.([A-Z]{1,2})$/i);
  return m ? WORLD_EXCHANGES[m[1].toUpperCase()] ?? null : null;
}

/** The currency a board row is priced in when it is not US dollars ("CAD", "GBp", "JPY" ...); null for US listings. */
export function listingCurrency(id: string | null | undefined): string | null {
  return exchangeOfListing(id)?.currency ?? null;
}

// ------------------------------------------------------------------ calendars

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const dow = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const weekend = (day: string) => dow(day) === 0 || dow(day) === 6;

/** Western Easter Sunday (the anonymous Gregorian algorithm). */
export function easter(y: number): string {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return ymd(y, month, day);
}

/** The n-th given weekday (0 Sunday) of a month; n = -1 for the last. */
function nthWeekday(y: number, m: number, wd: number, n: number): string {
  if (n > 0) {
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    return ymd(y, m, 1 + ((wd - first + 7) % 7) + (n - 1) * 7);
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lastWd = new Date(Date.UTC(y, m - 1, lastDay)).getUTCDay();
  return ymd(y, m, lastDay - ((lastWd - wd + 7) % 7));
}

/** A weekend holiday kept on the next weekday not already taken. */
function keep(day: string, taken: Set<string>): string {
  let d = day;
  while (weekend(d) || taken.has(d)) d = addDays(d, 1);
  return d;
}

function london(y: number): Set<string> {
  const e = easter(y);
  const out = new Set<string>();
  out.add(keep(ymd(y, 1, 1), out));
  out.add(addDays(e, -2));
  out.add(addDays(e, 1));
  out.add(nthWeekday(y, 5, 1, 1));
  out.add(nthWeekday(y, 5, 1, -1));
  out.add(nthWeekday(y, 8, 1, -1));
  out.add(keep(ymd(y, 12, 25), out));
  out.add(keep(ymd(y, 12, 26), out));
  return out;
}

function frankfurt(y: number): Set<string> {
  const e = easter(y);
  return new Set([ymd(y, 1, 1), addDays(e, -2), addDays(e, 1), ymd(y, 5, 1), ymd(y, 12, 24), ymd(y, 12, 25), ymd(y, 12, 26), ymd(y, 12, 31)]);
}

function zurich(y: number): Set<string> {
  const e = easter(y);
  return new Set([ymd(y, 1, 1), ymd(y, 1, 2), addDays(e, -2), addDays(e, 1), ymd(y, 5, 1), addDays(e, 39), addDays(e, 50), ymd(y, 8, 1), ymd(y, 12, 24), ymd(y, 12, 25), ymd(y, 12, 26), ymd(y, 12, 31)]);
}

/** Japan's national holidays (the Act on National Holidays) and the exchange's year-end closure (Dec 31 to Jan 3). */
function tokyo(y: number): Set<string> {
  const n = y - 1980;
  const vernal = Math.floor(20.8431 + 0.242194 * n - Math.floor(n / 4));
  const autumnal = Math.floor(23.2488 + 0.242194 * n - Math.floor(n / 4));
  const fixed = [
    ymd(y, 1, 1), nthWeekday(y, 1, 1, 2), ymd(y, 2, 11), ymd(y, 2, 23), ymd(y, 3, vernal), ymd(y, 4, 29),
    ymd(y, 5, 3), ymd(y, 5, 4), ymd(y, 5, 5), nthWeekday(y, 7, 1, 3), ymd(y, 8, 11), nthWeekday(y, 9, 1, 3),
    ymd(y, 9, autumnal), nthWeekday(y, 10, 1, 2), ymd(y, 11, 3), ymd(y, 11, 23),
  ];
  const out = new Set(fixed);
  // A holiday on a Sunday moves to the next day that is not already a holiday.
  for (const d of fixed) if (dow(d) === 0) {
    let s = addDays(d, 1);
    while (out.has(s)) s = addDays(s, 1);
    out.add(s);
  }
  // A weekday between two holidays is a holiday too (the September "citizens' holiday").
  for (const d of [...out]) {
    const mid = addDays(d, 1);
    if (!out.has(mid) && out.has(addDays(d, 2)) && !weekend(mid)) out.add(mid);
  }
  for (const d of [ymd(y, 1, 2), ymd(y, 1, 3), ymd(y, 12, 31)]) out.add(d);
  return out;
}

function sydney(y: number): Set<string> {
  const e = easter(y);
  const out = new Set<string>();
  out.add(keep(ymd(y, 1, 1), out));
  out.add(keep(ymd(y, 1, 26), out));
  out.add(addDays(e, -2));
  out.add(addDays(e, 1));
  if (!weekend(ymd(y, 4, 25))) out.add(ymd(y, 4, 25));
  out.add(nthWeekday(y, 6, 1, 2));
  out.add(keep(ymd(y, 12, 25), out));
  out.add(keep(ymd(y, 12, 26), out));
  return out;
}

function saoPaulo(y: number): Set<string> {
  const e = easter(y);
  return new Set([
    ymd(y, 1, 1), addDays(e, -48), addDays(e, -47), addDays(e, -2), ymd(y, 4, 21), ymd(y, 5, 1), addDays(e, 60), ymd(y, 9, 7),
    ymd(y, 10, 12), ymd(y, 11, 2), ymd(y, 11, 15), ymd(y, 11, 20), ymd(y, 12, 24), ymd(y, 12, 25), ymd(y, 12, 31),
  ]);
}

const COMPUTED: Record<string, (y: number) => Set<string>> = { L: london, DE: frankfurt, SW: zurich, T: tokyo, AX: sydney, SA: saoPaulo };
const yearCache = new Map<string, Set<string>>();

/**
 * Whether a local calendar day is a full-day closure of the exchange: true or false, or null when the exchange's
 * holidays for that day are not known (a list that does not cover the year). Weekends are not holidays here.
 */
export function worldHoliday(code: string, day: string): boolean | null {
  const y = Number(day.slice(0, 4));
  const rule = COMPUTED[code];
  if (rule) {
    const key = `${code}|${y}`;
    let set = yearCache.get(key);
    if (!set) yearCache.set(key, (set = rule(y)));
    return set.has(day);
  }
  const list = WORLD_HOLIDAY_LISTS[code];
  if (!list) return null;
  if (day > list.through || (list.from != null && day < list.from)) return null;
  return list.days.includes(day);
}

/** Whether the exchange's holidays for a day are known (computed, or inside a list's years). */
export const holidayKnown = (code: string, day: string): boolean => worldHoliday(code, day) != null;

/**
 * fresh1 (2026-12-21): the plain note for a day whose holidays are not known, or null when they are. Never a guess: an
 * exchange that has not yet published the year's holidays (NSE publishes its list in December or later) is said to have
 * not published them, so a closed day can read as a late price, and the page says so.
 */
export function holidayGapNote(code: string, ms: number): string | null {
  const x = WORLD_EXCHANGES[code];
  if (!x) return null;
  const { day } = localTime(x.tz, ms);
  if (holidayKnown(code, day)) return null;
  const list = WORLD_HOLIDAY_LISTS[code];
  const year = day.slice(0, 4);
  const checked = list?.checked ? ` (last asked ${list.checked})` : "";
  return `${x.exchange}: holidays not yet published for ${year}${checked}, so on one of its holidays this price reads as late, not closed.`;
}

/** The close (local minutes) of a half day, or null on a full day. */
export function worldHalfDay(code: string, day: string): number | null {
  const x = WORLD_EXCHANGES[code];
  if (!x?.halfClose) return null;
  const md = day.slice(5);
  if (code === "L" || code === "AX") return md === "12-24" || md === "12-31" ? x.halfClose : null;
  if (code === "DE") return null;
  if (code === "HK") {
    if (md === "12-24" || md === "12-31") return x.halfClose;
    // Lunar New Year's Eve: a January or February session whose next calendar day, or next weekday, is a listed holiday
    // (New Year's Day itself left out).
    const list = WORLD_HOLIDAY_LISTS.HK;
    const m = day.slice(5, 7);
    if (!list || (m !== "01" && m !== "02") || weekend(day) || list.days.includes(day)) return null;
    let probe = addDays(day, 1);
    while (weekend(probe)) probe = addDays(probe, 1);
    const hol = (d: string) => list.days.includes(d) && !d.endsWith("-01-01");
    if (hol(addDays(day, 1)) || hol(probe)) return x.halfClose;
    return null;
  }
  return null;
}

/** A late open (local minutes): B3 opens at 13:00 on Ash Wednesday. */
function lateOpen(code: string, day: string): number | null {
  if (code === "SA" && day === addDays(easter(Number(day.slice(0, 4))), -46)) return hm(13);
  return null;
}

const CLOCKS = new Map<string, Intl.DateTimeFormat>();
/** The local day, weekday and minute at `ms` in a time zone. */
export function localTime(tz: string, ms: number): { day: string; wd: number; minute: number } {
  let f = CLOCKS.get(tz);
  if (!f) CLOCKS.set(tz, (f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })));
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  return { day, wd: dow(day), minute: Number(p.hour) * 60 + Number(p.minute) };
}

/**
 * Whether the exchange is in its regular session at `ms`: a weekday, not a known holiday, inside its hours, outside
 * lunch; a half day closes early. On a day whose holidays are not known, a weekday counts as a session.
 */
export function worldOpen(code: string, ms: number): boolean {
  const x = WORLD_EXCHANGES[code];
  if (!x) return false;
  const { day, wd, minute } = localTime(x.tz, ms);
  if (wd === 0 || wd === 6 || worldHoliday(code, day) === true) return false;
  const open = lateOpen(code, day) ?? x.open;
  const close = worldHalfDay(code, day) ?? x.close;
  if (minute < open || minute >= close) return false;
  return !(x.lunch && minute >= x.lunch[0] && minute < x.lunch[1]);
}

/** The last moment (ms) the exchange was in session at or before `ms` (five minutes at a time, at most twelve days back). */
export function worldLastTradingMoment(code: string, ms: number): number {
  if (worldOpen(code, ms)) return ms;
  let t = Math.floor(ms / 300_000) * 300_000;
  for (let i = 0; i < 12 * 288 && !worldOpen(code, t - 1); i++) t -= 300_000;
  return t;
}

/** A plain note for a world listing's single page: where it trades, its currency, hours and delay. */
export function worldPageNote(id: string): string | null {
  const x = exchangeOfListing(id);
  if (!x) return null;
  const unit = x.currency === "GBp" ? "pence (GBp; 100 pence make a pound)" : `${x.currencyName} (${x.currency})`;
  const delay = x.delayed ? " Yahoo's prices for this exchange arrive about 15 to 20 minutes after the trade." : "";
  return `Listed on the ${x.exchange} in ${x.city}. Prices are in ${unit}, never converted to dollars; the session follows the exchange's own hours and holidays (${x.tz.replace(/_/g, " ")}).${delay}`;
}

