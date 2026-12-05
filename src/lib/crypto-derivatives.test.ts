import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, memory, status } from "./__fixtures__/free-feeds/kit.ts";
import { loadBitfinexMargin, loadBybit, loadCrossFunding, loadCryptoDerivatives, loadDeribitVol, loadKrakenFutures, loadOkxPositioning } from "./crypto-derivatives.server.ts";
import { deribitRow, parseDvolCandles, parseFundingHistory, parseHistoricalVol } from "./outside/deribit-vol.ts";
import { parseCrossFunding } from "./outside/hyperliquid-funding.ts";
import { parseOkxPositioning } from "./outside/okx-positioning.ts";
import { parseKrakenFundingHistory, parseKrakenTickers } from "./outside/kraken-futures.ts";
import { bybitOn, parseBybit } from "./outside/bybit-positioning.ts";
import { bitfinexRow, parseStat } from "./outside/bitfinex-margin.ts";

const NOW = Date.parse("2026-12-05T19:00:00Z");
const MIN = 60_000;
const close = (a: number | null, b: number, eps = 1e-12) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test("Deribit parsers: DVOL candles, realised volatility, funding; empty answers give nulls", () => {
  const d = parseDvolCandles(fixture("deribit-dvol.json"));
  assert.equal(d.dvol, 98.46);
  assert.equal(d.dvol30dAgo, 42.27);
  assert.equal(d.dvolLow, 36.89);
  assert.ok((d.dvolHigh as number) >= 132.15);
  close(parseHistoricalVol(fixture("deribit-hv.json")), 92.05051531233205);
  const f = parseFundingHistory(fixture("deribit-funding.json"));
  close(f.funding8h, -0.0011750408282929937);
  assert.ok(f.funding8hDay != null && Number.isFinite(f.funding8hDay));
  const r = deribitRow("BTC", fixture("deribit-dvol.json"), fixture("deribit-hv.json"), fixture("deribit-funding.json"))!;
  close(r.premium, 98.46 - 92.05051531233205, 1e-9);
  assert.deepEqual(parseDvolCandles({ error: 1 }), { dvol: null, dvol30dAgo: null, dvolLow: null, dvolHigh: null });
  assert.equal(parseHistoricalVol(null), null);
  assert.equal(deribitRow("ETH", null, null, null), null);
});

test("Deribit loader: six requests, kept 15 minutes, a 429 pauses the feed for a day and keeps the last figures", async () => {
  const sql = await memory();
  let refuse = false;
  const ff = fakeFetch([
    [/get_volatility_index_data/, (u: string) => (refuse ? status(429)() : new Response(JSON.stringify(fixture("deribit-dvol.json")), { status: 200 }))],
    [/get_historical_volatility/, fixture("deribit-hv.json")],
    [/get_funding_rate_history/, fixture("deribit-funding.json")],
  ]);
  const a = await loadDeribitVol({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 6);
  assert.ok(ff.calls.every((c) => new URL(c.url).host === "www.deribit.com"));
  assert.deepEqual(a.data!.map((r) => r.coin), ["BTC", "ETH"]);
  assert.equal(a.note, null);
  assert.equal(a.readAt, new Date(NOW).toISOString());
  await loadDeribitVol({ sql, fetch: ff.fetch, now: NOW + 10 * MIN });
  assert.equal(ff.calls.length, 6, "kept 15 minutes");
  refuse = true;
  const b = await loadDeribitVol({ sql, fetch: ff.fetch, now: NOW + 16 * MIN });
  assert.match(b.note!, /turned a request down.*429.*a day/);
  assert.equal(b.data!.length, 2, "the last figures are kept");
  const n = ff.calls.length;
  const c = await loadDeribitVol({ sql, fetch: ff.fetch, now: NOW + 5 * 3600_000 });
  assert.equal(ff.calls.length, n, "not asked again within the day");
  assert.match(c.note!, /not asking it again/);
  refuse = false;
  await loadDeribitVol({ sql, fetch: ff.fetch, now: NOW + 16 * MIN + 86400_000 + 1 });
  assert.ok(ff.calls.length > n, "asked again after a day");
});

test("Hyperliquid cross-venue funding: rates put on an 8-hour footing, focus coins first, spread", async () => {
  const d = parseCrossFunding(fixture("hyperliquid-predicted.json"))!;
  assert.deepEqual(d.focus.map((c) => c.coin), ["BTC", "ETH", "SOL"]);
  assert.equal(d.coins, 5);
  const btc = d.focus[0];
  close(btc.venues.find((v) => v.venue === "Hyperliquid")!.rate8h, 0.0000125 * 8);
  close(btc.venues.find((v) => v.venue === "Binance")!.rate8h, 0.00009297);
  close(btc.spread, 0.0001 - 0.00005522);
  assert.equal(parseCrossFunding({}), null);
  assert.equal(parseCrossFunding([["X", [["HlPerp", { fundingRate: "nan" }]]]]), null);

  const sql = await memory();
  const ff = fakeFetch([[/hyperliquid/, fixture("hyperliquid-predicted.json")]]);
  const v = await loadCrossFunding({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls[0].method, "POST");
  assert.equal(ff.calls[0].body, JSON.stringify({ type: "predictedFundings" }));
  assert.equal(ff.calls[0].headers["User-Agent"], "PulseDesk/1.0 (personal research)");
  assert.equal(v.data!.coins, 5);
});

test("OKX positioning: ratio, taker buy share and open interest with week-before figures; loader asks one after another", async () => {
  const r = parseOkxPositioning("BTC", fixture("okx-ls.json"), fixture("okx-tv.json"), fixture("okx-oi.json"))!;
  assert.equal(r.ratio, 2.41);
  assert.equal(r.ratioWeekAgo, 3.11);
  close(r.takerBuyShare, 14191533136.5785 / (14191533136.5785 + 14930534967.0485));
  close(r.openInterest, 2229434512.7891);
  close(r.openInterestWeekAgo, 2817857643.9178);
  assert.equal(r.day, "2026-12-06", "16:00 UTC on Dec 5 is the start of Dec 6 in Hong Kong");
  assert.equal(parseOkxPositioning("BTC", { code: "50011", data: [] }, null, null), null);

  const sql = await memory();
  const ff = fakeFetch([[/long-short/, fixture("okx-ls.json")], [/taker-volume/, fixture("okx-tv.json")], [/open-interest-volume/, fixture("okx-oi.json")]]);
  const v = await loadOkxPositioning({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 6);
  assert.deepEqual(v.data!.map((x) => x.coin), ["BTC", "ETH"]);
  const refused = fakeFetch([[/okx/, status(403)]]);
  const sql2 = await memory();
  const w = await loadOkxPositioning({ sql: sql2, fetch: refused.fetch, now: NOW });
  assert.equal(refused.calls.length, 1, "stops at the first refusal");
  assert.equal(w.data, null);
  assert.match(w.note!, /403/);
});

test("Kraken Futures: perpetual tickers and funding history, relative rates on an 8-hour footing", async () => {
  const perps = parseKrakenTickers(fixture("kraken-tickers.json"));
  assert.deepEqual(perps.map((p) => p.coin), ["BTC", "ETH", "SOL"]);
  const btc = perps[0];
  close(btc.funding8h, 2.2108825e-5 * 8);
  close(btc.change24h, -0.1267);
  close(btc.openInterestUsd, 2336.2093 * (btc.mark as number), 1e-3);
  const h = parseKrakenFundingHistory(fixture("kraken-funding.json"));
  assert.ok(h.day != null && h.week != null);
  assert.deepEqual(parseKrakenFundingHistory({ rates: [] }), { day: null, week: null });
  assert.deepEqual(parseKrakenTickers(null), []);

  const sql = await memory();
  const ff = fakeFetch([[/tickers/, fixture("kraken-tickers.json")], [/historical-funding/, fixture("kraken-funding.json")]]);
  const v = await loadKrakenFutures({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(v.data!.perps.length, 3);
  await loadKrakenFutures({ sql, fetch: ff.fetch, now: NOW + 59 * MIN });
  assert.equal(ff.calls.length, 2, "kept an hour");
});

test("Bybit: switched off by default with no request; on, it parses both answers", async () => {
  assert.equal(bybitOn({}), false);
  assert.equal(bybitOn({ PULSE_BYBIT_ON: "1" }), true);
  const ff = fakeFetch([[/bybit/, { retCode: 0, result: { list: [] } }]]);
  const off = await loadBybit({ fetch: ff.fetch, now: NOW, env: {} });
  assert.equal(ff.calls.length, 0);
  assert.match(off.off!, /PULSE_BYBIT_ON=1/);
  assert.equal(off.data, null);

  const oi = { retCode: 0, result: { list: Array.from({ length: 8 }, (_, i) => ({ openInterest: String(50000 - i * 100), timestamp: String(NOW - i * 86400_000) })) } };
  const ratio = { retCode: 0, result: { list: Array.from({ length: 8 }, (_, i) => ({ buyRatio: String(0.5 + i / 100), sellRatio: "0.5", timestamp: String(NOW - i * 86400_000) })) } };
  const p = parseBybit("BTCUSDT", "BTC", oi, ratio)!;
  assert.deepEqual([p.openInterest, p.openInterestWeekAgo, p.buyShare], [50000, 49300, 0.5]);
  close(p.buyShareWeekAgo, 0.57, 1e-9);
  assert.equal(parseBybit("BTCUSDT", "BTC", { retCode: 10001 }, null), null);
  const sql = await memory();
  const on = fakeFetch([[/open-interest/, oi], [/account-ratio/, ratio]]);
  const v = await loadBybit({ sql, fetch: on.fetch, now: NOW, env: { PULSE_BYBIT_ON: "1" } });
  assert.equal(on.calls.length, 4);
  assert.equal(v.data!.length, 2);
});

test("Bitfinex margin: last and day-old values, long share; eight requests in turn", async () => {
  assert.equal(parseStat([1796495820000, 93307.43]), 93307.43);
  assert.equal(parseStat([[1796495820000, 1370.5]]), 1370.5);
  assert.equal(parseStat([]), null);
  const r = bitfinexRow("BTC", [1, 90], [1, 10], [[1, 80]], [[1, 20]])!;
  assert.deepEqual([r.longs, r.shorts, r.longsDayAgo, r.shortsDayAgo, r.longShare], [90, 10, 80, 20, 0.9]);
  const sql = await memory();
  const ff = fakeFetch([[/:long\/last/, [1, 90]], [/:short\/last/, [1, 10]], [/:long\/hist/, [[1, 80]]], [/:short\/hist/, [[1, 20]]]]);
  const v = await loadBitfinexMargin({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(ff.calls.length, 8);
  assert.match(ff.calls[2].url, new RegExp(`end=${NOW - 86400_000}`));
  assert.deepEqual(v.data!.map((x) => x.coin), ["BTC", "ETH"]);
});

test("the combined loader: one failing venue does not stop the others; nothing is NaN", async () => {
  const sql = await memory();
  const ff = fakeFetch([
    [/deribit/, status(500)],
    [/hyperliquid/, fixture("hyperliquid-predicted.json")],
    [/okx/, status(451)],
    [/tickers/, fixture("kraken-tickers.json")],
    [/historical-funding/, fixture("kraken-funding.json")],
    [/bitfinex/, [1, 5]],
  ]);
  const all = await loadCryptoDerivatives({ sql, fetch: ff.fetch, now: NOW });
  assert.equal(all.deribit.data, null);
  assert.match(all.deribit.note!, /could not be read/);
  assert.equal(all.funding.data!.coins, 5);
  assert.match(all.okx.note!, /451/);
  assert.ok(all.bybit.off);
  assert.ok(all.kraken.data && all.bitfinex.data);
  assert.ok(!JSON.stringify(all).includes("NaN"));
  assert.ok(!ff.calls.some((c) => /bybit|kalshi|binance\.com/.test(c.url)));
});
