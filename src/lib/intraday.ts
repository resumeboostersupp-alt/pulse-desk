// Intraday charts (owner 2026-12-07: "We also need live charts"): the pure parts, tested in intraday.test.ts.
//   SPAN_SPEC                 what each intraday span reads (bar size, Yahoo interval and range, Coinbase granularity, cache age)
//   parseYahooIntraday        Yahoo's v8 chart answer at 1m/5m/30m: bad prints out, gaps kept as gaps, the live row folded
//                             into its bar, each bar marked pre-market / regular / after-hours / overnight
//   parseCoinbaseCandles      Coinbase Exchange candles ([time, low, high, open, close, volume], newest first)
//   coinbaseWindows           the request windows (300 candles at most each) that cover a span
//   applyTick / reconcile     the live bar builder: a streamed tick moves the newest bar or starts the next one
//   IntradayCache             one read per (source, symbol, span) for all viewers, with each span's age
//   initialSpan               which span a chart opens on
// Nothing here reads the network or the clock; the caller passes both in.
import { cleanBars, parseYahooDaily, quoteCheck, type DroppedBar } from "./price-quality.ts";
import { isMarketOpen } from "./nyse-calendar.ts";

export type IntradaySpan = "1D" | "5D" | "1M";
export const INTRADAY_SPANS: readonly IntradaySpan[] = ["1D", "5D", "1M"];
export type MarketKind = "equity" | "crypto" | "fx" | "futures";
/** The trading session a bar (or tick) belongs to. Regular hours for anything without sessions (coins, currencies, futures). */
export type IntraSession = "pre" | "regular" | "post" | "overnight";
export type IntradayBar = { t: number; c: number; o?: number; h?: number; l?: number; v?: number; s?: IntraSession; /** Built in this browser from streamed ticks, not yet confirmed by a fetched bar. */ live?: boolean };
export type IntradaySource = "Yahoo" | "Coinbase" | "Marketstack" | "Kraken" | "OKX" | "KuCoin" | "Gate.io" | "Bitstamp" | "Crypto.com";

export type SpanSpec = {
  /** One bar's length, ms. */
  barMs: number;
  /** How the bar is named on screen ("1-minute"). */
  barWord: string;
  yahooInterval: string;
  yahooRange: string;
  /** Coinbase candle granularity in seconds. Coinbase offers only 60, 300, 900, 3600, 21600 and 86400 (it answers
   *  "Unsupported granularity" to 1800), so a coin's 1M chart is hourly bars. */
  coinbaseGranularity: number;
  /** How far back a coin's chart reaches (Coinbase has no session to cut on). */
  coinWindowMs: number;
  /** How long the server keeps one read for every viewer. */
  cacheMs: number;
  /** How often an open chart asks the server again. */
  refetchMs: number;
  /** Streamed ticks move the newest bar. */
  live: boolean;
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const SPAN_SPEC: Record<IntradaySpan, SpanSpec> = {
  "1D": { barMs: MIN, barWord: "1-minute", yahooInterval: "1m", yahooRange: "1d", coinbaseGranularity: 60, coinWindowMs: DAY, cacheMs: 30_000, refetchMs: 60_000, live: true },
  "5D": { barMs: 5 * MIN, barWord: "5-minute", yahooInterval: "5m", yahooRange: "5d", coinbaseGranularity: 300, coinWindowMs: 5 * DAY, cacheMs: 2 * MIN, refetchMs: 2 * MIN, live: true },
  "1M": { barMs: 30 * MIN, barWord: "30-minute", yahooInterval: "30m", yahooRange: "1mo", coinbaseGranularity: 3600, coinWindowMs: 30 * DAY, cacheMs: 10 * MIN, refetchMs: 10 * MIN, live: false },
};

/** "1-minute", "5-minute", "30-minute", "1-hour": a bar's length in words. */
export function barWordOf(ms: number): string {
  return ms >= HOUR && ms % HOUR === 0 ? `${ms / HOUR}-hour` : `${Math.round(ms / MIN)}-minute`;
}

/** A null row is a gap, not a bad print: only spikes and repeated times are counted as bad prints. */
export const badPrintCount = (dropped: readonly DroppedBar[]): number => dropped.filter((d) => d.why !== "not a price").length;

export const isIntradaySpan = (x: unknown): x is IntradaySpan => x === "1D" || x === "5D" || x === "1M";

// ------------------------------------------------------------------ Yahoo

/** The Yahoo v8 chart address for a span. Stocks and funds on 1D include pre-market, after-hours (and overnight where Yahoo has it). */
export function yahooIntradayUrl(symbol: string, span: IntradaySpan, kind: MarketKind): string {
  const s = SPAN_SPEC[span];
  const prePost = kind === "equity" && span === "1D" ? "&includePrePost=true" : "";
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${s.yahooInterval}&range=${s.yahooRange}${prePost}`;
}

type Period = { start?: number; end?: number };
type Periods = { pre?: Period[]; regular?: Period[]; post?: Period[] };

/** Yahoo sends trading periods as an object of periods or as arrays of arrays of them; both read to flat lists. */
function periodsOf(meta: Record<string, unknown> | undefined): Periods | null {
  const flat = (x: unknown): Period[] => (Array.isArray(x) ? (x.flat(2) as unknown[]).filter((p): p is Period => !!p && typeof p === "object") : x && typeof x === "object" ? [x as Period] : []);
  const tp = meta?.tradingPeriods as unknown;
  if (tp && typeof tp === "object" && !Array.isArray(tp) && ("pre" in tp || "post" in tp)) {
    const o = tp as Record<string, unknown>;
    return { pre: flat(o.pre), regular: flat(o.regular), post: flat(o.post) };
  }
  const cur = meta?.currentTradingPeriod as Record<string, unknown> | undefined;
  if (cur && typeof cur === "object") return { pre: flat(cur.pre), regular: flat(cur.regular), post: flat(cur.post) };
  return null;
}

const inside = (tSec: number, list: Period[] | undefined) => (list ?? []).some((p) => typeof p.start === "number" && typeof p.end === "number" && p.end > p.start && tSec >= p.start && tSec < p.end);

/** The session a bar's start (seconds) falls in. Outside every listed period is "overnight". */
export function sessionAt(tSec: number, periods: Periods | null): IntraSession {
  if (!periods) return "regular";
  if (inside(tSec, periods.regular)) return "regular";
  if (inside(tSec, periods.pre)) return "pre";
  if (inside(tSec, periods.post)) return "post";
  return "overnight";
}

export type IntradayParse = {
  bars: IntradayBar[];
  dropped: DroppedBar[];
  /** The close before this chart's first day (the 1D reference line); null when the answer gave none. */
  prevClose: number | null;
  price: number | null;
  time: number | null;
  timezone: string | null;
};

/**
 * Yahoo's intraday chart answer. Bars come through the shared bad-print filter (price-quality.ts): no close of zero
 * or below, a null row is a gap (left out, never filled), no repeated times, no spike five times both neighbours.
 * Yahoo's newest row is often the live trade, stamped off the bar boundary; it is folded into the bar it falls in.
 * With `sessions`, each bar is marked by Yahoo's own pre-market, regular and after-hours periods; anything outside
 * them is overnight.
 */
export function parseYahooIntraday(raw: unknown, span: IntradaySpan, sessions: boolean): IntradayParse | null {
  const parsed = parseYahooDaily(raw);
  if (!parsed) return null;
  const barMs = SPAN_SPEC[span].barMs;
  const meta = (raw as { chart?: { result?: Array<{ meta?: Record<string, unknown> }> } }).chart?.result?.[0]?.meta;
  const periods = sessions ? periodsOf(meta) : null;
  const out: IntradayBar[] = [];
  for (const b of parsed.bars) {
    const start = Math.floor(b.t / barMs) * barMs;
    const prev = out[out.length - 1];
    if (prev && prev.t === start) {
      // The live row: it moves the bar it belongs to and never opens a bar of its own.
      prev.c = b.c;
      prev.h = Math.max(prev.h ?? prev.c, b.h ?? b.c);
      prev.l = Math.min(prev.l ?? prev.c, b.l ?? b.c);
      // The live row's volume is not a bar's volume; the bar keeps its own.
      continue;
    }
    if (prev && start < prev.t) continue;
    const bar: IntradayBar = { t: start, c: b.c };
    if (b.o != null) bar.o = b.o;
    if (b.h != null) bar.h = b.h;
    if (b.l != null) bar.l = b.l;
    if (b.v != null && b.t === start) bar.v = b.v;
    if (sessions) bar.s = sessionAt(start / 1000, periods);
    out.push(bar);
  }
  return { bars: out, dropped: parsed.dropped, prevClose: parsed.previousClose, price: parsed.price, time: parsed.time, timezone: parsed.timezone };
}

// ------------------------------------------------------------------ Coinbase

/** Coinbase Exchange candles, any granularity: [time s, low, high, open, close, volume], newest first on the wire. */
export function parseCoinbaseCandles(raw: unknown): { bars: IntradayBar[]; dropped: DroppedBar[] } {
  if (!Array.isArray(raw)) return { bars: [], dropped: [] };
  const rows: IntradayBar[] = [];
  for (const row of raw as unknown[]) {
    if (!Array.isArray(row)) continue;
    const [t, l, h, o, c, v] = row as unknown[];
    if (typeof t !== "number" || !Number.isFinite(t)) continue;
    const close = typeof c === "number" ? c : NaN;
    const bar: IntradayBar = { t: t * 1000, c: close };
    if (typeof h === "number" && typeof l === "number" && h > 0 && l > 0 && close > 0) {
      bar.h = Math.max(h, close);
      bar.l = Math.min(l, close);
      if (typeof o === "number" && o > 0) bar.o = Math.min(bar.h, Math.max(bar.l, o));
    }
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) bar.v = v;
    rows.push(bar);
  }
  const cleaned = cleanBars(rows);
  return { bars: cleaned.bars, dropped: cleaned.dropped };
}

/** Coinbase answers at most 300 candles a request: the windows (ISO start, end), newest first, that cover a span ending now. */
export function coinbaseWindows(span: IntradaySpan, now: number, sinceT?: number): Array<{ start: string; end: string }> {
  const s = SPAN_SPEC[span];
  const step = s.coinbaseGranularity * 1000;
  const end = Math.floor(now / step) * step + step;
  const from = Math.max(end - s.coinWindowMs - step, sinceT ?? -Infinity);
  const out: Array<{ start: string; end: string }> = [];
  for (let hi = end; hi > from; hi -= 299 * step) {
    const lo = Math.max(from, hi - 299 * step);
    out.push({ start: new Date(lo).toISOString(), end: new Date(hi).toISOString() });
  }
  return out;
}

export function coinbaseCandleUrl(id: string, span: IntradaySpan, w: { start: string; end: string }): string {
  return `https://api.exchange.coinbase.com/products/${encodeURIComponent(id)}/candles?granularity=${SPAN_SPEC[span].coinbaseGranularity}&start=${encodeURIComponent(w.start)}&end=${encodeURIComponent(w.end)}`;
}

// ------------------------------------------------------------------ coins Coinbase does not carry

/**
 * A coin read from Kraken or a further exchange (OKX, KuCoin, Gate.io, Bitstamp, Crypto.com): the bar size, in
 * minutes, that covers each span's window in one request of 300 bars at most (every one of those venues offers
 * 5-minute, 30-minute and 4-hour bars). Coinbase 404s for these coins, so their intraday chart reads their own venue.
 */
export const OFF_COINBASE_MINUTES: Record<IntradaySpan, 5 | 30 | 240> = { "1D": 5, "5D": 30, "1M": 240 };

/** Kraken's OHLC address at a span's bar size (it answers the newest 720 bars). */
export function krakenIntradayUrl(pair: string, span: IntradaySpan): string {
  return `https://api.kraken.com/0/public/OHLC?pair=${encodeURIComponent(pair)}&interval=${OFF_COINBASE_MINUTES[span]}`;
}

/** Kraken OHLC rows ([time s, open, high, low, close, vwap, volume, count], oldest first; numbers as strings). */
export function parseKrakenOhlc(raw: unknown): { bars: IntradayBar[]; dropped: DroppedBar[] } {
  const rows = Object.entries((raw as { result?: Record<string, unknown> })?.result ?? {}).find(([key]) => key !== "last")?.[1];
  if (!Array.isArray(rows)) return { bars: [], dropped: [] };
  return ohlcBars((rows as unknown[]).filter(Array.isArray).map((row) => {
    const [t, o, h, l, c, , v] = (row as Array<string | number>).map(Number);
    return { t: t * 1000, o, h, l, c, v };
  }));
}

/** Rows of numbers (NaN or null where a venue sent none) to cleaned bars, oldest first. */
export function ohlcBars(rows: ReadonlyArray<{ t: number; o: number | null; h: number | null; l: number | null; c: number; v: number | null }>): { bars: IntradayBar[]; dropped: DroppedBar[] } {
  const out: IntradayBar[] = [];
  for (const r of rows) {
    if (!Number.isFinite(r.t) || !(r.c > 0)) continue;
    const bar: IntradayBar = { t: r.t, c: r.c };
    if (r.h != null && r.l != null && r.h > 0 && r.l > 0) {
      bar.h = Math.max(r.h, r.c);
      bar.l = Math.min(r.l, r.c);
      if (r.o != null && r.o > 0) bar.o = Math.min(bar.h, Math.max(bar.l, r.o));
    }
    if (r.v != null && Number.isFinite(r.v) && r.v >= 0) bar.v = r.v;
    out.push(bar);
  }
  out.sort((a, b) => a.t - b.t);
  const cleaned = cleanBars(out);
  return { bars: cleaned.bars, dropped: cleaned.dropped };
}

/** Old bars and a newer read of the same series: the newer read wins wherever both have a bar; bars before `fromT` are cut. */
export function mergeBars(old: readonly IntradayBar[], fresh: readonly IntradayBar[], fromT = -Infinity): IntradayBar[] {
  const by = new Map<number, IntradayBar>();
  for (const b of old) by.set(b.t, b);
  for (const b of fresh) by.set(b.t, b);
  return [...by.values()].filter((b) => b.t >= fromT).sort((a, b) => a.t - b.t);
}

// ------------------------------------------------------------------ live ticks

export type Tick = { price: number; asOf: number; session?: number | null };
export type LiveBars = { bars: IntradayBar[]; /** The newest trade time already in the bars, ms. */ lastTickAt: number };

const SESSION_OF: Record<number, IntraSession> = { 0: "pre", 1: "regular", 2: "post", 3: "overnight" };

/**
 * One streamed tick into the bars. Pure; returns the same object when the tick changes nothing.
 * - A tick older than the newest bar's start is ignored (that bar is closed; the next fetch carries it).
 * - A tick in the newest bar moves its high and low; it moves the close only if it is the newest trade seen
 *   (ticks can arrive out of order across a reconnect or from two feeds).
 * - A tick past the bar's end starts the next bar at its own boundary (open = high = low = close = the tick). Built
 *   bars carry no volume: volume comes only from fetched bars.
 * - A price that fails the bad-print check against the newest close (five times or a fifth) is ignored.
 */
export function applyTick(state: LiveBars, tick: Tick, barMs: number): LiveBars {
  const last = state.bars[state.bars.length - 1];
  if (!last || !(tick.price > 0) || !Number.isFinite(tick.asOf)) return state;
  if (!quoteCheck(tick.price, last.c).ok) return state;
  const start = Math.floor(tick.asOf / barMs) * barMs;
  if (start < last.t) return state;
  if (start === last.t) {
    const newer = tick.asOf >= state.lastTickAt;
    const h = Math.max(last.h ?? last.c, tick.price);
    const l = Math.min(last.l ?? last.c, tick.price);
    const c = newer ? tick.price : last.c;
    if (h === last.h && l === last.l && c === last.c) return { bars: state.bars, lastTickAt: Math.max(state.lastTickAt, tick.asOf) };
    const bars = state.bars.slice(0, -1);
    bars.push({ ...last, o: last.o ?? last.c, h, l, c });
    return { bars, lastTickAt: Math.max(state.lastTickAt, tick.asOf) };
  }
  const bar: IntradayBar = { t: start, o: tick.price, h: tick.price, l: tick.price, c: tick.price, live: true };
  const s = tick.session != null ? SESSION_OF[tick.session] : undefined;
  if (s && last.s) bar.s = s;
  else if (last.s) bar.s = last.s;
  return { bars: [...state.bars, bar], lastTickAt: Math.max(state.lastTickAt, tick.asOf) };
}

/** A fresh fetch replaces the bars it covers; bars built from ticks after its newest bar are kept. */
export function reconcile(fetched: readonly IntradayBar[], built: readonly IntradayBar[]): IntradayBar[] {
  const newest = fetched.length ? fetched[fetched.length - 1].t : -Infinity;
  return [...fetched, ...built.filter((b) => b.t > newest)];
}

/** The badge beside the chart: "Live · 4s · Pyth" while ticks arrive, "Last print · 3:59 PM" after a minute without one. */
export const LIVE_GAP_MS = 60_000;
export function liveBadge(lastTickReceivedAt: number | null, lastTickAsOf: number | null, now: number, source: string | null, fmtTime: (ms: number) => string): { live: boolean; text: string } {
  if (lastTickReceivedAt == null || lastTickAsOf == null || now - lastTickReceivedAt > LIVE_GAP_MS) return { live: false, text: lastTickAsOf != null ? `Last print · ${fmtTime(lastTickAsOf)}` : "Waiting for the first print" };
  const secs = Math.max(0, Math.round((now - lastTickReceivedAt) / 1000));
  return { live: true, text: `Live · ${secs}s${source ? ` · ${source}` : ""}` };
}

// ------------------------------------------------------------------ cache

export type CacheEntry<T> = { at: number; value: T };

/** The cache key: one read per source, symbol and span, shared by every viewer of the server. */
export const intradayKey = (source: IntradaySource, symbol: string, span: IntradaySpan) => `${source}:${symbol.toUpperCase()}:${span}`;

/** One process's intraday reads, each kept for its span's age (30 s for 1D, 2 min for 5D, 10 min for 1M). */
export class IntradayCache<T> {
  private map = new Map<string, CacheEntry<T>>();
  private inflight = new Map<string, Promise<T>>();
  private max: number;
  constructor(max = 400) {
    this.max = max;
  }
  /** A kept read still within its span's age, or null. */
  fresh(key: string, span: IntradaySpan, now: number): T | null {
    const e = this.map.get(key);
    return e && now - e.at < SPAN_SPEC[span].cacheMs && now >= e.at ? e.value : null;
  }
  /** A kept read of any age (for an incremental refresh). */
  any(key: string): CacheEntry<T> | null {
    return this.map.get(key) ?? null;
  }
  set(key: string, value: T, now: number): void {
    this.map.delete(key);
    this.map.set(key, { at: now, value });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
  /** One read at a time per key: viewers arriving while it runs share its answer. */
  share(key: string, fill: () => Promise<T>): Promise<T> {
    const cur = this.inflight.get(key);
    if (cur) return cur;
    const p = fill().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }
  size(): number {
    return this.map.size;
  }
}

// ------------------------------------------------------------------ host pause

/**
 * A host that answers 403, 418, 429 or 451 (or an HTML challenge) is not asked again by this server until the next
 * UTC day. The chart then says so; it never switches to another host.
 */
export const isRefusalStatus = (status: number) => status === 403 || status === 418 || status === 429 || status === 451;
export function pauseUntil(now: number): number {
  return Math.floor(now / DAY) * DAY + DAY;
}

// ------------------------------------------------------------------ span choice and labels

/** The chart's opening span: the viewer's last choice; else 1D for coins, currencies and futures, and for stocks while US stocks trade; else the daily default. */
export function initialSpan(kind: MarketKind, now: number, stored: string | null | undefined): IntradaySpan | number | null {
  if (stored) {
    if (isIntradaySpan(stored)) return stored;
    const n = Number(stored);
    if ([60, 120, 250, 500, 1260, 2520].includes(n)) return n;
  }
  if (kind !== "equity") return "1D";
  return isMarketOpen(now) ? "1D" : null;
}

export const SPAN_STORE_KEY = "pulse-desk:chart-span";

/** The time zone a chart's axis is drawn in, and its short label: US markets in Eastern, coins in UTC, others in their market's own zone. */
export function zoneFor(kind: MarketKind, timezone: string | null | undefined): { tz: string; label: string } {
  if (kind === "crypto") return { tz: "UTC", label: "UTC" };
  const tz = timezone || "America/New_York";
  if (tz === "America/New_York") return { tz, label: "ET" };
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName");
    return { tz, label: part?.value ?? tz };
  } catch {
    return { tz: "UTC", label: "UTC" };
  }
}

/** The start of each new local day in the bars (the 5D chart's separators), after the first. */
export function dayStarts(bars: readonly { t: number }[], tz: string): number[] {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const out: number[] = [];
  let prev: string | null = null;
  for (const b of bars) {
    const d = f.format(new Date(b.t));
    if (prev != null && d !== prev) out.push(b.t);
    prev = d;
  }
  return out;
}

/**
 * The newest day's previous session close on a multi-day intraday chart (charts-d: the 5D chart's dashed line): the
 * last regular-hours bar before the newest day's first bar. Bars without session marks count as regular. Null when
 * the bars hold one day only or the day before has no regular bar.
 */
export function previousSessionClose(bars: readonly IntradayBar[], tz: string): { t: number; c: number } | null {
  const starts = dayStarts(bars, tz);
  const newest = starts.at(-1);
  if (newest == null) return null;
  for (let i = bars.length - 1; i >= 0; i--) {
    const b = bars[i];
    if (b.t >= newest) continue;
    if ((b.s == null || b.s === "regular") && Number.isFinite(b.c) && b.c > 0) return { t: b.t, c: b.c };
  }
  return null;
}

/**
 * Whether a streamed tick should make the chart re-read its bars now (charts-d, feeds4 audit item 12): the tick follows
 * a silence longer than two bars (a dropped socket, a sleeping laptop), and no backfill was asked within the last bar.
 * `prevTickAt` 0 = the first tick.
 */
export function backfillDue(prevTickAt: number, tickAt: number, lastBackfillAt: number, barMs: number): boolean {
  if (!prevTickAt) return false;
  return tickAt - prevTickAt > 2 * barMs && tickAt - lastBackfillAt >= barMs;
}

/** Runs of consecutive bars outside regular hours, for shading: [from, to) in ms with their session. */
export function sessionBands(bars: readonly IntradayBar[], barMs: number): Array<{ from: number; to: number; s: Exclude<IntraSession, "regular"> }> {
  const out: Array<{ from: number; to: number; s: Exclude<IntraSession, "regular"> }> = [];
  for (const b of bars) {
    if (!b.s || b.s === "regular") continue;
    const cur = out[out.length - 1];
    if (cur && cur.s === b.s && b.t - cur.to <= barMs * 30) cur.to = b.t + barMs;
    else out.push({ from: b.t, to: b.t + barMs, s: b.s });
  }
  return out;
}

export const SESSION_NAME: Record<Exclude<IntraSession, "regular">, string> = { pre: "Pre-market", post: "After hours", overnight: "Overnight" };

// ------------------------------------------------------------------ day sparklines

/** The day sparkline symbols, read together in one Yahoo spark request (Yahoo answers 20 symbols a request). */
export const SPARK_MAX = 20;
export const SPARK_CACHE_MS = 60_000;
export function sparkUrl(symbols: readonly string[]): string {
  return `https://query1.finance.yahoo.com/v7/finance/spark?symbols=${symbols.slice(0, SPARK_MAX).map((s) => encodeURIComponent(s)).join(",")}&range=1d&interval=5m`;
}

/** Yahoo's spark answer: each symbol's 5-minute closes for the day (nulls left out) and its previous close. */
export function parseSpark(raw: unknown): Record<string, { closes: number[]; prevClose: number | null; at: number | null }> {
  const out: Record<string, { closes: number[]; prevClose: number | null; at: number | null }> = {};
  const rows = (raw as { spark?: { result?: Array<{ symbol?: string; response?: Array<{ meta?: { chartPreviousClose?: number; previousClose?: number }; timestamp?: number[]; indicators?: { quote?: Array<{ close?: Array<number | null> }> } }> }> } })?.spark?.result ?? [];
  for (const row of rows) {
    const r = row?.response?.[0];
    if (!row?.symbol || !r) continue;
    const closes = (r.indicators?.quote?.[0]?.close ?? []).filter((c): c is number => typeof c === "number" && Number.isFinite(c) && c > 0);
    const cleaned = cleanBars(closes.map((c, i) => ({ t: i, c }))).bars.map((b) => b.c);
    const prev = r.meta?.chartPreviousClose ?? r.meta?.previousClose;
    const ts = r.timestamp ?? [];
    out[row.symbol] = { closes: cleaned, prevClose: typeof prev === "number" && prev > 0 ? prev : null, at: ts.length ? ts[ts.length - 1] * 1000 : null };
  }
  return out;
}
