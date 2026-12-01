import { test } from "node:test";
import assert from "node:assert/strict";
import { CFTC_MARKETS, cotRequestUrl, marketFor, netPercentile, parseCotRows, positioningSentence, type CotWeek } from "./cftc.ts";

// Trimmed from publicreporting.cftc.gov/resource/6dca-aqww.json, E-MINI S&P 500, 2026-12-01.
const ROWS = [
  { report_date_as_yyyy_mm_dd: "2026-11-24T00:00:00.000", market_and_exchange_names: "E-MINI S&P 500 - CHICAGO MERCANTILE EXCHANGE", open_interest_all: "2177354", noncomm_positions_long_all: "290984", noncomm_positions_short_all: "343230", comm_positions_long_all: "1549500", comm_positions_short_all: "1622038" },
  { report_date_as_yyyy_mm_dd: "2026-11-17T00:00:00.000", market_and_exchange_names: "E-MINI S&P 500 - CHICAGO MERCANTILE EXCHANGE", open_interest_all: "2096958", noncomm_positions_long_all: "241667", noncomm_positions_short_all: "335633", comm_positions_long_all: "1520500", comm_positions_short_all: "1554012" },
  { report_date_as_yyyy_mm_dd: "2023-01-31T00:00:00.000", market_and_exchange_names: "E-MINI S&P 500 - CHICAGO MERCANTILE EXCHANGE", open_interest_all: "2061419", noncomm_positions_long_all: "253439", noncomm_positions_short_all: "475696", comm_positions_long_all: "1519069", comm_positions_short_all: "1284283" },
];

test("parseCotRows: nets, share of open interest, oldest first", () => {
  const w = parseCotRows(ROWS);
  assert.equal(w.length, 3);
  assert.deepEqual(w.map((x) => x.date), ["2023-01-31", "2026-11-17", "2026-11-24"]);
  const last = w[2];
  assert.equal(last.largeSpecNet, 290984 - 343230);
  assert.equal(last.commercialNet, 1549500 - 1622038);
  assert.equal(last.openInterest, 2177354);
  assert.ok(Math.abs(last.netShareOfOpenInterest - -52246 / 2177354) < 1e-12);
});

test("parseCotRows: skips broken rows and non-arrays", () => {
  assert.deepEqual(parseCotRows({ error: true }), []);
  assert.deepEqual(parseCotRows([{ report_date_as_yyyy_mm_dd: "x" }, null, { ...ROWS[0], open_interest_all: "" }]), []);
});

function weeks(shares: number[]): CotWeek[] {
  const start = Date.UTC(2023, 11, 5);
  return shares.map((s, i) => ({
    date: new Date(start + i * 7 * 86400000).toISOString().slice(0, 10),
    largeSpecNet: Math.round(s * 1000), commercialNet: 0, openInterest: 1000, netShareOfOpenInterest: s,
  }));
}

test("netPercentile: share of earlier weeks below the latest", () => {
  const hist = Array.from({ length: 100 }, (_, i) => i / 1000); // 0 .. 0.099
  assert.equal(netPercentile(weeks([...hist, 0.0795])), 80 / 100);
  assert.equal(netPercentile(weeks([...hist, -1])), 0);
  assert.equal(netPercentile(weeks([...hist, 1])), 1);
});

test("netPercentile: too little history is null; weeks older than three years are dropped", () => {
  assert.equal(netPercentile(weeks(Array(30).fill(0.1))), null);
  const old = weeks([...Array(200).fill(0.5), ...Array(60).fill(0), 0.1]);
  // 260 weeks in all; only the last ~156 earlier weeks count, of which ~96 are 0.5 (above) and 60 are 0 (below).
  const p = netPercentile(old)!;
  assert.ok(p > 0.35 && p < 0.42, String(p));
});

test("positioningSentence: plain words, long and short", () => {
  const w = weeks([0.12])[0];
  assert.equal(positioningSentence(w, 0.8), "Large speculators are net long 12% of open interest, higher than in 80% of weeks over the past three years.");
  const s = { ...w, largeSpecNet: -24, netShareOfOpenInterest: -0.024 };
  assert.match(positioningSentence(s, 0.1), /^Large speculators are net short 2% of open interest, less short than in 10% of weeks/);
  assert.match(positioningSentence(w, null), /too little history/);
});

test("marketFor: the nine funds and the main futures; unknown symbols get nothing", () => {
  assert.equal(marketFor("spy")?.code, "13874A");
  assert.equal(marketFor("IWM")?.name, "RUSSELL E-MINI - CHICAGO MERCANTILE EXCHANGE");
  assert.equal(marketFor("TLT")?.code, "020601");
  assert.equal(marketFor("IEF")?.code, "043602");
  assert.equal(marketFor("GLD")?.code, "088691");
  assert.equal(marketFor("DBC"), null);
  assert.equal(marketFor("crude")?.code, "067651");
  assert.equal(marketFor("BTC")?.code, "133741");
  assert.equal(marketFor("EUR")?.code, "099741");
  assert.equal(marketFor("YEN")?.code, "097741");
  // Must NOT match: a single stock, an empty string, an object-prototype key.
  assert.equal(marketFor("AAPL"), null);
  assert.equal(marketFor(""), null);
  assert.equal(marketFor("constructor"), null);
  // Look-alikes that must NOT map to a futures market: gold miners, the VIX, the S&P index itself, word-like tickers.
  for (const k of ["GDX", "VIX", "SPX", "S&P", "GOLDMAN", "OILS", "TOWER"]) assert.equal(marketFor(k), null, k);
  // Five that must map.
  for (const [k, c] of [["QQQ", "209742"], ["SLV", "084691"], ["USO", "067651"], ["EEM", "244042"], ["ETH", "146021"]]) {
    assert.equal(marketFor(k)?.code, c, k);
  }
  for (const k of ["SPY", "IWM", "EFA", "EEM", "VNQ", "TLT", "IEF", "GLD", "DBC"]) assert.ok(k in CFTC_MARKETS, k);
});

test("cotRequestUrl: one request, one market, three years", () => {
  const u = new URL(cotRequestUrl("13874A", Date.UTC(2026, 11, 1)));
  assert.equal(u.hostname, "publicreporting.cftc.gov");
  assert.equal(u.pathname, "/resource/6dca-aqww.json");
  assert.match(u.searchParams.get("$where")!, /cftc_contract_market_code='13874A' AND report_date_as_yyyy_mm_dd>='2023-11-1\d'/);
  assert.equal(u.searchParams.get("$order"), "report_date_as_yyyy_mm_dd DESC");
  assert.ok(Number(u.searchParams.get("$limit")) >= 160);
});
