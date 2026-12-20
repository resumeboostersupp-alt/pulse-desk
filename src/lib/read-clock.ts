// When a kept feed is read sooner than its own refresh time (sources3, owner 2026-12-20: "We need real time data").
//
// A kept feed is re-read when its copy is older than its refresh time (feed-cache.server.ts loadFeed, feed-store
// runSections, the collector's warm step). That spacing suits a figure that changes at no set time, but two kinds of
// figure change at known moments, and a long refresh time leaves them old for hours just when they matter:
//
//   release   a weekly or daily figure its publisher posts at a set New York time (EIA's petroleum report on
//             Wednesday at 10:30, CFTC's positions on Friday at 15:30, SOFR at 8:00). With a 6- or 12-hour refresh,
//             the new figure reached the store anywhere from minutes to 12 hours after it was posted. For a short
//             window after each release the feed is read on every collector run (and on page views), so it lands
//             within one run of the posting.
//   market    a figure built from prices that move while its market trades (the commodity and rate futures curves).
//             While the market is open its refresh time is shortened; while it is shut the feed's own time stands.
//
// Rules: a clock only ever SHORTENS a refresh time, never lengthens one; the feed's own refresh time is still what
// its freshness is judged by (feed-cadence.ts, tab-freshness.ts), so nothing is called late that was not before; a
// paused (refused) host stays paused, since the pause is checked before freshness. Each publisher's posting time is
// its own published schedule, cited on the row. A release moved by a holiday falls outside its window and is read
// on the feed's own refresh time, as before.
//
// Pure: tested in read-clock.test.ts.
import { marketOpen, type Market } from "./market-hours.ts";
import { newYorkNow, NYSE_HOLIDAYS } from "./nyse-calendar.ts";

const MIN = 60_000;

/** During a release window a feed is read whenever its copy is older than this: every collector run (30 minutes apart, a few minutes either way). */
export const RELEASE_EVERY_MS = 20 * MIN;

export type Release = {
  /** New York weekdays the figure is posted (0 Sunday … 6 Saturday). */
  days: readonly number[];
  /** New York posting time, minutes after midnight. */
  atMin: number;
  /** How long after the posting time the feed is read on every run. */
  windowMin: number;
  /** The publisher's schedule, in words, with where it is stated. */
  schedule: string;
};

export type ReadClock = {
  /** The kv key (a loadFeed key, or a runSections "<prefix>:<id>"). */
  key: string;
  releases?: readonly Release[];
  /** While this market is open, the refresh time is at most `everyMs`. */
  open?: { market: Market; everyMs: number };
};

const hm = (h: number, m = 0) => h * 60 + m;
const WEEKDAYS = [1, 2, 3, 4, 5] as const;

const WPSR: Release = { days: [3], atMin: hm(10, 30), windowMin: 150, schedule: "EIA Weekly Petroleum Status Report, Wednesdays 10:30 a.m. ET (eia.gov/petroleum/supply/weekly, release schedule)" };
const GAS_STORAGE: Release = { days: [4], atMin: hm(10, 30), windowMin: 150, schedule: "EIA Weekly Natural Gas Storage Report, Thursdays 10:30 a.m. ET (ir.eia.gov/ngs/schedule)" };
const WPSR_FRED: Release = { days: [3], atMin: hm(11, 0), windowMin: 240, schedule: "EIA's Wednesday 10:30 a.m. ET petroleum figures as FRED republishes them later the same day (FRED series WCESTUS1 and others, release \"Weekly Petroleum Status Report\")" };
const COT: Release = { days: [5], atMin: hm(15, 30), windowMin: 150, schedule: "CFTC Commitments of Traders, Fridays 3:30 p.m. ET (cftc.gov, COT release schedule)" };
const SOFR: Release = { days: WEEKDAYS, atMin: hm(8, 0), windowMin: 120, schedule: "New York Fed SOFR, BGCR and TGCR, each business day at about 8:00 a.m. ET (newyorkfed.org/markets/reference-rates)" };
const RRP: Release = { days: WEEKDAYS, atMin: hm(13, 15), windowMin: 120, schedule: "New York Fed reverse repo operation results, each business day after the 12:45-1:15 p.m. ET operation (newyorkfed.org/markets/desk-operations/reverse-repo)" };
const H10: Release = { days: [1], atMin: hm(16, 15), windowMin: 150, schedule: "Federal Reserve H.10 foreign exchange rates, weekly on Mondays at 4:15 p.m. ET (federalreserve.gov/releases/h10)" };
const TSY_CURVES: Release = { days: WEEKDAYS, atMin: hm(16, 0), windowMin: 240, schedule: "Treasury daily par and real yield curves, from closing bids near 3:30 p.m. ET, posted late each business afternoon (home.treasury.gov, interest rate statistics)" };

/** The feeds behind a tab's key figures whose source posts at a known time, or moves while a market trades. */
export const READ_CLOCKS: readonly ReadClock[] = [
  // Commodities
  { key: "feed:commod-eia-petroleum", releases: [WPSR] },
  { key: "feed:commod-eia-days", releases: [WPSR] },
  { key: "feed:eia-weekly", releases: [WPSR] },
  { key: "feed:commod-petroleum-fred", releases: [WPSR_FRED] },
  { key: "feed:commod-eia-gas", releases: [GAS_STORAGE] },
  { key: "feed:commod-cftc", releases: [COT] },
  { key: "feed:commod-real-yields", releases: [TSY_CURVES] },
  { key: "feed:commod-prices", open: { market: "cme", everyMs: 10 * MIN } },
  { key: "feed:commod-curve", open: { market: "cme", everyMs: RELEASE_EVERY_MS } },
  // Futures, Macro, Currencies
  { key: "feed:macro-fin-curve", open: { market: "cme", everyMs: RELEASE_EVERY_MS } },
  { key: "feed:macro-tsy-curve", releases: [TSY_CURVES] },
  { key: "feed:macro-cftc-tff", releases: [COT] },
  { key: "feed:sweep-cftc-mm", releases: [COT] },
  { key: "feed:sweep2-tff", releases: [COT] },
  { key: "feed:sweep-h10", releases: [H10] },
  { key: "rates-extra:nyfed-secured", releases: [SOFR] },
  { key: "rates-extra:nyfed-rrp", releases: [RRP] },
];

const BY_KEY = new Map(READ_CLOCKS.map((c) => [c.key, c]));

/** Weekday of a New York calendar day (0 Sunday). */
const dow = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/** Whether `now` lies inside the window after one of the release's postings (never on an NYSE full holiday). */
export function releaseWindowOpen(r: Release, now: number): boolean {
  const { day, minute } = newYorkNow(now);
  if (NYSE_HOLIDAYS.has(day) || !r.days.includes(dow(day))) return false;
  return minute >= r.atMin && minute < r.atMin + r.windowMin;
}

/** The clock for a key, or null. */
export function readClockFor(key: string): ReadClock | null {
  return BY_KEY.get(key) ?? null;
}

/**
 * The refresh time a reader uses for `key` at `now`: its own `baseMs`, shortened inside a release window or while
 * its market is open. Never longer than `baseMs`.
 */
export function readEveryMs(key: string, baseMs: number, now: number): number {
  const c = BY_KEY.get(key);
  if (!c) return baseMs;
  let every = baseMs;
  if (c.releases?.some((r) => releaseWindowOpen(r, now))) every = Math.min(every, RELEASE_EVERY_MS);
  if (c.open && marketOpen(c.open.market, now)) every = Math.min(every, c.open.everyMs);
  return every;
}
