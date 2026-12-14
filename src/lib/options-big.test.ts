// "Big and unusual calls today" rebuilt on Alpaca's indicative option feed (options2, owner 2026-12-14: "Yes look for
// another free source"). Pure parts: URLs, the bars parser, the contract's own average, the rows and flags, the order
// in which underlyings are read.
//
//   node --experimental-strip-types --test src/lib/options-big.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  averageOf,
  barsUrl,
  BIG_RULE,
  BIG_SOURCE_LABEL,
  bigRows,
  candidateIds,
  contractsRangeUrl,
  parseBarsPage,
  priorSessions,
  readOrder,
} from "./options-big.ts";
import type { LiveContract } from "./outside/alpaca-options.ts";

const base: LiveContract = {
  id: "SOFI261218C00015000",
  expiry: "2026-12-18",
  type: "C",
  strike: 15,
  bid: 0.4,
  ask: 0.44,
  bidSize: 10,
  askSize: 10,
  quoteAt: Date.parse("2026-12-14T20:59:00Z"),
  last: 0.44,
  lastSize: 5,
  lastAt: Date.parse("2026-12-14T20:44:00Z"),
  volume: 0,
  prevClose: 0.3,
  iv: 0.6,
  delta: 0.3,
  gamma: null,
  theta: null,
  vega: null,
  openInterest: null,
  openInterestDate: null,
};
const c = (o: Partial<LiveContract>): LiveContract => ({ ...base, ...o });

test("contracts range URL: one underlying, an expiry window and a strike band, the trading host", () => {
  const u = new URL(contractsRangeUrl("SOFI", "2026-12-14", "2027-02-12", 13, 0.3));
  assert.equal(u.host, "paper-api.alpaca.markets");
  assert.equal(u.pathname, "/v2/options/contracts");
  assert.equal(u.searchParams.get("underlying_symbols"), "SOFI");
  assert.equal(u.searchParams.get("expiration_date_gte"), "2026-12-14");
  assert.equal(u.searchParams.get("expiration_date_lte"), "2027-02-12");
  assert.equal(u.searchParams.get("strike_price_gte"), "9.10");
  assert.equal(u.searchParams.get("strike_price_lte"), "16.90");
  assert.equal(u.searchParams.get("page_token"), null);
});

test("bars URL: daily bars for at most 100 contracts, on the data host", () => {
  const ids = Array.from({ length: 130 }, (_, i) => `SOFI261218C${String(i * 1000).padStart(8, "0")}`);
  const u = new URL(barsUrl(ids, "2026-11-01", "2026-12-12"));
  assert.equal(u.host, "data.alpaca.markets");
  assert.equal(u.pathname, "/v1beta1/options/bars");
  assert.equal(u.searchParams.get("timeframe"), "1Day");
  assert.equal(u.searchParams.get("symbols")!.split(",").length, 100);
  assert.equal(u.searchParams.get("start"), "2026-11-01");
  assert.equal(u.searchParams.get("end"), "2026-12-12");
});

test("bars parser: volumes by contract and day; odd entries left out; the next page token", () => {
  const got = parseBarsPage({
    bars: {
      SOFI261218C00015000: [
        { t: "2026-12-10T05:00:00Z", v: 100 },
        { t: "2026-12-11T05:00:00Z", v: "50" },
        { t: "bad", v: 5 },
        { t: "2026-12-12T05:00:00Z", v: -1 },
      ],
      junk: "x",
    },
    next_page_token: "abc",
  });
  assert.deepEqual(got.bars.get("SOFI261218C00015000"), [
    { day: "2026-12-10", v: 100 },
    { day: "2026-12-11", v: 50 },
  ]);
  assert.equal(got.bars.has("junk"), false);
  assert.equal(got.next, "abc");
  assert.equal(parseBarsPage(null).bars.size, 0);
});

test("prior sessions: the 20 sessions before the day, newest first, weekends skipped", () => {
  const s = priorSessions("2026-12-14", 20);
  assert.equal(s.length, 20);
  assert.equal(s[0], "2026-12-11");
  assert.ok(!s.includes("2026-12-13") && !s.includes("2026-12-12"));
});

test("the contract's own average: sessions without a bar count as zero, from its first bar in the window", () => {
  const sessions = priorSessions("2026-12-14", 20);
  // First bar on 2026-12-08; bars on three of the four sessions 12-08..12-11.
  const a = averageOf([{ day: "2026-12-08", v: 100 }, { day: "2026-12-10", v: 200 }, { day: "2026-12-11", v: 100 }, { day: "2026-12-14", v: 9999 }], sessions);
  assert.deepEqual(a, { mean: 100, days: 4 });
  // No bar in the window: answered, but no history to compare with.
  assert.deepEqual(averageOf([], sessions), { mean: 0, days: 0 });
});

test("candidates: traded contracts with at least a day left, largest estimated premium first, capped", () => {
  const list = [
    c({ id: "A", volume: 50 }),
    c({ id: "B", volume: 500 }),
    c({ id: "C", volume: 900, expiry: "2026-12-14" }),
    c({ id: "D", volume: 300, bid: 2, ask: 2.2 }),
  ];
  assert.deepEqual(candidateIds(list, "2026-12-14"), ["D", "B"]);
  assert.ok(BIG_RULE.candidates >= 20);
});

test("rows: the five measures, the read time and the source on every row; flags as written", () => {
  const readAt = "2026-12-14T21:05:00.000Z";
  const contracts = [
    // 3x open interest with 600 contracts; premium 600 x 0.42 x 100 = 25,200.
    c({ id: "SOFI261218C00015000", volume: 600, openInterest: 150, openInterestDate: "2026-12-11" }),
    // 8x its own 20-session average, mid 6.0, 2,000 contracts: premium $1.2M (whale).
    c({ id: "SOFI270115P00012000", type: "P", expiry: "2027-01-15", strike: 12, bid: 5.9, ask: 6.1, last: 6.2, volume: 2000, openInterest: 50_000 }),
    // Quiet: no flag.
    c({ id: "SOFI261218C00016000", strike: 16, volume: 120, openInterest: 10_000 }),
  ];
  const avg = new Map([
    ["SOFI270115P00012000", { mean: 250, days: 20 }],
    ["SOFI261218C00015000", { mean: 0, days: 0 }],
  ]);
  const rows = bigRows("SOFI", contracts, 13, "2026-12-14", readAt, avg);
  assert.equal(rows.length, 2);
  const [put, call] = rows;
  assert.equal(put.id, "SOFI270115P00012000");
  assert.deepEqual(put.flags, ["vs-average", "whale"]);
  assert.equal(put.volAvg, 8);
  assert.equal(put.avgVolume, 250);
  assert.equal(put.avgDays, 20);
  assert.equal(put.premium, 1_200_000);
  assert.ok(Math.abs(put.strikeVsSpot - (12 / 13 - 1)) < 1e-12);
  assert.equal(put.daysLeft, 32);
  assert.equal(put.side, "at or above the ask");
  assert.equal(call.id, "SOFI261218C00015000");
  assert.deepEqual(call.flags, ["vol-oi"]);
  assert.equal(call.volOi, 4);
  assert.equal(call.volAvg, null, "no history: no multiple, no flag");
  assert.equal(call.oiDate, "2026-12-11");
  assert.equal(call.daysLeft, 4);
  for (const r of rows) {
    assert.equal(r.readAt, readAt);
    assert.equal(r.source, BIG_SOURCE_LABEL);
    assert.equal(r.spot, 13);
  }
});

test("rows without averages (bars not answered) still carry the other measures and say so", () => {
  const rows = bigRows("SOFI", [c({ volume: 3000, openInterest: 100 })], 13, "2026-12-14", "2026-12-14T21:05:00.000Z", null);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].avgVolume, null);
  assert.equal(rows[0].avgDays, null);
  assert.deepEqual(rows[0].flags, ["vol-oi"]);
});

test("read order: most-traded underlyings first by their last read, then the seed list in its own order", () => {
  const order = readOrder({ NVDA: 900_000, SOFI: 120_000, TSLA: 1_500_000, junk$: 5 }, ["SPY", "NVDA", "AAPL", "bad sym", "TSLA"]);
  assert.deepEqual(order, ["TSLA", "NVDA", "SOFI", "SPY", "AAPL"]);
});
