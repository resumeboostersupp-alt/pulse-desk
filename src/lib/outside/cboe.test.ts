import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCboeRead,
  cboeCloseIso,
  endsInUnopenedSession,
  expectedMove,
  leadingLevel,
  levelChance,
  matchIndex,
  normCdf,
  parseCboeCsv,
  parseLevel,
  parseNumber,
  parseYahooChart,
  pickVix,
  plausibleLevel,
  questionMode,
  sdsAway,
  tradingSessionsBetween,
} from "./cboe.ts";
import type { OutsideQuestion } from "./types.ts";

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "kalshi",
  title: "S&P 500 price range on Dec 5, 2026?",
  category: "Financials",
  closesAt: "2026-12-05T21:00:00Z",
  rules: "If the S&P 500 closes between 7,400 and 7,424.99 on Dec 5, 2026 at 4pm EST, then the market resolves to Yes.",
  outcomes: [
    { label: "7,400 to 7,424.99", price: 0.21 },
    { label: "7,425 to 7,449.99", price: 0.18 },
  ],
  ...over,
});

// Trimmed from cdn.cboe.com VIX9D_History.csv, 2026-12-01.
const CSV = `DATE,OPEN,HIGH,LOW,CLOSE
01/04/2011,16.060000,16.060000,16.060000,16.060000
11/27/2026,27.320000,29.180000,24.070000,24.100000
11/30/2026,24.900000,25.590000,22.210000,22.890000
`;

// Trimmed from query1.finance.yahoo.com/v8/finance/chart/%5EGSPC, 2026-12-01.
const YAHOO = { chart: { result: [{ meta: { currency: "USD", symbol: "^GSPC", regularMarketPrice: 7404.2, regularMarketTime: 1796160001 } }], error: null } };

test("numbers read with commas, dollars and k/m suffixes", () => {
  assert.equal(parseNumber("$6,850.99"), 6850.99);
  assert.equal(parseNumber("100k"), 100000);
  assert.equal(parseNumber("60000"), 60000);
  assert.equal(parseNumber("about 60000"), null);
});

test("outcome labels become levels", () => {
  assert.deepEqual(parseLevel("7,400 to 7,424.99"), { kind: "between", lo: 7400, hi: 7424.99 });
  assert.deepEqual(parseLevel("$95,000 to $95,499.99"), { kind: "between", lo: 95000, hi: 95499.99 });
  assert.deepEqual(parseLevel("96,000-98,000"), { kind: "between", lo: 96000, hi: 98000 });
  assert.deepEqual(parseLevel("60-62k"), { kind: "between", lo: 60000, hi: 62000 });
  assert.deepEqual(parseLevel("6,900 or above"), { kind: "above", lo: 6900 });
  assert.deepEqual(parseLevel("Above 6,900"), { kind: "above", lo: 6900 });
  assert.deepEqual(parseLevel("$89,999.99 or below"), { kind: "below", hi: 89999.99 });
  assert.deepEqual(parseLevel("↑ 120,000"), { kind: "above", lo: 120000 });
  assert.deepEqual(parseLevel("<90,000"), { kind: "below", hi: 90000 });
  assert.deepEqual(parseLevel("$100,000", "Bitcoin above ___ on December 5?"), { kind: "above", lo: 100000 });
  assert.deepEqual(parseLevel("Will the S&P 500 close above 7,000 on Dec 5, 2026?"), { kind: "above", lo: 7000 });
});

test("labels that are not a level, or read two ways, give null", () => {
  assert.equal(parseLevel("Above 2%"), null);
  assert.equal(parseLevel("Yes"), null);
  assert.equal(parseLevel("Up"), null);
  assert.equal(parseLevel("$100,000"), null); // bare number, title gives no direction
  assert.equal(parseLevel("above 7,000 or below 6,000"), null);
});

test("question mode: close, touch or unclear", () => {
  assert.equal(questionMode("S&P 500 price range on Dec 5, 2026?"), "close");
  assert.equal(questionMode("What price will Bitcoin hit in December?"), "touch");
  assert.equal(questionMode("Will Bitcoin be above $100k by December 31?"), null);
  assert.equal(questionMode("Will Bitcoin trade above $70,000 at any time in December?"), "touch");
  assert.equal(questionMode("Will Bitcoin fall below $50,000 by the end of 2026?"), "touch");
  assert.equal(questionMode("Will Bitcoin close below $55,000 on Dec 31?"), "close");
  assert.equal(questionMode("Will Bitcoin be above $100k by the end of 2026?"), null);
});

test("bell curve arithmetic", () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-3);
  assert.ok(Math.abs(expectedMove(16, 1 / 252) - 0.01008) < 1e-4);
  const atm = levelChance({ kind: "above", lo: 100 }, 100, 0.2, 1 / 252, "close")!;
  assert.ok(atm > 0.49 && atm < 0.5);
  const band = levelChance({ kind: "between", lo: 99, hi: 101 }, 100, 0.2, 1 / 252, "close")!;
  assert.ok(band > 0.55 && band < 0.6); // ±1% is ±0.79 of a 1.26% daily swing
  const touch = levelChance({ kind: "above", lo: 110 }, 100, 0.5, 30 / 365, "touch")!;
  const end = levelChance({ kind: "above", lo: 110 }, 100, 0.5, 30 / 365, "close")!;
  assert.ok(touch > end && touch < 2 * end + 0.05);
  assert.equal(levelChance({ kind: "above", lo: 90 }, 100, 0.5, 0.1, "touch"), null); // already past
  assert.equal(levelChance({ kind: "between", lo: 90, hi: 95 }, 100, 0.5, 0.1, "touch"), null);
});

test("plausibility guards a wrong match", () => {
  assert.ok(plausibleLevel({ kind: "above", lo: 7000 }, 7404, 0.5, 2));
  assert.ok(!plausibleLevel({ kind: "above", lo: 500 }, 7404, 0.5, 2));
});

test("index matching is strict", () => {
  assert.equal(matchIndex(q({})), "spx");
  assert.equal(matchIndex(q({ title: "Nasdaq-100 close on Dec 5?", rules: "" })), "ndx");
  assert.equal(matchIndex(q({ title: "Will Tesla join the S&P 500 in 2026?", rules: "" })), null);
  assert.equal(matchIndex(q({ title: "S&P 500 Q4 earnings growth above 10%?", rules: "" })), null);
  assert.equal(matchIndex(q({ title: "Will the Fed cut rates in December?", rules: "" })), null);
  assert.equal(matchIndex(q({ title: "S&P 500 or Nasdaq-100 higher on Dec 5?", rules: "" })), null);
  // Other S&P indices, the company S&P Global, and the VIX itself are not the S&P 500's level.
  for (const title of ["S&P MidCap 400 close above 3,200 on Dec 5?", "Will S&P Global stock close above $500?", "S&P/TSX Composite close above 30,000 on Dec 5?", "Will the S&P 500 VIX close above 30?", "S&P SmallCap 600 above 1,500 on Dec 31?", "Will the Dow close above 45,000 on Dec 5?"]) {
    assert.equal(matchIndex(q({ title, rules: "" })), null, title);
  }
  assert.equal(matchIndex(q({ title: "S&P close up or down today?", rules: "" })), "spx");
  assert.equal(matchIndex(q({ title: "Will SPX finish the year above 7,000?", rules: "" })), "spx");
});

test("Cboe CSV and Yahoo chart parsing", () => {
  assert.deepEqual(parseCboeCsv(CSV), { date: "2026-11-30", close: 22.89 });
  assert.equal(parseCboeCsv("<html>307</html>"), null);
  assert.deepEqual(parseYahooChart(YAHOO), { price: 7404.2, time: 1796160001000 });
  assert.equal(parseYahooChart({ chart: { result: [] } }), null);
  assert.equal(cboeCloseIso("2026-11-30"), "2026-11-30T21:15:00.000Z");
  assert.equal(cboeCloseIso("2026-07-01"), "2026-07-01T20:15:00.000Z");
});

test("trading sessions count weekdays and parts of a day", () => {
  // Mon 2026-11-30 19:00 UTC (14:00 New York) to that day's 16:00 close: 2 of 6.5 hours.
  const s = tradingSessionsBetween(Date.parse("2026-11-30T19:00:00Z"), Date.parse("2026-11-30T21:00:00Z"));
  assert.ok(Math.abs(s - 2 / 6.5) < 1e-9);
  // Fri after the close to Mon's close: one session, the weekend counts for nothing.
  assert.equal(tradingSessionsBetween(Date.parse("2026-11-27T22:00:00Z"), Date.parse("2026-11-30T21:00:00Z")), 1);
  assert.equal(pickVix(0.3), "VIX1D");
  assert.equal(pickVix(4), "VIX9D");
  assert.equal(pickVix(20), "VIX");
});

test("leading level reads a Yes outcome from the title", () => {
  const yes = q({ title: "Will the S&P 500 close above 7,000 on Dec 5?", outcomes: [{ label: "Yes", price: 0.8 }] });
  assert.deepEqual(leadingLevel(yes), { label: "Yes", level: { kind: "above", lo: 7000 } });
  assert.equal(leadingLevel(q({ outcomes: [{ label: "Up", price: 0.5 }] })), null);
});

test("the built read carries a chance for the leading range only when it fits", () => {
  const now = Date.parse("2026-12-01T15:00:00Z");
  const closesAt = Date.parse("2026-12-05T21:00:00Z");
  const sessions = tradingSessionsBetween(now, closesAt);
  const read = buildCboeRead({ question: q({}), kind: "spx", series: pickVix(sessions), gauge: { date: "2026-11-30", close: 22.89 }, sessions, closesAt, spot: { price: 7404.2, time: now } })!;
  assert.equal(read.id, "cboe-vix9d");
  assert.equal(read.chanceFor, "7,400 to 7,424.99");
  assert.ok(read.chance! > 0.02 && read.chance! < 0.15);
  assert.match(read.method!, /fatter tails/);
  assert.ok(read.url.startsWith("https://www.cboe.com/"));
  // A level far from the index (a wrong match) gets no chance.
  const odd = buildCboeRead({ question: q({ outcomes: [{ label: "500 or above", price: 0.5 }] }), kind: "spx", series: "VIX9D", gauge: { date: "2026-11-30", close: 22.89 }, sessions, closesAt, spot: { price: 7404.2, time: now } })!;
  assert.equal(odd.chance, undefined);
  // Nasdaq-100: context only.
  const ndx = buildCboeRead({ question: q({ title: "Nasdaq-100 close on Dec 5?" }), kind: "ndx", series: "VIX9D", gauge: { date: "2026-11-30", close: 22.89 }, sessions, closesAt, spot: null })!;
  assert.equal(ndx.chance, undefined);
  assert.match(ndx.detail, /Nasdaq-100/);
});

// Audit 2026-12-01 (live Polymarket questions): faults found and fixed.

test("distance from the price in typical moves", () => {
  assert.ok(Math.abs(sdsAway({ kind: "above", lo: 110 }, 100, 0.1) - Math.log(1.1) / 0.1) < 1e-12);
  assert.equal(sdsAway({ kind: "between", lo: 95, hi: 105 }, 100, 0.1), 0);
  assert.ok(Math.abs(sdsAway({ kind: "between", lo: 110, hi: 120 }, 100, 0.1) - Math.log(1.1) / 0.1) < 1e-12);
  assert.equal(sdsAway({ kind: "below", hi: 90 }, 100, 0), Infinity);
});

test("a question settling inside a session not yet open is flagged (the overnight jump is not counted)", () => {
  // Tue 2026-12-01 19:23 New York to Wed 10:00: only 30 minutes of session are counted, the overnight move is not.
  const eve = Date.parse("2026-12-02T00:23:31Z");
  assert.ok(Math.abs(tradingSessionsBetween(eve, Date.parse("2026-12-02T15:00:00Z")) - 0.5 / 6.5) < 1e-9);
  assert.equal(endsInUnopenedSession(eve, Date.parse("2026-12-02T15:00:00Z")), true);
  // Settling at the 16:00 close is a whole close-to-close session: fine.
  assert.equal(endsInUnopenedSession(eve, Date.parse("2026-12-02T21:00:00Z")), false);
  // Within the session already running: fine.
  assert.equal(endsInUnopenedSession(Date.parse("2026-12-02T16:00:00Z"), Date.parse("2026-12-02T19:00:00Z")), false);
  // Saturday to Monday 10:00: the weekend gap is not counted either.
  assert.equal(endsInUnopenedSession(Date.parse("2026-12-05T15:00:00Z"), Date.parse("2026-12-07T15:00:00Z")), true);
  // Before the open on the same day.
  assert.equal(endsInUnopenedSession(Date.parse("2026-12-02T13:00:00Z"), Date.parse("2026-12-02T15:00:00Z")), true);
});

test("S&P 500: no chance for touch questions or levels beyond one typical move (VIX skew)", () => {
  // Live 2026-12-01: index 7,404.20, VIX 21.96, 22 sessions to Dec 31. The doubled bell curve gave 23.3 in 100 for
  // touching 8,000 (exchange 9.3) and 0.6 for touching 6,200 (exchange 11.4).
  const now = Date.parse("2026-12-02T00:23:31Z");
  const closesAt = Date.parse("2026-12-31T21:00:00Z");
  const sessions = tradingSessionsBetween(now, closesAt);
  // 20 full sessions and the Christmas Eve half day (210 of 390 minutes); Christmas is no session (formulas1: 22 before).
  assert.ok(Math.abs(sessions - (20 + 210 / 390)) < 1e-9, String(sessions));
  const base = { kind: "spx" as const, series: "VIX" as const, gauge: { date: "2026-11-30", close: 21.96 }, sessions, closesAt, spot: { price: 7404.2, time: now } };
  const touch = buildCboeRead({ ...base, question: q({ title: "What will S&P 500 (SPX) hit by end of December?: ↑ $8,000", outcomes: [{ label: "↑ $8,000", price: 0.093 }] }) })!;
  assert.equal(touch.chance, undefined);
  assert.match(touch.detail, /touches a level/);
  const down = buildCboeRead({ ...base, question: q({ title: "What will S&P 500 (SPX) hit by end of December?: ↓ $6,200", outcomes: [{ label: "↓ $6,200", price: 0.114 }] }) })!;
  assert.equal(down.chance, undefined);
  // Ending above 8,000 is 1.19 typical moves away: no chance either.
  const far = buildCboeRead({ ...base, question: q({ title: "Will the S&P 500 close above 8,000 on Dec 31?", outcomes: [{ label: "Yes", price: 0.05 }] }) })!;
  assert.equal(far.chance, undefined);
  // The year-end range 7,000-7,500 holds the index: chance given, 40.0 in 100 on the 20.54 sessions (38.9 on the old 22).
  const range = buildCboeRead({ ...base, question: q({ title: "What will S&P 500 (SPX) close at end of 2026?", outcomes: [{ label: "$7,000-$7,500", price: 0.405 }] }) })!;
  assert.equal(range.chanceFor, "$7,000-$7,500");
  assert.ok(Math.abs(range.chance! - 0.4) < 0.002, String(range.chance));
});
