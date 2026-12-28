// src21-c (2026-12-28): one read of Yahoo for every server instance. Pure rules and names; the store is copies.server.ts.
//
// Each server instance used to keep its own copy of the board, and none at all of the VIX card, the 15-minute Bitcoin
// card and the price charts. Now the site's edge keeps one copy of each (GET /api/quotes?copy=<name>, the way it already
// keeps the coins' and futures' day-back prices), and an instance asks Yahoo only when the edge has none.
//
// Every copy carries `at`, when its read of Yahoo BEGAN, and `until`, when it stops being used. Nothing is served past
// `until`, and no stale copy is served while a new one is read.
import { restKeyOf, restUntil } from "./exchange-rest.ts";

/** The board while its market trades: as before (market.functions.ts BOARD_TTL_MS). */
export const LIVE_BOARD_MS = 60_000;
/** A board group with a listing the source left out is asked again this soon, even while its exchange is shut. */
export const GAP_MS = 10 * 60_000;
/** A chart while its market trades: no longer than the price lane beside it keeps a quote (fast-lane.ts quoteMaxAgeS). */
export const LIVE_CHART_MS = 15_000;
/** A chart after its exchange's close: an hour, so an overnight split or dividend is not missed for long. */
export const REST_CHART_MS = 3600_000;
export const VIX_MS = 60_000;
export const BTC15_MS = 15_000;
/** The Currencies tab's daily closes: as before (tab-extras.server.ts PRICE_MS). */
export const FX_CLOSES_MS = 5 * 60_000;
export const FX_GROUP = 10;

export type Copy<T> = { v: 1; at: number; until: number; data: T };
export type BoardPart = { rows: Array<[symbol: string, price: number, change: number, asOf: number | null]>; missing: number; failed: number };

/** What ?copy= accepts. */
export const COPY_NAME = /^(board:[A-Za-z]{1,7}|chart:[A-Za-z0-9.^=&-]{1,24}|vix|btc15|fx:[A-Z]{3,6}=X(,[A-Z]{3,6}=X){0,9})$/;
export const copyPath = (name: string): string => `/api/quotes?copy=${encodeURIComponent(name)}`;

/** The board group a Yahoo-priced row is read in: its exchange, or its kind for everything that is not a listing. */
export function boardGroup(item: { kind: string; yahoo: string }): string {
  if (item.kind !== "equity") return item.kind;
  return restKeyOf(item.yahoo) ?? "other";
}

/** Until when a board group's copy stands. A failed request, or an exchange that is open or unknown: a minute. */
export function boardUntil(group: string, at: number, part: Pick<BoardPart, "missing" | "failed">): number {
  // "fx", "futures" and "crypto" are no exchange this site holds hours for, so restUntil answers null for them.
  const rest = part.failed ? null : restUntil(group, at);
  if (rest == null) return at + LIVE_BOARD_MS;
  return Math.max(at + LIVE_BOARD_MS, part.missing ? Math.min(rest, at + GAP_MS) : rest);
}

/** Until when a daily chart's copy stands. */
export function chartUntil(symbol: string, at: number): number {
  const key = restKeyOf(symbol);
  const rest = key ? restUntil(key, at, REST_CHART_MS) : null;
  return rest == null ? at + LIVE_CHART_MS : Math.max(rest, at + LIVE_CHART_MS);
}

/** The 15-minute card never outlives its window. */
export const btc15Until = (at: number): number => Math.min(at + BTC15_MS, (Math.floor(at / 900_000) + 1) * 900_000);

/** Whole seconds the edge may keep a copy: always short of `until`, so the edge never hands out one that is over. */
export const edgeSeconds = (copy: { until: number }, now: number): number => Math.max(0, Math.floor((copy.until - now) / 1000) - 1);

/** Whether an exchange copy is a kept after-close price rather than a live read. */
export const isRest = (copy: { at: number; until: number }): boolean => copy.until - copy.at > LIVE_BOARD_MS;

/** Whether an answer is a copy that may still be used. */
export function usable<T>(raw: unknown, now: number): Copy<T> | null {
  const c = raw as Partial<Copy<T>> | null;
  return c && c.v === 1 && Number.isFinite(c.at) && Number.isFinite(c.until) && c.data != null && c.at! <= now + 5_000 && now < c.until! ? (c as Copy<T>) : null;
}

/**
 * When a board answer's prices were read: the oldest live read in it. Rows kept because their exchange is shut are left
 * out (they say so themselves), and rows with no read time were read for this answer.
 */
export function boardReadAt(rows: ReadonlyArray<{ readAt?: number; rest?: true }>, now: number): number {
  let at = now;
  for (const r of rows) if (r.readAt != null && !r.rest && r.readAt < at) at = r.readAt;
  return at;
}
