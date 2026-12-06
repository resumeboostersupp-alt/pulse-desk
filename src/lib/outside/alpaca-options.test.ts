import assert from "node:assert/strict";
import { test } from "node:test";
import { chainSnapshotsUrl, contractsUrl, OPTIONS_FEED_LABEL, parseChainPage, parseContractsPage, withOpenInterest } from "./alpaca-options.ts";

// Shape from docs.alpaca.markets/reference/optionchain (read 2026-12-06); values invented.
export const SNAPSHOT_PAGE = {
  snapshots: {
    AAPL261218C00200000: {
      greeks: { delta: 0.52, gamma: 0.031, rho: 0.04, theta: -0.21, vega: 0.12 },
      impliedVolatility: 0.28,
      latestQuote: { ap: 5.2, as: 12, ax: "C", bp: 5.0, bs: 30, bx: "X", c: "A", t: "2026-12-04T20:59:58.123Z" },
      latestTrade: { c: "I", p: 5.1, s: 3, t: "2026-12-04T20:44:10Z", x: "C" },
      dailyBar: { c: 5.1, h: 5.6, l: 4.7, n: 120, o: 5.0, t: "2026-12-04T05:00:00Z", v: 1500, vw: 5.12 },
      prevDailyBar: { c: 4.8, h: 5, l: 4.5, n: 90, o: 4.7, t: "2026-12-03T05:00:00Z", v: 900, vw: 4.8 },
    },
    AAPL261218P00200000: {
      impliedVolatility: 0.3,
      latestQuote: { ap: 4.9, as: 5, bp: 0, bs: 0, t: "2026-12-04T20:59:59Z" },
    },
    "NOT-A-CONTRACT": { impliedVolatility: 0.5 },
  },
  next_page_token: "abc",
};

test("parseChainPage reads every field and leaves out what does not parse", () => {
  const page = parseChainPage(SNAPSHOT_PAGE);
  assert.equal(page.next, "abc");
  assert.equal(page.contracts.length, 2);
  const call = page.contracts.find((c) => c.type === "C")!;
  assert.deepEqual(call, {
    id: "AAPL261218C00200000",
    expiry: "2026-12-18",
    type: "C",
    strike: 200,
    bid: 5.0,
    ask: 5.2,
    bidSize: 30,
    askSize: 12,
    quoteAt: Date.parse("2026-12-04T20:59:58.123Z"),
    last: 5.1,
    lastSize: 3,
    lastAt: Date.parse("2026-12-04T20:44:10Z"),
    volume: 1500,
    prevClose: 4.8,
    iv: 0.28,
    delta: 0.52,
    gamma: 0.031,
    theta: -0.21,
    vega: 0.12,
    openInterest: null,
    openInterestDate: null,
  });
  const put = page.contracts.find((c) => c.type === "P")!;
  assert.equal(put.bid, 0, "a zero bid is a real quote");
  assert.equal(put.volume, 0, "no daily bar means nothing traded");
  assert.equal(put.delta, null);
  assert.equal(put.last, null);
  assert.deepEqual(parseChainPage(null), { contracts: [], next: null });
  assert.deepEqual(parseChainPage({ snapshots: [] }), { contracts: [], next: null });
});

test("parseContractsPage reads open interest; withOpenInterest attaches it", () => {
  const got = parseContractsPage({ option_contracts: [{ symbol: "AAPL261218C00200000", open_interest: "4321", open_interest_date: "2026-12-03" }, { symbol: "X", open_interest: null }, { open_interest: "5" }], next_page_token: null });
  assert.deepEqual([...got.oi], [["AAPL261218C00200000", { oi: 4321, date: "2026-12-03" }]]);
  const merged = withOpenInterest(parseChainPage(SNAPSHOT_PAGE).contracts, got.oi);
  assert.equal(merged.find((c) => c.type === "C")?.openInterest, 4321);
  assert.equal(merged.find((c) => c.type === "P")?.openInterest, null);
});

test("urls ask for the indicative feed, never OPRA, and carry the filters", () => {
  const u = new URL(chainSnapshotsUrl({ symbol: "AAPL", spot: 200, expiry: "2026-12-18", band: 0.2, pageToken: "t1" }));
  assert.equal(u.host, "data.alpaca.markets");
  assert.equal(u.pathname, "/v1beta1/options/snapshots/AAPL");
  assert.equal(u.searchParams.get("feed"), "indicative");
  assert.equal(u.searchParams.get("expiration_date"), "2026-12-18");
  assert.equal(u.searchParams.get("strike_price_gte"), "160.00");
  assert.equal(u.searchParams.get("strike_price_lte"), "240.00");
  assert.equal(u.searchParams.get("page_token"), "t1");
  const c = new URL(contractsUrl("AAPL", "2026-12-18", 200, 0.2));
  assert.equal(c.host, "paper-api.alpaca.markets");
  assert.equal(c.searchParams.get("underlying_symbols"), "AAPL");
  assert.match(OPTIONS_FEED_LABEL, /indicative/);
  assert.doesNotMatch(OPTIONS_FEED_LABEL, /real[- ]time/i);
});
