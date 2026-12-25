// src4 (free sources round 4 of 10, 2026-12-25; register 2026-12-25-src4-props-gate-archive-amendment): the props
// gate's T-6h quote read from Kalshi's ARCHIVE once a settled market has left the live data set. Pure parts only; the
// collector side is props-gate.server.ts. Same host as every other Kalshi read (api.elections.kalshi.com, the
// exchange pacer's queue), two archive routes Kalshi's own docs name for exactly this case:
//   GET /historical/markets?event_ticker=<event>   the archived markets of one event (same Market fields as /markets)
//   GET /historical/markets/<ticker>/candlesticks   the archived market's candles (docs.kalshi.com, "Get Market
//                                                   Candlesticks": "Candlesticks for markets that settled before the
//                                                   historical cutoff are only available via GET /historical/market...")
// Why: the live /markets?event_ticker answers an archived event with no markets at all, so before this the freezer
// wrote the event "done" with 0 players and never asked again: every unit of that event was lost for good, and the
// exam weeks (2026 week 13 on, read only after b is frozen) settle into the archive within months.
// The quote's definition is unchanged (the hourly candle that closed at or before T-6h, its yes bid and ask closes);
// only the archive's field names differ: live candles carry yes_bid.close_dollars, archived ones yes_bid.close.
// Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import type { Quote } from "../props-gate.ts";

/** kv key of the switch (off until the integrator's dry probe has answered). */
export const GATE_ARCHIVE_SWITCH = "src4-gate-archive";
/** Archive event reads a run may spend (the candle cap MAX_CANDLES still bounds the candles). */
export const MAX_ARCHIVE_EVENTS = 6;
/** A done-with-no-players event is asked of the archive once (slot below), never again. */
export const ARCHIVE_SLOT = "archive";
export const EMPTY_SLOT = "empty";

export const historicalEventMarketsPath = (eventTicker: string, cursor = "") =>
  `/historical/markets?event_ticker=${encodeURIComponent(eventTicker)}&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
export const historicalCandlesPath = (ticker: string, startSec: number, endSec: number) =>
  `/historical/markets/${encodeURIComponent(ticker)}/candlesticks?start_ts=${startSec}&end_ts=${endSec}&period_interval=60`;

type Side = { close_dollars?: unknown; close?: unknown } | undefined;
type AnyCandle = { end_period_ts?: unknown; yes_bid?: Side; yes_ask?: Side };

/** A side's close in dollars: the live field (close_dollars) or the archive's (close). A blank or non-number is none, never 0. */
export function closeOf(side: Side): number {
  const raw = side?.close_dollars ?? side?.close;
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return NaN;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * The hourly candle that closed at or before T-6h, as a quote, from live OR archived candles (props-gate.ts quoteAt's
 * rule; candles ending after T-6h are never used). Pure.
 */
export function quoteAtAny(candles: readonly AnyCandle[], whenSec: number): Quote {
  const c = [...candles].filter((x) => Number(x.end_period_ts) <= whenSec).sort((a, b) => Number(a.end_period_ts) - Number(b.end_period_ts)).at(-1);
  if (!c) return null;
  const bid = closeOf(c.yes_bid);
  const ask = closeOf(c.yes_ask);
  return Number.isFinite(bid) && Number.isFinite(ask) ? { bid, ask } : null;
}

/** What the freezer does with an event whose live market list came back empty. Pure. */
export function emptyEventStep(opts: { archiveOn: boolean; archiveAsked: number; alreadyArchived: boolean }): "ask archive" | "leave for later" | "skip" {
  if (opts.alreadyArchived) return "skip";
  if (!opts.archiveOn) return "leave for later";
  return opts.archiveAsked < MAX_ARCHIVE_EVENTS ? "ask archive" : "leave for later";
}

export type ArchiveProbeLine = { id: string; path: string; outcome: string; rows: number; sample: unknown };
