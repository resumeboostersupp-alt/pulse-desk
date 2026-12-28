// src21-c (2026-12-28): how long a price read after an exchange's close may be kept. While an exchange is shut its last
// price does not move, so asking for it every minute adds load and nothing else. Pure: no request, callers hand in "now".
//
// - The hours and holidays are the ones the pages already judge a price by: nyse-calendar.ts, tsx-calendar.ts and
//   world-exchanges.ts. An exchange this file does not know, and a weekday whose holidays are not known, count as OPEN.
// - A read counts as "after the close" only REST_SETTLE_MS after it: the closing auction, and the 15 to 20 minutes
//   Yahoo's prices for most foreign exchanges arrive late, are in by then.
// - It is read again at least every REST_MAX_MS, so a correction, or a special session nobody's calendar has, is seen.
import { lastTradingMoment } from "../feed-freshness.ts";
import { isMarketOpen, isSession, newYorkNow } from "../nyse-calendar.ts";
import { tsxLastTradingMoment, tsxOpen } from "../tsx-calendar.ts";
import { WORLD_EXCHANGES, worldLastTradingMoment, worldOpen } from "../world-exchanges.ts";

export const REST_SETTLE_MS = 40 * 60_000;
export const REST_MAX_MS = 6 * 3600_000;
const STEP_MS = 5 * 60_000;
const LOOK_STEPS = 13 * 288;

/** The US regular session, or with "US-EXT" the whole 4:00 to 20:00 New York day of a session (pre and post market). */
export type RestKey = string;
const extOpen = (ms: number): boolean => {
  const { day, minute } = newYorkNow(ms);
  return isSession(day) && minute >= 240 && minute < 1200;
};
const openAt = (key: RestKey, ms: number): boolean =>
  key === "US" ? isMarketOpen(ms) : key === "US-EXT" ? extOpen(ms) : key === "TO" ? tsxOpen(ms) : WORLD_EXCHANGES[key] ? worldOpen(key, ms) : true;

function lastOpen(key: RestKey, ms: number): number {
  if (key === "US") return lastTradingMoment("equity", ms);
  if (key === "TO") return tsxLastTradingMoment(ms);
  if (key !== "US-EXT") return worldLastTradingMoment(key, ms);
  let t = Math.floor(ms / STEP_MS) * STEP_MS;
  for (let i = 0; i < LOOK_STEPS && !extOpen(t - 1); i++) t -= STEP_MS;
  return t;
}

const rests = new Map<RestKey, { closedAt: number; opensAt: number }>();
/** The stretch the exchange is shut for at `now` (a lunch break counts), or null while it is open or not known. */
export function restOf(key: RestKey, now: number): { closedAt: number; opensAt: number } | null {
  const hit = rests.get(key);
  if (hit && now >= hit.closedAt && now < hit.opensAt) return hit;
  if (openAt(key, now)) return null;
  const closedAt = lastOpen(key, now);
  let t = Math.floor(now / STEP_MS) * STEP_MS + STEP_MS;
  for (let i = 0; i < LOOK_STEPS && !openAt(key, t); i++) t += STEP_MS;
  const rest = { closedAt, opensAt: t };
  rests.set(key, rest);
  return rest;
}

/** Until when a price read at `readAt` still stands: the opening, or REST_MAX_MS on; null when it is not an after-close read. */
export function restUntil(key: RestKey, readAt: number, maxMs: number = REST_MAX_MS): number | null {
  const rest = restOf(key, readAt);
  if (!rest || readAt < rest.closedAt + REST_SETTLE_MS) return null;
  return Math.min(rest.opensAt, readAt + maxMs);
}

/** The exchange a stock or fund's Yahoo symbol trades on, or null (an index, a coin, a currency, a future, unknown). */
export function restKeyOf(symbol: string): RestKey | null {
  const s = symbol.toUpperCase();
  if (/^[A-Z]{1,5}(-[A-Z]{1,2})?$/.test(s)) return "US";
  const code = /^[A-Z0-9&-]{1,14}\.([A-Z]{1,2})$/.exec(s)?.[1];
  return code && WORLD_EXCHANGES[code] ? code : null;
}
