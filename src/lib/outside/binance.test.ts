import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBinanceRead, makeBinanceReader, matchBinancePair, parseDay, parseLastMinute, resetBinance } from "./binance.ts";
import type { OutsideQuestion } from "./types.ts";

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({ venue: "polymarket", title: "Bitcoin above 60,000 on December 5?", category: "crypto", closesAt: null, rules: "", outcomes: [{ label: "Yes", price: 0.4 }], ...over });
const RULES = 'This market will resolve to "Yes" if the Binance 1 minute candle for BTC/USDT closing at 12:00 in the ET timezone (noon) on the date specified in the title has a final "Close" price above 60,000.';
// Real answer from data-api.binance.vision, 2026-12-02 (two one-minute candles).
const KLINES = [[1796248500000, "59130.69000000", "59182.27000000", "59130.68000000", "59182.27000000", "12.93186000", 1796248559999, "764938.56449230", 3319, "11.98325000", "708823.72011630", "0"], [1796248560000, "59182.27000000", "59226.30000000", "59182.27000000", "59196.99000000", "6.17078000", 1796248619999, "365366.24806400", 2544, "4.35272000", "257707.84735510", "0"]];
const NOW = 1796248590000; // inside the second candle

test("matchBinancePair: needs Binance and a pair in the rules", () => {
  assert.deepEqual(matchBinancePair(q({ rules: RULES })), { symbol: "BTCUSDT", base: "BTC", quote: "USDT" });
  assert.equal(matchBinancePair(q({ rules: "Hyperliquid (HYPE/USDT) on Binance" }))?.symbol, "HYPEUSDT");
  assert.equal(matchBinancePair(q({ rules: "Resolves on Coinbase's BTC/USD price." })), null);
  assert.equal(matchBinancePair(q({ rules: "Resolves on Binance." })), null, "no pair named");
});

test("parseLastMinute: the newest finished candle, never the one still forming", () => {
  assert.deepEqual(parseLastMinute(KLINES, NOW), { closeTime: 1796248559999, close: 59182.27 });
  assert.deepEqual(parseLastMinute(KLINES, NOW + 60_000), { closeTime: 1796248619999, close: 59196.99 });
  assert.equal(parseLastMinute({ code: -1121, msg: "Invalid symbol." }, NOW), null);
});

test("parseDay and the read's wording", () => {
  const day = parseDay({ highPrice: "60100.5", lowPrice: "58000", priceChangePercent: "-1.25" });
  assert.deepEqual(day, { high: 60100.5, low: 58000, change: -0.0125 });
  assert.equal(parseDay({ highPrice: "0" }), null);
  const read = buildBinanceRead({ symbol: "BTCUSDT", base: "BTC", quote: "USDT" }, { closeTime: 1796248559999, close: 59182.27 }, day);
  assert.equal(read.value, "59,182.27 USDT");
  assert.match(read.detail, /between 58,000 and 60,100\.5 and is down 1\.3%/);
  assert.equal(read.chance, undefined, "context only, never a chance");
});

test("reader: two requests to the one host, kept a minute; a refusal pauses it and nothing else is asked", async () => {
  resetBinance();
  const asked: string[] = [];
  const ok = (async (url: string) => {
    asked.push(url);
    const body = url.includes("klines") ? KLINES : { highPrice: "60000", lowPrice: "58000", priceChangePercent: "1.0" };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  const reader = makeBinanceReader(ok);
  const reads = await reader(q({ rules: RULES }), NOW);
  assert.equal(reads.length, 1);
  assert.equal(asked.length, 2);
  assert.ok(asked.every((u) => new URL(u).host === "data-api.binance.vision"));
  await reader(q({ rules: RULES }), NOW + 5000);
  assert.equal(asked.length, 2, "second ask within a minute uses the kept answer");
  assert.deepEqual(await reader(q({ rules: "Coinbase BTC/USD" }), NOW), []);
  assert.deepEqual(await reader(q({ rules: RULES, closesAt: new Date(NOW - 1000).toISOString() }), NOW), [], "closed question");

  resetBinance();
  let n = 0;
  const refuse = (async () => { n++; return new Response("", { status: 451 }); }) as unknown as typeof fetch;
  const r2 = makeBinanceReader(refuse);
  assert.deepEqual(await r2(q({ rules: RULES }), NOW), []);
  assert.deepEqual(await r2(q({ rules: RULES }), NOW + 3600_000), []);
  assert.equal(n, 1, "one refusal, then silent for a day");
  resetBinance();
});
