// The parsers for the Kalshi and Polymarket reads added 2026-12-07, on fixtures shaped like the documented replies. No network.
//   node --experimental-strip-types --test src/lib/kalshi-sources.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { exchangeLine, parseAnnouncements, parseExchangeStatus, parseKalshiTrades, parseMaintenance, parsePolyBook, parseSeriesMeta, tradeSummary } from "./kalshi-sources.ts";
import { sortRows } from "./bets-board.ts";

const NOW = Date.parse("2026-12-07T22:00:00Z");

test("Kalshi trades: dollars or cents, newest first, bad rows dropped", () => {
  const body = {
    trades: [
      { trade_id: "a", ticker: "X", count_fp: "25.00", yes_price_dollars: "0.9400", no_price_dollars: "0.0600", taker_side: "yes", created_time: "2026-12-07T21:00:00Z" },
      { trade_id: "b", ticker: "X", count: 10, yes_price: 95, no_price: 5, taker_side: "no", created_time: "2026-12-07T21:30:00Z" },
      { trade_id: "c", ticker: "X", count: 0, yes_price: 50, created_time: "2026-12-07T21:40:00Z" },
      { trade_id: "d", ticker: "X", count: 5, yes_price: 50 },
    ],
    cursor: "",
  };
  const t = parseKalshiTrades(body);
  assert.deepEqual(t, [
    { at: "2026-12-07T21:30:00.000Z", yes: 0.95, count: 10, taker: "no" },
    { at: "2026-12-07T21:00:00.000Z", yes: 0.94, count: 25, taker: "yes" },
  ]);
  assert.deepEqual(tradeSummary(t), { n: 2, contracts: 35, yesShare: 25 / 35, low: 0.94, high: 0.95 });
  assert.deepEqual(parseKalshiTrades(null), []);
});

test("Kalshi series metadata", () => {
  const m = parseSeriesMeta({ series: { ticker: "KXNFLGAME", title: "NFL game", frequency: "custom", category: "Sports", contract_url: "https://kalshi.com/x.pdf", contract_terms_url: "javascript:1", fee_type: "quadratic", fee_multiplier: 1, settlement_sources: [] } });
  assert.deepEqual(m, { ticker: "KXNFLGAME", title: "NFL game", frequency: "custom", category: "Sports", contractUrl: "https://kalshi.com/x.pdf", termsUrl: "", feeType: "quadratic", feeMultiplier: 1 });
  assert.equal(parseSeriesMeta({}), null);
});

test("Kalshi exchange status, announcements and maintenance", () => {
  const status = parseExchangeStatus({ exchange_active: true, trading_active: false });
  assert.deepEqual(status, { exchangeActive: true, tradingActive: false, resumesAt: null });
  const ann = parseAnnouncements({ announcements: [{ type: "info", message: "Old", delivery_time: "2026-12-01T00:00:00Z", status: "inactive" }, { type: "warning", message: " New   notice ", delivery_time: "2026-12-07T00:00:00Z", status: "active" }] });
  assert.deepEqual(ann, [{ at: "2026-12-07T00:00:00.000Z", kind: "warning", message: "New notice" }]);
  const m = parseMaintenance({ schedule: { maintenance_windows: [{ start_datetime: "2026-12-01T08:00:00Z", end_datetime: "2026-12-01T10:00:00Z" }, { start_datetime: "2026-12-08T08:00:00Z", end_datetime: "2026-12-08T10:00:00Z" }] } }, NOW);
  assert.deepEqual(m, [{ from: "2026-12-08T08:00:00.000Z", to: "2026-12-08T10:00:00.000Z" }]);
  assert.match(exchangeLine({ ...status, announcements: ann, maintenance: m }, NOW), /trading is paused.*maintenance from 2026-12-08 08:00 UTC/);
  assert.equal(exchangeLine({ exchangeActive: true, tradingActive: true, resumesAt: null, announcements: [], maintenance: [] }, NOW), "");
});

test("Polymarket book as depth, best first with running totals", () => {
  const d = parsePolyBook({ bids: [{ price: "0.01", size: "100" }, { price: "0.94", size: "50" }], asks: [{ price: "0.99", size: "10" }, { price: "0.95", size: "30" }] })!;
  assert.deepEqual(d.bids, [{ price: 0.94, size: 50, total: 50 }, { price: 0.01, size: 100, total: 150 }]);
  assert.deepEqual(d.asks, [{ price: 0.95, size: 30, total: 30 }, { price: 0.99, size: 10, total: 40 }]);
  assert.equal(parsePolyBook({ error: "x" }), null);
});

test("Board sorts: tightest spread first, surest favourite first, rows without a quote last", () => {
  const row = (id: string, bid: number | null, ask: number | null, price: number | null) => ({ venue: "kalshi" as const, id, eventId: id, event: id, outcome: id, category: "", price, bid, ask, bidSize: null, askSize: null, volumeDay: 0, openInterest: null, changeDay: null, changeHour: null, closesAt: null, listedAt: null, url: "", feeRate: null, matchKey: "", seenAt: null, exclusive: false, settles: "" });
  const rows = [row("a", 0.4, 0.5, 0.45), row("b", null, null, 0.3), row("c", 0.1, 0.11, 0.105), row("d", 0.8, 0.82, 0.81)];
  assert.deepEqual(sortRows(rows as never, "spread", () => null).map((r: { id: string }) => r.id), ["c", "d", "a", "b"]);
  assert.deepEqual(sortRows(rows as never, "chance", () => null).map((r: { id: string }) => r.id), ["c", "d", "b", "a"]);
});
