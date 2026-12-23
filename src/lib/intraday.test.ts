// Intraday charts: Yahoo and Coinbase parsing, the live tick-into-bar builder, the cache, the span choice. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IntradayCache,
  SPAN_SPEC,
  applyTick,
  badPrintCount,
  barWordOf,
  coinbaseWindows,
  dayStarts,
  initialSpan,
  intradayKey,
  isRefusalStatus,
  liveBadge,
  mergeBars,
  parseCoinbaseCandles,
  parseSpark,
  parseYahooIntraday,
  pauseUntil,
  reconcile,
  sessionAt,
  sessionBands,
  yahooIntradayUrl,
  type IntradayBar,
  type LiveBars,
} from "./intraday.ts";

const MIN = 60_000;
// Monday 2026-12-07: pre 4:00 (09:00 UTC), regular 9:30 (14:30 UTC) to 16:00 (21:00 UTC), post to 20:00 (01:00 UTC).
const PRE = Date.UTC(2026, 11, 7, 9, 0) / 1000;
const OPEN = Date.UTC(2026, 11, 7, 14, 30) / 1000;
const CLOSE = Date.UTC(2026, 11, 7, 21, 0) / 1000;
const POST_END = Date.UTC(2026, 11, 8, 1, 0) / 1000;

function yahoo(stamps: number[], closes: Array<number | null>, meta: Record<string, unknown> = {}) {
  return {
    chart: {
      result: [
        {
          meta: { chartPreviousClose: 100, regularMarketPrice: closes.filter((c) => c != null).at(-1), exchangeTimezoneName: "America/New_York", ...meta },
          timestamp: stamps,
          indicators: { quote: [{ close: closes, open: closes, high: closes.map((c) => (c == null ? null : c + 0.5)), low: closes.map((c) => (c == null ? null : c - 0.5)), volume: closes.map((c) => (c == null ? null : 1000)) }] },
        },
      ],
    },
  };
}

test("1D: bars are marked pre-market, regular and after hours from Yahoo's own periods", () => {
  const periods = { tradingPeriods: { pre: [[{ start: PRE, end: OPEN }]], regular: [[{ start: OPEN, end: CLOSE }]], post: [[{ start: CLOSE, end: POST_END }]] } };
  const stamps = [PRE, PRE + 60, OPEN, OPEN + 60, CLOSE, CLOSE + 60];
  const p = parseYahooIntraday(yahoo(stamps, [101, 101.2, 102, 102.5, 103, 103.1], periods), "1D", true)!;
  assert.deepEqual(p.bars.map((b) => b.s), ["pre", "pre", "regular", "regular", "post", "post"]);
  assert.equal(p.prevClose, 100);
  assert.equal(p.timezone, "America/New_York");
  assert.equal(p.bars[0].v, 1000);
});

test("1D: the currentTradingPeriod form works too, and a time outside every period is overnight", () => {
  const meta = { currentTradingPeriod: { pre: { start: PRE, end: OPEN }, regular: { start: OPEN, end: CLOSE }, post: { start: CLOSE, end: POST_END } } };
  const p = parseYahooIntraday(yahoo([PRE - 3600, OPEN + 120], [99, 100], meta), "1D", true)!;
  assert.deepEqual(p.bars.map((b) => b.s), ["overnight", "regular"]);
  assert.equal(sessionAt(OPEN, null), "regular");
});

test("a null row is a gap, left out and never filled", () => {
  const p = parseYahooIntraday(yahoo([OPEN, OPEN + 60, OPEN + 120, OPEN + 180], [100, null, 101, 102]), "1D", false)!;
  assert.deepEqual(p.bars.map((b) => b.t / 1000 - OPEN), [0, 120, 180]);
  assert.equal(p.bars[0].s, undefined);
});

test("Yahoo's live row (off the minute) is folded into its bar, not a bar of its own", () => {
  const p = parseYahooIntraday(yahoo([OPEN, OPEN + 60, OPEN + 84], [100, 101, 103]), "1D", false)!;
  assert.equal(p.bars.length, 2);
  assert.equal(p.bars[1].t, (OPEN + 60) * 1000);
  assert.equal(p.bars[1].c, 103);
  assert.equal(p.bars[1].h, 103.5);
  assert.equal(p.bars[1].v, 1000);
});

test("a one-bar spike five times both neighbours is a bad print", () => {
  const p = parseYahooIntraday(yahoo([OPEN, OPEN + 60, OPEN + 120], [100, 900, 101]), "1D", false)!;
  assert.deepEqual(p.bars.map((b) => b.c), [100, 101]);
  assert.equal(p.dropped.length, 1);
});

test("no result at all reads as null; the URL asks for pre and post only for a stock on 1D", () => {
  assert.equal(parseYahooIntraday({ chart: { result: null } }, "1D", true), null);
  assert.match(yahooIntradayUrl("AAPL", "1D", "equity"), /interval=1m&range=1d&includePrePost=true$/);
  assert.match(yahooIntradayUrl("ES=F", "1D", "futures"), /ES%3DF\?interval=1m&range=1d$/);
  assert.match(yahooIntradayUrl("AAPL", "5D", "equity"), /interval=5m&range=5d$/);
  assert.match(yahooIntradayUrl("EURUSD=X", "1M", "fx"), /interval=30m&range=1mo$/);
});

test("Coinbase candles: newest first on the wire, oldest first out, open clamped inside the range", () => {
  const raw = [
    [1800, 9, 11, 10, 10.5, 3],
    [1740, 9.5, 10, 12, 9.8, 2],
    [1680, 0, 0, 0, null, 0],
  ];
  const { bars, dropped } = parseCoinbaseCandles(raw);
  assert.deepEqual(bars.map((b) => b.t), [1740_000, 1800_000]);
  assert.equal(bars[0].o, 10);
  assert.equal(dropped.length, 1);
  assert.deepEqual(parseCoinbaseCandles({ message: "NotFound" }).bars, []);
});

test("Coinbase windows: at most 300 candles each, five for a day of minutes, one for a refresh", () => {
  const now = Date.UTC(2026, 11, 7, 15, 0, 30);
  const day = coinbaseWindows("1D", now);
  assert.equal(day.length, 5);
  for (const w of day) assert.ok((Date.parse(w.end) - Date.parse(w.start)) / MIN <= 299);
  assert.ok(Date.parse(day[day.length - 1].start) <= now - 24 * 60 * MIN);
  assert.equal(coinbaseWindows("1D", now, now - 10 * MIN).length, 1);
  // Coinbase has no 30-minute candles ("Unsupported granularity"): a coin's month is hourly, three requests.
  assert.equal(SPAN_SPEC["1M"].coinbaseGranularity, 3600);
  assert.equal(coinbaseWindows("1M", now).length, 3);
  assert.ok([60, 300, 900, 3600, 21600, 86400].includes(SPAN_SPEC["5D"].coinbaseGranularity));
  assert.equal(barWordOf(60_000), "1-minute");
  assert.equal(barWordOf(1_800_000), "30-minute");
  assert.equal(barWordOf(3_600_000), "1-hour");
});

test("a gap is not counted as a bad print", () => {
  assert.equal(badPrintCount([{ t: 1, c: null, why: "not a price" }, { t: 2, c: 9, why: "spike" }, { t: 3, c: 1, why: "repeated time" }]), 2);
});

test("mergeBars: the newer read wins and the window is cut", () => {
  const out = mergeBars([{ t: 1, c: 1 }, { t: 2, c: 2 }], [{ t: 2, c: 20 }, { t: 3, c: 3 }], 2);
  assert.deepEqual(out, [{ t: 2, c: 20 }, { t: 3, c: 3 }]);
});

// ------------------------------------------------------------------ ticks

const T0 = Date.UTC(2026, 11, 7, 15, 0);
const start = (): LiveBars => ({ bars: [{ t: T0, o: 100, h: 100.5, l: 99.5, c: 100, v: 500, s: "regular" }], lastTickAt: T0 + 10_000 });

test("a tick inside the newest bar moves its high, low and close", () => {
  const a = applyTick(start(), { price: 101, asOf: T0 + 20_000, session: 1 }, MIN);
  assert.deepEqual(a.bars[0], { t: T0, o: 100, h: 101, l: 99.5, c: 101, v: 500, s: "regular" });
  const b = applyTick(a, { price: 99, asOf: T0 + 30_000 }, MIN);
  assert.equal(b.bars[0].l, 99);
  assert.equal(b.bars[0].c, 99);
});

test("a tick past the boundary starts the next bar at its own boundary, with no volume", () => {
  const a = applyTick(start(), { price: 100.4, asOf: T0 + MIN + 2_000, session: 1 }, MIN);
  assert.equal(a.bars.length, 2);
  assert.deepEqual(a.bars[1], { t: T0 + MIN, o: 100.4, h: 100.4, l: 100.4, c: 100.4, live: true, s: "regular" });
  // A gap of minutes with no trade: the next bar starts where the tick falls, nothing is filled between.
  const b = applyTick(a, { price: 100.6, asOf: T0 + 5 * MIN + 1, session: 2 }, MIN);
  assert.equal(b.bars[2].t, T0 + 5 * MIN);
  assert.equal(b.bars[2].s, "post");
  // 5-minute bars use 5-minute boundaries.
  const c = applyTick(start(), { price: 100.2, asOf: T0 + 7 * MIN }, 5 * MIN);
  assert.equal(c.bars[1].t, T0 + 5 * MIN);
});

test("an out-of-order tick in the same bar moves high and low but not the close", () => {
  const a = applyTick(start(), { price: 100.2, asOf: T0 + 40_000 }, MIN);
  const b = applyTick(a, { price: 102, asOf: T0 + 30_000 }, MIN);
  assert.equal(b.bars[0].c, 100.2);
  assert.equal(b.bars[0].h, 102);
  assert.equal(b.lastTickAt, T0 + 40_000);
});

test("a tick older than the newest bar is ignored, and so is a bad print", () => {
  const s = start();
  assert.equal(applyTick(s, { price: 120, asOf: T0 - 1 }, MIN), s);
  assert.equal(applyTick(s, { price: 1000, asOf: T0 + 20_000 }, MIN), s);
  assert.equal(applyTick(s, { price: 0, asOf: T0 + 20_000 }, MIN), s);
  assert.equal(applyTick({ bars: [], lastTickAt: 0 }, { price: 1, asOf: T0 }, MIN).bars.length, 0);
});

test("coins carry no session on built bars", () => {
  const s: LiveBars = { bars: [{ t: T0, c: 50_000 }], lastTickAt: 0 };
  const a = applyTick(s, { price: 50_010, asOf: T0 + MIN, session: null }, MIN);
  assert.equal(a.bars[1].s, undefined);
});

test("reconcile: a fresh read replaces what it covers and keeps the bars built after it", () => {
  const fetched: IntradayBar[] = [{ t: 1, c: 1 }, { t: 2, c: 2.5 }];
  const built: IntradayBar[] = [{ t: 2, c: 2, live: true }, { t: 3, c: 3, live: true }];
  assert.deepEqual(reconcile(fetched, built), [{ t: 1, c: 1 }, { t: 2, c: 2.5 }, { t: 3, c: 3, live: true }]);
});

test("the badge: Live with seconds and source; Last print after a minute without a tick", () => {
  const f = (ms: number) => new Date(ms).toISOString().slice(11, 16);
  assert.deepEqual(liveBadge(T0, T0 - 500, T0 + 4_200, "Pyth", f), { live: true, text: "Live · 4s · Pyth" });
  assert.deepEqual(liveBadge(T0, T0, T0 + 61_000, "Yahoo", f), { live: false, text: "Last print · 15:00" });
  assert.deepEqual(liveBadge(null, null, T0, null, f), { live: false, text: "Waiting for the first print" });
});

// ------------------------------------------------------------------ cache and spans

test("cache keys and ages: 30 s for 1D, 2 min for 5D, 10 min for 1M", () => {
  assert.equal(intradayKey("Yahoo", "aapl", "1D"), "Yahoo:AAPL:1D");
  assert.notEqual(intradayKey("Yahoo", "AAPL", "1D"), intradayKey("Yahoo", "AAPL", "5D"));
  const c = new IntradayCache<number>();
  c.set("a", 1, 0);
  assert.equal(c.fresh("a", "1D", 29_999), 1);
  assert.equal(c.fresh("a", "1D", 30_000), null);
  assert.equal(c.fresh("a", "5D", 119_999), 1);
  assert.equal(c.fresh("a", "1M", 599_999), 1);
  assert.equal(c.fresh("a", "1M", 600_000), null);
  assert.equal(c.any("a")?.value, 1);
  assert.equal(SPAN_SPEC["1D"].refetchMs, 60_000);
});

test("cache: viewers arriving during a read share it; the oldest entry goes past the cap", async () => {
  const c = new IntradayCache<number>(2);
  let calls = 0;
  const fill = () => new Promise<number>((r) => setTimeout(() => r(++calls), 5));
  const [a, b] = await Promise.all([c.share("k", fill), c.share("k", fill)]);
  assert.equal(calls, 1);
  assert.equal(a, b);
  c.set("x", 1, 0);
  c.set("y", 2, 0);
  c.set("z", 3, 0);
  assert.equal(c.size(), 2);
  assert.equal(c.any("x"), null);
});

test("span default: the stored choice wins; else 1D for coins, currencies, futures, and stocks while trading", () => {
  const mondayOpen = Date.UTC(2026, 11, 7, 16, 0); // 11:00 ET
  const mondayNight = Date.UTC(2026, 11, 8, 2, 0); // 21:00 ET
  const saturday = Date.UTC(2026, 11, 12, 16, 0);
  assert.equal(initialSpan("equity", mondayOpen, null), "1D");
  assert.equal(initialSpan("equity", mondayNight, null), null);
  assert.equal(initialSpan("equity", saturday, null), null);
  for (const k of ["crypto", "fx", "futures"] as const) assert.equal(initialSpan(k, saturday, null), "1D");
  assert.equal(initialSpan("equity", mondayOpen, "250"), 250);
  assert.equal(initialSpan("crypto", saturday, "5D"), "5D");
  assert.equal(initialSpan("equity", mondayOpen, "junk"), "1D");
  assert.equal(initialSpan("equity", mondayNight, "77"), null);
});

test("refusals pause until the next UTC day", () => {
  assert.ok([403, 418, 429, 451].every(isRefusalStatus));
  assert.equal(isRefusalStatus(500), false);
  assert.equal(pauseUntil(Date.UTC(2026, 11, 7, 23, 59)), Date.UTC(2026, 11, 8));
});

test("session bands and day separators", () => {
  const bars: IntradayBar[] = [
    { t: T0, c: 1, s: "pre" },
    { t: T0 + MIN, c: 1, s: "pre" },
    { t: T0 + 2 * MIN, c: 1, s: "regular" },
    { t: T0 + 3 * MIN, c: 1, s: "post" },
  ];
  assert.deepEqual(sessionBands(bars, MIN), [
    { from: T0, to: T0 + 2 * MIN, s: "pre" },
    { from: T0 + 3 * MIN, to: T0 + 4 * MIN, s: "post" },
  ]);
  const days = [{ t: Date.UTC(2026, 11, 4, 20) }, { t: Date.UTC(2026, 11, 7, 15) }, { t: Date.UTC(2026, 11, 7, 16) }, { t: Date.UTC(2026, 11, 8, 15) }];
  assert.deepEqual(dayStarts(days, "America/New_York"), [Date.UTC(2026, 11, 7, 15), Date.UTC(2026, 11, 8, 15)]);
});

test("spark: each symbol's day closes without nulls, and its previous close", () => {
  const raw = { spark: { result: [{ symbol: "SPY", response: [{ meta: { chartPreviousClose: 600 }, timestamp: [1, 2, 3], indicators: { quote: [{ close: [601, null, 602] }] } }] }, { symbol: "BAD" }] } };
  assert.deepEqual(parseSpark(raw), { SPY: { closes: [601, 602], prevClose: 600, at: 3000 } });
  assert.deepEqual(parseSpark(null), {});
});

// charts-d: the 5D chart's previous-close line: the newest day's previous session close, read from the 5-minute bars
// themselves (the last regular-hours bar before the newest day begins).
test("previousSessionClose: last regular bar before the newest day; null with one day or no regular bar", async () => {
  const { previousSessionClose } = await import("./intraday.ts");
  const at = (iso: string) => Date.parse(iso);
  const bars = [
    { t: at("2026-12-10T19:55:00Z"), c: 99, s: "regular" as const },
    { t: at("2026-12-10T20:55:00Z"), c: 101, s: "regular" as const },
    { t: at("2026-12-10T22:00:00Z"), c: 102, s: "post" as const },
    { t: at("2026-12-11T13:00:00Z"), c: 103, s: "pre" as const },
    { t: at("2026-12-11T15:00:00Z"), c: 104, s: "regular" as const },
  ];
  assert.deepEqual(previousSessionClose(bars, "America/New_York"), { t: at("2026-12-10T20:55:00Z"), c: 101 });
  assert.equal(previousSessionClose(bars.slice(3), "America/New_York"), null);
  assert.equal(previousSessionClose([{ t: at("2026-12-10T22:00:00Z"), c: 1, s: "post" as const }, { t: at("2026-12-11T15:00:00Z"), c: 2 }], "America/New_York"), null);
  // Bars without session marks (futures, currencies): the last bar of the day before.
  assert.deepEqual(previousSessionClose([{ t: at("2026-12-10T20:00:00Z"), c: 5 }, { t: at("2026-12-11T15:00:00Z"), c: 6 }], "America/New_York"), { t: at("2026-12-10T20:00:00Z"), c: 5 });
});

// charts-d (feeds4 audit item 12): after a socket drop the chart re-reads its bars at once instead of waiting for the
// next 60-second read: a tick that follows a silence longer than two bars asks for a backfill, at most once a bar.
test("backfillDue: a silence longer than two bars, at most once a bar; never on the first tick", async () => {
  const { backfillDue } = await import("./intraday.ts");
  const bar = 60_000;
  assert.equal(backfillDue(0, 1_000_000, 0, bar), false, "first tick: nothing to compare");
  assert.equal(backfillDue(1_000_000, 1_000_000 + 2 * bar, 0, bar), false, "two bars of quiet is not a drop");
  assert.equal(backfillDue(1_000_000, 1_000_000 + 2 * bar + 1, 0, bar), true);
  assert.equal(backfillDue(1_000_000, 1_000_000 + 5 * bar, 1_000_000 + 5 * bar - 30_000, bar), false, "one backfill a bar");
  assert.equal(backfillDue(1_000_000, 1_000_000 + 5 * bar, 1_000_000 + 4 * bar - 1, bar), true);
});

test("a coin Coinbase does not carry reads its own venue at a bar size one request covers", async () => {
  const { OFF_COINBASE_MINUTES, krakenIntradayUrl, parseKrakenOhlc, ohlcBars, SPAN_SPEC: S } = await import("./intraday.ts");
  const { venueIntradayUrl, parseVenueCandles, VENUE_ORDER } = await import("./venue-coins.ts");
  for (const span of ["1D", "5D", "1M"] as const) assert.ok(S[span].coinWindowMs / (OFF_COINBASE_MINUTES[span] * 60_000) + 2 <= 300, span);
  assert.equal(krakenIntradayUrl("XDGUSD", "1D"), "https://api.kraken.com/0/public/OHLC?pair=XDGUSD&interval=5");
  const k = parseKrakenOhlc({ error: [], result: { XDGUSD: [[1700000000, "0.10", "0.12", "0.09", "0.11", "0.1", "500", 3], [1700000300, "0.11", "0.13", "0.11", "0.12", "0.1", "700", 4]], last: 1700000300 } });
  assert.deepEqual(k.bars.map((b) => [b.t, b.o, b.h, b.l, b.c, b.v]), [[1700000000000, 0.1, 0.12, 0.09, 0.11, 500], [1700000300000, 0.11, 0.13, 0.11, 0.12, 700]]);
  assert.deepEqual(parseKrakenOhlc({ error: ["EQuery:Unknown asset pair"] }).bars, []);
  const now = 1_700_000_600_000;
  for (const v of VENUE_ORDER) assert.match(venueIntradayUrl(v, "BGSC-USDT", 5, now, 290), /^https:\/\/[a-z.]+\//, v);
  assert.match(venueIntradayUrl("okx", "BGSC-USDT", 240, now), /bar=4Hutc&limit=300$/);
  assert.match(venueIntradayUrl("kucoin", "BGSC-USDT", 5, now, 290), /type=5min&symbol=BGSC-USDT&startAt=1699913660&endAt=1700000660$/);
  // KuCoin rows are [time s, open, close, high, low, volume], newest first; 5-minute buckets must stay 5-minute bars.
  const rows = parseVenueCandles("kucoin", { data: [["1700000100", "0.0011", "0.0012", "0.0013", "0.0011", "9"], ["1699999800", "0.0010", "0.0011", "0.0012", "0.0009", "5"]] }, 300_000);
  assert.deepEqual(rows.map((r) => r.t), [1699999800000, 1700000100000]);
  assert.equal(parseVenueCandles("kucoin", { data: [["1700000100", "1", "1", "1", "1", "1"], ["1699999800", "1", "1", "1", "1", "1"]] }).length, 1);
  assert.deepEqual(ohlcBars(rows).bars.map((b) => b.c), [0.0011, 0.0012]);
});
