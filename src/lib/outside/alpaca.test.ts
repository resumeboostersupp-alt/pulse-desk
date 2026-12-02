import { test } from "node:test";
import assert from "node:assert/strict";
import { AlpacaRefused, alpacaKeys, chainUrl, fetchChain, fetchStockSnapshots, parseOptionSnapshots, parseStockSnapshots, snapshotsUrl } from "./alpaca.ts";
import { summariseChain } from "../options-activity.ts";

const KEYS = { id: "test-id", secret: "test-secret" };
const STOCKS = {
  AAPL: { latestTrade: { p: 200.5, s: 10, t: "2026-12-02T15:30:01.5Z" }, latestQuote: { ap: 200.6, bp: 200.4, t: "2026-12-02T15:30:02Z" }, dailyBar: { c: 200.5, t: "2026-12-02T05:00:00Z" }, prevDailyBar: { c: 198, h: 199, l: 197, o: 197.5, t: "2026-12-01T05:00:00Z", v: 1000 } },
  NOPE: { latestTrade: null, latestQuote: { ap: 0, bp: 0 } },
  ZERO: { latestTrade: { p: 0, t: "2026-12-02T15:30:00Z" } },
};
const page = (extra: Record<string, unknown> = {}, next: string | null = null) => ({
  next_page_token: next,
  snapshots: {
    AAPL261218C00200000: { latestQuote: { ap: 5.2, bp: 5.0, t: "2026-12-02T15:14:00Z" }, latestTrade: { p: 5.1 }, impliedVolatility: 0.31, greeks: { delta: 0.52 }, dailyBar: { v: 1200 } },
    AAPL261218P00200000: { latestQuote: { ap: 4.8, bp: 4.6, t: "2026-12-02T15:15:00Z" }, impliedVolatility: 0.3, dailyBar: { v: 800 } },
    AAPL261218C00210000: { latestQuote: { ap: 1.5, bp: 1.4, t: "2026-12-02T15:10:00Z" } },
    "not a contract": { latestQuote: { ap: 1, bp: 1 } },
    ...extra,
  },
});

function fakeFetch(answers: Array<{ status: number; body?: unknown }>, seen: Array<{ url: string; headers: Record<string, string> }> = []): typeof fetch {
  let i = 0;
  return (async (url: string, init?: { headers?: Record<string, string> }) => {
    seen.push({ url: String(url), headers: init?.headers ?? {} });
    const a = answers[Math.min(i++, answers.length - 1)];
    return new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

test("keys: both are needed, and blanks do not count", () => {
  assert.equal(alpacaKeys({}), null);
  assert.equal(alpacaKeys({ ALPACA_KEY_ID: "a" }), null);
  assert.equal(alpacaKeys({ ALPACA_KEY_ID: "a", ALPACA_SECRET_KEY: "  " }), null);
  assert.deepEqual(alpacaKeys({ ALPACA_KEY_ID: " a ", ALPACA_SECRET_KEY: "b" }), { id: "a", secret: "b" });
  assert.deepEqual(alpacaKeys({ Alpaca_Key_Marketdata: "a", Alpaca_secret_key: "b" }), { id: "a", secret: "b" });
});

test("stock snapshots: price, previous close, time, bid and ask; unusable symbols are left out", () => {
  const quotes = parseStockSnapshots(STOCKS);
  assert.equal(quotes.length, 1);
  assert.deepEqual(quotes[0], { id: "AAPL", price: 200.5, prevClose: 198, asOf: Date.parse("2026-12-02T15:30:01.5Z"), bid: 200.4, ask: 200.6 });
  assert.deepEqual(parseStockSnapshots(null), []);
  assert.deepEqual(parseStockSnapshots([1, 2]), []);
  assert.deepEqual(parseStockSnapshots({ message: "forbidden" }), []);
});

test("option snapshots: contracts parse from their symbols; no daily bar is zero volume; no open interest", () => {
  const got = parseOptionSnapshots(page());
  assert.equal(got.contracts.length, 3);
  const call = got.contracts.find((c) => c.id === "AAPL261218C00200000");
  assert.deepEqual(call, { id: "AAPL261218C00200000", expiry: "2026-12-18", type: "C", strike: 200, volume: 1200, openInterest: null, iv: 0.31, bid: 5.0, ask: 5.2 });
  assert.equal(got.contracts.find((c) => c.strike === 210)?.volume, 0);
  assert.equal(got.newest, Date.parse("2026-12-02T15:15:00Z"));
  assert.equal(got.next, null);
  assert.deepEqual(parseOptionSnapshots({}), { contracts: [], newest: null, next: null });
  assert.equal(parseOptionSnapshots(page({}, "abc")).next, "abc");
});

test("urls: the IEX feed for stocks; the indicative feed, a date window and a strike band for chains", () => {
  assert.equal(snapshotsUrl(["AAPL", "MSFT"]), "https://data.alpaca.markets/v2/stocks/snapshots?symbols=AAPL,MSFT&feed=iex");
  const u = new URL(chainUrl("AAPL", 200, "2026-12-02", "tok"));
  assert.equal(u.pathname, "/v1beta1/options/snapshots/AAPL");
  assert.equal(u.searchParams.get("feed"), "indicative");
  assert.equal(u.searchParams.get("expiration_date_gte"), "2026-12-02");
  assert.equal(u.searchParams.get("expiration_date_lte"), "2027-01-16");
  assert.equal(u.searchParams.get("strike_price_gte"), "150.00");
  assert.equal(u.searchParams.get("strike_price_lte"), "250.00");
  assert.equal(u.searchParams.get("page_token"), "tok");
});

test("fetchChain: one price read then the chain; keys go in headers only; the summary gives an implied move", async () => {
  const seen: Array<{ url: string; headers: Record<string, string> }> = [];
  const got = await fetchChain("AAPL", KEYS, "2026-12-02", fakeFetch([{ status: 200, body: STOCKS }, { status: 200, body: page() }], seen));
  assert.ok(got);
  assert.equal(got.truncated, false);
  assert.equal(got.chain.spot, 200.5);
  assert.equal(got.chain.asOf, "2026-12-02T15:15:00.000Z");
  assert.equal(seen.length, 2);
  for (const s of seen) {
    assert.equal(s.headers["APCA-API-KEY-ID"], "test-id");
    assert.equal(s.headers["APCA-API-SECRET-KEY"], "test-secret");
    assert.ok(!s.url.includes("test-id") && !s.url.includes("test-secret"));
  }
  const summary = summariseChain(got.chain, "2026-12-02T15:31:00Z", "2026-12-02");
  assert.equal(summary.calls, 1200);
  assert.equal(summary.puts, 800);
  assert.equal(summary.move?.strike, 200);
  assert.ok(Math.abs((summary.move?.straddle ?? 0) - 9.8) < 1e-9);
});

test("fetchChain: follows pages up to the cap and says when it stopped early", async () => {
  const more = (n: number) => page({ [`AAPL261218C00${220 + n}000`]: { dailyBar: { v: 1 } } }, "next");
  const got = await fetchChain("AAPL", KEYS, "2026-12-02", fakeFetch([{ status: 200, body: STOCKS }, { status: 200, body: more(1) }, { status: 200, body: more(2) }, { status: 200, body: more(3) }, { status: 200, body: page() }]));
  assert.ok(got);
  assert.equal(got.truncated, true);
});

test("fetchChain: no price or no contracts gives null", async () => {
  assert.equal(await fetchChain("AAPL", KEYS, "2026-12-02", fakeFetch([{ status: 200, body: {} }])), null);
  assert.equal(await fetchChain("AAPL", KEYS, "2026-12-02", fakeFetch([{ status: 200, body: STOCKS }, { status: 200, body: { snapshots: {} } }])), null);
  assert.equal(await fetchChain("AAPL", KEYS, "2026-12-02", fakeFetch([{ status: 500 }])), null);
});

test("refusals: 401, 403 and 429 throw AlpacaRefused and nothing else is tried", async () => {
  for (const status of [401, 403, 429]) {
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    await assert.rejects(fetchStockSnapshots(["AAPL"], KEYS, fakeFetch([{ status }], seen)), (e) => e instanceof AlpacaRefused && e.status === status);
    assert.equal(seen.length, 1);
  }
});

test("fetchStockSnapshots: only plain stock symbols are asked for; none means no request", async () => {
  const seen: Array<{ url: string; headers: Record<string, string> }> = [];
  assert.deepEqual(await fetchStockSnapshots(["BTC-USD", "ES=F", "EURUSD=X"], KEYS, fakeFetch([{ status: 200, body: STOCKS }], seen)), []);
  assert.equal(seen.length, 0);
  const quotes = await fetchStockSnapshots(["AAPL", "BTC-USD"], KEYS, fakeFetch([{ status: 200, body: STOCKS }], seen));
  assert.equal(quotes.length, 1);
  assert.ok(seen[0].url.endsWith("symbols=AAPL&feed=iex"));
});
