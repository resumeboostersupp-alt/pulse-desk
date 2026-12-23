// Intraday chart reads (1D, 5D, 1M) and the day sparklines, server side. Pure parts: src/lib/intraday.ts.
// Hosts: Yahoo's v8 chart and v7 spark (the same host and reader style as the daily chart's loadSeries) and Coinbase
// Exchange candles (the same host as the daily coin candles). One read per (source, symbol, span) is kept for every
// viewer of this server: 30 s for 1D, 2 min for 5D, 10 min for 1M. A refusal (403, 418, 429, 451 or an HTML
// challenge) pauses that host for these reads until the next UTC day; no other host is asked instead.
import { createServerFn } from "@tanstack/react-start";
import { ADDED_FX, KRAKEN_PAIRS, VENUE_PAIRS } from "@/lib/market-lists";
import { VENUE_NAME, venueIntradayUrl } from "@/lib/venue-coins";
import { yahooFxSymbol } from "@/lib/market-address";
import {
  OFF_COINBASE_MINUTES,
  SPAN_SPEC,
  badPrintCount,
  SPARK_CACHE_MS,
  SPARK_MAX,
  IntradayCache,
  coinbaseCandleUrl,
  coinbaseWindows,
  intradayKey,
  isIntradaySpan,
  isRefusalStatus,
  krakenIntradayUrl,
  ohlcBars,
  parseKrakenOhlc,
  mergeBars,
  parseCoinbaseCandles,
  parseSpark,
  parseYahooIntraday,
  pauseUntil,
  sparkUrl,
  yahooIntradayUrl,
  type IntradayBar,
  type IntradaySource,
  type IntradaySpan,
  type MarketKind,
} from "@/lib/intraday";

export type IntradaySeries = {
  id: string;
  span: IntradaySpan;
  source: IntradaySource;
  bars: IntradayBar[];
  barMs: number;
  /** 1D: the previous session's close (stocks, futures, currencies) or the price 24 hours ago (coins). */
  prevClose: number | null;
  prevCloseWord: string;
  timezone: string | null;
  /** When the source was read (ms); every viewer in the cache window gets the same read. */
  readAt: number;
  badPrints: number;
  /** Bars are marked by session (stocks and funds on 1D). */
  sessions: boolean;
};

const UA = "Mozilla/5.0 (compatible; PulseDesk/1.0)";
const paused = new Map<string, number>();
const cache = new IntradayCache<IntradaySeries>();

class Refused extends Error {}

async function getJson(url: string, ms = 12000): Promise<unknown> {
  const host = new URL(url).host;
  const until = paused.get(host);
  if (until != null && Date.now() < until) throw new Refused(`${host} refused an earlier read; paused until ${new Date(until).toISOString().slice(0, 16).replace("T", " ")} UTC`);
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(ms) });
  if (isRefusalStatus(res.status)) {
    paused.set(host, pauseUntil(Date.now()));
    throw new Refused(`${host} answered ${res.status}; paused for today`);
  }
  if (!res.ok) throw new Error(`Upstream ${res.status}`);
  const text = await res.text();
  if (/^\s*</.test(text)) {
    paused.set(host, pauseUntil(Date.now()));
    throw new Refused(`${host} sent a page instead of data (a challenge); paused for today`);
  }
  return JSON.parse(text) as unknown;
}

const FX_YAHOO = new Map(ADDED_FX.map((c) => [c.id, c.yahoo]));
/** The Yahoo symbol a market's chart reads, the same mapping as the daily chart's loadSeries (coins read Coinbase, not Yahoo). */
function yahooSymbol(id: string, kind: MarketKind): string {
  return kind === "fx" ? yahooFxSymbol(id, FX_YAHOO) : id;
}

async function readYahoo(id: string, kind: MarketKind, span: IntradaySpan, now: number): Promise<IntradaySeries> {
  const sessions = kind === "equity" && span === "1D";
  const parsed = parseYahooIntraday(await getJson(yahooIntradayUrl(yahooSymbol(id, kind), span, kind)), span, sessions);
  if (!parsed || !parsed.bars.length) throw new Error("Yahoo sent no intraday bars for this symbol");
  return { id, span, source: "Yahoo", bars: parsed.bars, barMs: SPAN_SPEC[span].barMs, prevClose: parsed.prevClose, prevCloseWord: "previous close", timezone: parsed.timezone, readAt: now, badPrints: badPrintCount(parsed.dropped), sessions };
}

/**
 * A coin's candles from Coinbase. The first read walks the whole span (up to five requests of 300 candles); while
 * a kept read is under 15 minutes old, a refresh asks only for the candles since its newest bar (one request).
 */
async function readCoinbase(id: string, span: IntradaySpan, now: number, kept: { at: number; value: IntradaySeries } | null): Promise<IntradaySeries> {
  const spec = SPAN_SPEC[span];
  const incremental = kept && now - kept.at < 15 * 60_000 && kept.value.bars.length > 0;
  const since = incremental ? kept.value.bars[kept.value.bars.length - 1].t - spec.barMs : undefined;
  const windows = coinbaseWindows(span, now, since);
  let bars: IntradayBar[] = incremental ? kept.value.bars : [];
  let badPrints = incremental ? kept.value.badPrints : 0;
  for (const w of windows) {
    const got = parseCoinbaseCandles(await getJson(coinbaseCandleUrl(id, span, w)));
    badPrints += badPrintCount(got.dropped);
    bars = mergeBars(bars, got.bars, now - spec.coinWindowMs);
  }
  if (!bars.length) throw new Error("Coinbase sent no candles for this coin");
  const first = bars[0];
  return { id, span, source: "Coinbase", bars, barMs: spec.coinbaseGranularity * 1000, prevClose: span === "1D" ? (first.o ?? first.c) : null, prevCloseWord: "24 hours ago", timezone: "UTC", readAt: now, badPrints, sessions: false };
}

/** A coin's intraday series from bars its own venue sent: the span's window cut, the first bar's open as "24 hours ago". */
function offCoinbaseSeries(id: string, span: IntradaySpan, source: IntradaySource, got: { bars: IntradayBar[]; dropped: Parameters<typeof badPrintCount>[0] }, now: number): IntradaySeries {
  const bars = got.bars.filter((b) => b.t >= now - SPAN_SPEC[span].coinWindowMs);
  if (!bars.length) throw new Error(`${source} sent no candles for this coin`);
  const first = bars[0];
  return { id, span, source, bars, barMs: OFF_COINBASE_MINUTES[span] * 60_000, prevClose: span === "1D" ? (first.o ?? first.c) : null, prevCloseWord: "24 hours ago", timezone: "UTC", readAt: now, badPrints: badPrintCount(got.dropped), sessions: false };
}

/** A Kraken coin's candles (Coinbase does not carry it): one request, 5-minute, 30-minute or 4-hour bars by span. */
async function readKraken(id: string, pair: string, span: IntradaySpan, now: number): Promise<IntradaySeries> {
  return offCoinbaseSeries(id, span, "Kraken", parseKrakenOhlc(await getJson(krakenIntradayUrl(pair, span))), now);
}

/** A coin from a further exchange: that venue's own candles through its polite reader (one request, 300 bars at most). */
async function readVenue(id: string, v: { venue: import("@/lib/venue-coins").CoinVenue; pair: string }, span: IntradaySpan, now: number): Promise<IntradaySeries> {
  const minutes = OFF_COINBASE_MINUTES[span];
  const count = Math.ceil(SPAN_SPEC[span].coinWindowMs / (minutes * 60_000)) + 2;
  const { venueReader } = await import("@/lib/venue-coins.server");
  const raw = await venueReader.venueCandlesAt(v.venue, venueIntradayUrl(v.venue, v.pair, minutes, now, count), minutes * 60_000);
  return offCoinbaseSeries(id, span, VENUE_NAME[v.venue] as IntradaySource, ohlcBars(raw), now);
}

export async function intradaySeries(id: string, kind: MarketKind, span: IntradaySpan): Promise<IntradaySeries> {
  const venue = kind === "crypto" ? VENUE_PAIRS.get(id) : undefined;
  const kraken = kind === "crypto" && !venue ? KRAKEN_PAIRS.get(id) : undefined;
  const source: IntradaySource = venue ? (VENUE_NAME[venue.venue] as IntradaySource) : kraken ? "Kraken" : kind === "crypto" ? "Coinbase" : "Yahoo";
  const key = intradayKey(source, id, span);
  const now = Date.now();
  const hit = cache.fresh(key, span, now);
  if (hit) return hit;
  return cache.share(key, async () => {
    const at = Date.now();
    const value = venue ? await readVenue(id, venue, span, at) : kraken ? await readKraken(id, kraken.pair, span, at) : source === "Coinbase" ? await readCoinbase(id, span, at, cache.any(key)) : await readYahoo(id, kind, span, at);
    cache.set(key, value, at);
    return value;
  });
}

export const loadIntraday = createServerFn({ method: "POST" })
  .validator((input: { id: string; kind: MarketKind; span: IntradaySpan }) => {
    if (!input || typeof input.id !== "string" || !/^[A-Za-z0-9^=._-]{1,24}$/.test(input.id)) throw new Error("Bad symbol");
    if (!["equity", "crypto", "fx", "futures"].includes(input.kind)) throw new Error("Bad kind");
    if (!isIntradaySpan(input.span)) throw new Error("Bad span");
    return input;
  })
  .handler(async ({ data }): Promise<IntradaySeries | { error: string }> => {
    try {
      return await intradaySeries(data.id, data.kind, data.span);
    } catch (e) {
      const why = e instanceof Error ? e.message : "The intraday read failed";
      // stocks6: a US stock's 1-day chart with no Yahoo bars draws Marketstack's 15-minute bars of the session instead,
      // labelled with their source (the plan's intraday part; kept ten minutes for every viewer; gated like every
      // Marketstack figure). Nothing else changes source.
      if (data.kind === "equity" && data.span === "1D") {
        const ms = await marketstackDay(data.id).catch(() => null);
        if (ms) return ms;
      }
      return { error: why };
    }
  });

async function marketstackDay(id: string): Promise<IntradaySeries | null> {
  const [{ getSql }, m, { lastClosedSession, newYorkNow, isSession }] = await Promise.all([import("@/lib/db"), import("@/lib/marketstack.server"), import("@/lib/nyse-calendar")]);
  const now = Date.now();
  const ny = newYorkNow(now);
  // The session to draw: today's once New York is past its open, else the last closed session.
  const day = ny.minute >= 9 * 60 + 30 && isSession(ny.day) ? ny.day : lastClosedSession(now, 15);
  const sql = await getSql();
  const got = await m.marketstackDayBars(sql, id, day);
  if (!got.shown || got.bars.length < 2) return null;
  const bars = got.bars.map((b) => ({ t: b.t, c: b.c, ...(b.o != null ? { o: b.o } : {}), ...(b.h != null ? { h: b.h } : {}), ...(b.l != null ? { l: b.l } : {}), ...(b.v != null ? { v: b.v } : {}) }));
  return { id, span: "1D", source: "Marketstack", bars, barMs: 15 * 60_000, prevClose: null, prevCloseWord: "previous close", timezone: "America/New_York", readAt: now, badPrints: 0, sessions: false };
}

/** The Live tab's tiles and the Today strip: one batched Yahoo spark read of the day's 5-minute closes, kept a minute. */
export const DAY_SPARK_SYMBOLS = ["ES=F", "NQ=F", "YM=F", "SPY", "QQQ", "DIA", "IWM", "^VIX", "^TNX", "DX-Y.NYB", "CL=F", "GC=F", "BTC-USD", "ETH-USD", "ZN=F", "XAUUSD=X"] as const;
export type DaySparks = { at: number; sparks: Record<string, { closes: number[]; prevClose: number | null; at: number | null }>; error: string | null };
let sparkKept: DaySparks | null = null;
let sparkFlight: Promise<DaySparks> | null = null;

export const loadDaySparks = createServerFn({ method: "GET" }).handler(async (): Promise<DaySparks> => {
  const now = Date.now();
  if (sparkKept && now - sparkKept.at < SPARK_CACHE_MS) return sparkKept;
  sparkFlight ??= (async () => {
    try {
      const sparks = parseSpark(await getJson(sparkUrl(DAY_SPARK_SYMBOLS.slice(0, SPARK_MAX))));
      sparkKept = { at: Date.now(), sparks, error: null };
    } catch (e) {
      sparkKept = { at: Date.now(), sparks: sparkKept?.sparks ?? {}, error: e instanceof Error ? e.message : "read failed" };
    }
    return sparkKept;
  })().finally(() => {
    sparkFlight = null;
  });
  return sparkFlight;
});
