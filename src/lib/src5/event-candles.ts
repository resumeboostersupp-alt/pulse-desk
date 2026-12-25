// src5 (free sources round 5 of 10, 2026-12-25; register 2026-12-25-src5-event-candles-same-quote): Kalshi's event
// candlesticks for the props gate, one request per event instead of one per rung. Pure parts only; the dry probe is
// in src5.server.ts and the freezer's switch-guarded use is a separate patch to props-gate.server.ts. Same host and
// queue as every Kalshi read. Kalshi's docs (Get Event Candlesticks): "Endpoint for returning candlesticks for every
// market in an event. `market_candlesticks` holds one array of candlesticks per market, in the same order as
// `market_tickers`." and "One response covers at most 5,000 candlestick periods in total across the event's markets.
// A larger request is not rejected: the range is cut short at the end, and `adjusted_end_ts` gives the end timestamp
// that was used." The candles carry the per-market route's schema (yes_bid.close_dollars, yes_ask.close_dollars).
// The quote's rule is the gate's own (props-gate.ts quoteAt) applied to each rung's candles inside that rung's own
// per-rung window [close - 12 h, close - 6 h], so the answer can only equal the per-rung read's. OFF until the
// registered check passes. Not advice.
//
// IMPORTS: relative ".ts" paths and type-only imports, so the node test runs this file.
import { quoteAt, type Quote } from "../props-gate.ts";

/** kv key of the switch ({ on: true }); off, missing or unreadable is off. */
export const EVENT_CANDLES_SWITCH = "src5-event-candles";
/** Events the dry probe reads at most (one request each). */
export const PROBE_EVENTS = 3;
/** The registered pass rule's floor. */
export const PASS_MIN_RUNGS = 100;
export const PASS_MIN_EVENTS = 2;
const H6 = 6 * 3600;

type Candle = Parameters<typeof quoteAt>[0][number];

export const eventCandlesPath = (series: string, eventTicker: string, startSec: number, endSec: number) =>
  `/series/${encodeURIComponent(series)}/events/${encodeURIComponent(eventTicker)}/candlesticks?start_ts=${startSec}&end_ts=${endSec}&period_interval=60`;

/** The range one event request asks: from the earliest close minus 12 hours to the latest close minus 6 hours (seconds). */
export function eventRange(closes: readonly string[]): { start: number; end: number } | null {
  const secs = closes.map((c) => Math.floor(Date.parse(c) / 1000)).filter((s) => Number.isFinite(s));
  if (!secs.length) return null;
  return { start: Math.min(...secs) - 2 * H6, end: Math.max(...secs) - H6 };
}

export type EventCandles = { byTicker: Map<string, Candle[]>; adjustedEnd: number | null };

/** The answer as candles by ticker. A malformed answer is an empty map (every rung then falls back to its own read). */
export function parseEventCandles(raw: unknown): EventCandles {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const tickers = Array.isArray(o.market_tickers) ? o.market_tickers : [];
  const arrays = Array.isArray(o.market_candlesticks) ? o.market_candlesticks : [];
  const byTicker = new Map<string, Candle[]>();
  if (tickers.length === arrays.length) {
    tickers.forEach((t, i) => {
      if (typeof t === "string" && Array.isArray(arrays[i])) byTicker.set(t, arrays[i] as Candle[]);
    });
  }
  const adj = Number(o.adjusted_end_ts);
  return { byTicker, adjustedEnd: Number.isFinite(adj) ? adj : null };
}

/**
 * One rung's T-6h quote from the event answer, by the per-rung read's own rule and window; "fall back" when the
 * answer cannot stand in for the per-rung read (ticker absent, or its T-6h past the cut-short end).
 */
export function rungQuote(ev: EventCandles, ticker: string, closeIso: string): Quote | "fall back" {
  const close = Math.floor(Date.parse(closeIso) / 1000);
  if (!Number.isFinite(close)) return "fall back";
  const when = close - H6;
  const candles = ev.byTicker.get(ticker);
  if (!candles) return "fall back";
  if (ev.adjustedEnd != null && ev.adjustedEnd < when) return "fall back";
  const own = candles.filter((c) => Number(c.end_period_ts) >= when - H6 && Number(c.end_period_ts) <= when);
  return quoteAt(own, when);
}

const same = (a: Quote, b: Quote) => (a == null && b == null) || (!!a && !!b && Math.abs(a.bid - b.bid) < 1e-9 && Math.abs(a.ask - b.ask) < 1e-9);

export type StoredRung = { event: string; subject: string; ticker: string; close: string; stored: Quote };
export type Compared = { compared: number; same: number; differ: Array<{ ticker: string; stored: Quote; event: Quote }>; eventOnly: number; storedOnly: number; notInAnswer: number; events: number };

/** The registered comparison over stored rungs (only rungs the freezer actually read: a quote or null). */
export function compareRungs(rungs: readonly StoredRung[], answers: ReadonlyMap<string, EventCandles>): Compared {
  const out: Compared = { compared: 0, same: 0, differ: [], eventOnly: 0, storedOnly: 0, notInAnswer: 0, events: 0 };
  const seenEvents = new Set<string>();
  for (const r of rungs) {
    const ev = answers.get(r.event);
    if (!ev) continue;
    const q = rungQuote(ev, r.ticker, r.close);
    if (q === "fall back") {
      out.notInAnswer += 1;
      continue;
    }
    seenEvents.add(r.event);
    out.compared += 1;
    if (same(q, r.stored)) out.same += 1;
    else if (r.stored == null) out.eventOnly += 1;
    else if (q == null) out.storedOnly += 1;
    else out.differ.push({ ticker: r.ticker, stored: r.stored, event: q });
  }
  out.events = seenEvents.size;
  return out;
}

/** The registered pass rule. */
export function verdictOf(c: Compared): "passes" | "does not pass" | "too few to tell" {
  if (c.differ.length + c.eventOnly + c.storedOnly > 0) return "does not pass";
  if (c.compared < PASS_MIN_RUNGS || c.events < PASS_MIN_EVENTS) return "too few to tell";
  return "passes";
}

/** A stored unit's read rungs: ladder entries whose quote is a quote or null ("not read" is left out). */
export function storedRungs(event: string, subject: string, close: string, ladder: unknown): StoredRung[] {
  if (!Array.isArray(ladder)) return [];
  const out: StoredRung[] = [];
  for (const r of ladder) {
    const o = r && typeof r === "object" ? (r as Record<string, unknown>) : null;
    if (!o || typeof o.ticker !== "string") continue;
    const q = o.quote;
    if (q === null) out.push({ event, subject, ticker: o.ticker, close, stored: null });
    else if (q && typeof q === "object" && Number.isFinite(Number((q as Record<string, unknown>).bid)) && Number.isFinite(Number((q as Record<string, unknown>).ask))) {
      out.push({ event, subject, ticker: o.ticker, close, stored: { bid: Number((q as Record<string, unknown>).bid), ask: Number((q as Record<string, unknown>).ask) } });
    }
  }
  return out;
}
