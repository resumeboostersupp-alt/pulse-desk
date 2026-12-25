// src5 (free sources round 5 of 10, 2026-12-25): the props gate's settlement values and event candlesticks.
// No request leaves the machine: pure functions on hand-made answers of the docs' shapes, and the server file read as text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SETTLE_BATCH, SETTLE_KEY, SETTLE_MAX_REQUESTS, archiveTickersPath, batchesOf, dollarsOf, liveTickersPath, settleKind, settleLine, settlementOf, summarise, type SettleUnit } from "./gate-settle.ts";
import { EVENT_CANDLES_SWITCH, PASS_MIN_EVENTS, PASS_MIN_RUNGS, compareRungs, eventCandlesPath, eventRange, parseEventCandles, rungQuote, storedRungs, verdictOf } from "./event-candles.ts";
import { quoteAt } from "../props-gate.ts";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// A market as Kalshi's Get Market schema spells it (docs.kalshi.com, Market): dollar strings, result enum.
const market = (ticker: string, extra: Record<string, unknown> = {}) => ({ ticker, event_ticker: "KXNFLRSHYDS-26NOV23BALLAC", status: "finalized", result: "scalar", settlement_value_dollars: "0.4300", settlement_ts: "2026-11-24T05:00:00Z", expiration_value: "", ...extra });

test("settlement fields: dollar strings read, blanks are none and never 0", () => {
  assert.equal(dollarsOf("0.4300"), 0.43);
  assert.equal(dollarsOf(""), null);
  assert.equal(dollarsOf("  "), null);
  assert.equal(dollarsOf(undefined), null);
  assert.equal(dollarsOf("n/a"), null);
  assert.equal(dollarsOf(0), 0);
  const s = settlementOf(market("A-1"), "live");
  assert.deepEqual(s, { ticker: "A-1", result: "scalar", settlementValue: 0.43, settlementTs: "2026-11-24T05:00:00Z", expirationValue: "", status: "finalized", route: "live" });
  assert.equal(settlementOf({ result: "yes" }, "live"), null, "no ticker, no row");
  assert.equal(settlementOf(market("A-2", { settlement_value_dollars: undefined }), "archive")?.settlementValue, null);
});

test("settle kinds: a part value is kept apart; a scalar at 0 or 1 is never folded into yes or no", () => {
  assert.equal(settleKind(null), "not answered");
  assert.equal(settleKind(settlementOf(market("A", { result: "yes" }), "live")), "yes");
  assert.equal(settleKind(settlementOf(market("A", { result: "no" }), "live")), "no");
  assert.equal(settleKind(settlementOf(market("A"), "live")), "part value");
  assert.equal(settleKind(settlementOf(market("A", { settlement_value_dollars: "1.0000" }), "live")), "scalar at 1");
  assert.equal(settleKind(settlementOf(market("A", { settlement_value_dollars: "0.0000" }), "live")), "scalar at 0");
  assert.equal(settleKind(settlementOf(market("A", { result: "", settlement_value_dollars: "" }), "live")), "not settled");
});

test("requests: 36 tickers in 2 batches of at most 20, duplicates and blanks out; the live path has tickers as its only filter", () => {
  const t = Array.from({ length: 36 }, (_, i) => `KXNFLREC-26NOV23X-P${i}-3`);
  const b = batchesOf([...t, t[0], ""]);
  assert.equal(SETTLE_BATCH, 20);
  assert.deepEqual(b.map((x) => x.length), [20, 16]);
  assert.ok(b.length * 2 <= SETTLE_MAX_REQUESTS, "live then archive for every batch fits the cap");
  const live = liveTickersPath(["A-1", "B-2"]);
  assert.equal(live, "/markets?tickers=A-1,B-2");
  assert.ok(!/status=|cursor=|series_ticker=/.test(live), "only filter: every match comes in one answer (docs)");
  assert.equal(archiveTickersPath(["A-1"]), "/historical/markets?tickers=A-1&limit=200");
});

test("summary: kinds, values, the gap to the frozen crowd price, and what was not answered", () => {
  const u = (ticker: string, crowd: number | null, wide = false): SettleUnit => ({ subject: `g|rush|${ticker}`, ticker, player: "P", stat: "rush", week: 10, kickoffDay: "2026-11-09", crowd, wide, result: "scalar" });
  const units = [u("A", 0.45), u("B", 0.2), u("C", null, true), u("D", 0.5)];
  const s = summarise(units, [settlementOf(market("A"), "live")!, settlementOf(market("B", { settlement_value_dollars: "0.6000" }), "archive")!, settlementOf(market("C", { settlement_value_dollars: "0.5000" }), "live")!]);
  assert.equal(s.units, 4);
  assert.equal(s.answered, 3);
  assert.deepEqual(s.notAnswered, ["D"]);
  assert.deepEqual(s.byRoute, { live: 2, archive: 1 });
  assert.deepEqual(s.kinds, { "part value": 3, "not answered": 1 });
  assert.deepEqual(s.values, { "0.43": 1, "0.60": 1, "0.50": 1 });
  assert.equal(s.pricedPartValue, 2, "the wide unit and the unpriced one are left out of the gap");
  assert.equal(s.withinTenthOfCrowd, 1);
  assert.ok(Math.abs((s.medianGapToCrowd as number) - 0.02) < 1e-9);
});

test("the Props page line: counts and the read's time from the kept row; nothing usable is null", () => {
  assert.equal(settleLine(null), null);
  assert.equal(settleLine({ asOf: "not a time", summary: { units: 3 } }), null);
  assert.equal(settleLine({ asOf: "2026-12-25T18:00:00Z", summary: { units: 0 } }), null);
  assert.deepEqual(settleLine({ asOf: "2026-12-25T18:00:00Z", source: "Kalshi X", summary: { units: 36, kinds: { "part value": 34, "not answered": 2 }, notAnswered: ["a", "b"] } }), { units: 36, partValue: 34, notAnswered: 2, asOf: "2026-12-25T18:00:00Z", source: "Kalshi X" });
});

// ---- event candlesticks ----

const candle = (end: number, bid: string, ask: string) => ({ end_period_ts: end, yes_bid: { close_dollars: bid }, yes_ask: { close_dollars: ask } });
const CLOSE = "2026-11-24T04:00:00Z";
const C = Math.floor(Date.parse(CLOSE) / 1000);
const T6 = C - 6 * 3600;

test("event candles: the path and range; one array per ticker in order; a malformed answer is empty", () => {
  assert.equal(eventCandlesPath("KXNFLRSHYDS", "KXNFLRSHYDS-26NOV23BALLAC", 1, 2), "/series/KXNFLRSHYDS/events/KXNFLRSHYDS-26NOV23BALLAC/candlesticks?start_ts=1&end_ts=2&period_interval=60");
  assert.deepEqual(eventRange([CLOSE, "2026-11-24T05:00:00Z", "bad"]), { start: C - 12 * 3600, end: C + 3600 - 6 * 3600 });
  assert.equal(eventRange([]), null);
  const ev = parseEventCandles({ market_tickers: ["A", "B"], market_candlesticks: [[candle(T6, "0.40", "0.44")], []], adjusted_end_ts: T6 });
  assert.equal(ev.byTicker.size, 2);
  assert.equal(ev.adjustedEnd, T6);
  assert.equal(parseEventCandles({ market_tickers: ["A"], market_candlesticks: [] }).byTicker.size, 0, "mismatched arrays: nothing trusted");
  assert.equal(parseEventCandles("nonsense").byTicker.size, 0);
});

test("event candles: each rung's quote equals the per-rung read's, by the gate's own rule inside the rung's own window", () => {
  // The per-rung read asks [T6 - 6h, T6]; the event read asks a wider range, so a candle before the window must not count.
  const perRung = [candle(T6 - 7200, "0.38", "0.42"), candle(T6 - 3600, "0.40", "0.44")];
  const wide = [candle(T6 - 8 * 3600, "0.10", "0.12"), ...perRung, candle(T6 + 3600, "0.90", "0.95")];
  const ev = parseEventCandles({ market_tickers: ["A", "B"], market_candlesticks: [wide, [candle(T6 - 8 * 3600, "0.10", "0.12")]], adjusted_end_ts: T6 + 3600 });
  assert.deepEqual(rungQuote(ev, "A", CLOSE), quoteAt(perRung, T6));
  assert.equal(rungQuote(ev, "B", CLOSE), null, "only a candle before the rung's own window: none, as the per-rung read would find");
  assert.equal(rungQuote(ev, "Z", CLOSE), "fall back", "a ticker the answer lacks is read per rung");
  const cut = parseEventCandles({ market_tickers: ["A"], market_candlesticks: [wide], adjusted_end_ts: T6 - 1 });
  assert.equal(rungQuote(cut, "A", CLOSE), "fall back", "a range cut short before T-6h is read per rung");
  assert.equal(rungQuote(ev, "A", "not a time"), "fall back");
});

test("the registered comparison and its pass rule", () => {
  const ladder = [{ threshold: 40, ticker: "A", quote: { bid: 0.4, ask: 0.44 } }, { threshold: 50, ticker: "B", quote: null }, { threshold: 60, ticker: "C", quote: "not read" }];
  const rungs = storedRungs("E1", "g|rush|p", CLOSE, ladder);
  assert.deepEqual(rungs.map((r) => r.ticker), ["A", "B"], "'not read' rungs are not compared");
  assert.deepEqual(storedRungs("E1", "s", CLOSE, "nope"), []);
  const okEv = parseEventCandles({ market_tickers: ["A", "B"], market_candlesticks: [[candle(T6, "0.40", "0.44")], []], adjusted_end_ts: T6 });
  const c = compareRungs(rungs, new Map([["E1", okEv]]));
  assert.deepEqual({ ...c, differ: c.differ.length }, { compared: 2, same: 2, differ: 0, eventOnly: 0, storedOnly: 0, notInAnswer: 0, events: 1 });
  assert.equal(verdictOf(c), "too few to tell");
  const badEv = parseEventCandles({ market_tickers: ["A", "B"], market_candlesticks: [[candle(T6, "0.41", "0.44")], [candle(T6, "0.20", "0.25")]], adjusted_end_ts: T6 });
  const d = compareRungs(rungs, new Map([["E1", badEv]]));
  assert.equal(d.differ.length, 1);
  assert.equal(d.eventOnly, 1);
  assert.equal(verdictOf(d), "does not pass");
  const many = { compared: PASS_MIN_RUNGS, same: PASS_MIN_RUNGS, differ: [], eventOnly: 0, storedOnly: 0, notInAnswer: 3, events: PASS_MIN_EVENTS };
  assert.equal(verdictOf(many), "passes");
  assert.equal(verdictOf({ ...many, events: 1 }), "too few to tell");
  const none = compareRungs(rungs, new Map());
  assert.equal(none.compared, 0, "an event with no answer is not compared");
});

test("wiring: Kalshi only through the site's queue as the props gate; dry stores nothing; the frozen units are never rewritten; the page shows source and age", () => {
  const server = read("./src5.server.ts");
  assert.match(server, /kalshi\(path, "other", "props gate"\)/);
  assert.ok(!/fetch\(/.test(server), "no request of its own");
  assert.ok(!/update estimates|insert into estimates|delete from/.test(server), "the frozen units and every record are left as they are");
  assert.match(server, /if \(opts\.write && !stopped && summary\.answered > 0\)/, "a dry run or a refused run keeps nothing");
  assert.match(server, /\[SETTLE_KEY, JSON\.stringify\(kept\)\]/);
  assert.match(server, /refused \$\{m\[1\]\}: stop/);
  assert.equal(SETTLE_KEY, "src5-gate-settlements");
  assert.equal(EVENT_CANDLES_SWITCH, "src5-event-candles");
  assert.match(server, /detail->>'source' is null/, "the probe compares rungs the freezer read live, never archived ones");
  const page = read("../../components/props-book.tsx");
  assert.match(page, /stored\.gateSettle \? \(/);
  assert.match(page, /<ReadAt at=\{stored\.gateSettle\.asOf\} \/>/);
  assert.match(page, /title=\{`Kalshi's own settlement value of each unit \(\$\{stored\.gateSettle\.source\}\)/);
  const fn = read("../props-book.functions.ts");
  assert.match(fn, /loadGateSettleLine\(sql\)\.catch\(\(\) => null\)/, "a failed read leaves the page as it was");
});
