import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFundingRead, buildRealisedRead, levelFits, parseCoinbaseCloses, parseOkxFunding, realisedDailySwing } from "./crypto-funding.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP, 2026-12-01.
const OKX = { code: "0", data: [{ fundingRate: "0.0000668463232988", fundingTime: "1796169600000", instId: "BTC-USDT-SWAP", prevFundingTime: "1796140800000", settFundingRate: "0.0000775424219026", ts: "1796161751611" }], msg: "" };
// Trimmed from api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400 (newest first).
const CANDLES = [
  [1796083200, 59188.94, 61435.11, 59539.81, 60270.69, 10798.8],
  [1795996800, 57776.64, 60566.41, 59936.62, 59539.5, 12092.0],
  [1795910400, 58200.35, 60927.99, 59315.85, 59938.8, 7033.7],
];

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({ venue: "kalshi", title: "Bitcoin price on Dec 5, 2026 at 5pm EST?", category: "Crypto", closesAt: "2026-12-05T22:00:00Z", rules: "", outcomes: [{ label: "$62,000 or above", price: 0.35 }], ...over });

test("OKX funding parses with its period length", () => {
  const f = parseOkxFunding(OKX)!;
  assert.equal(f.hours, 8);
  assert.ok(Math.abs(f.rate - 0.0000668463232988) < 1e-15);
  assert.equal(parseOkxFunding({ code: "51001", data: [], msg: "Instrument ID does not exist" }), null);
});

test("funding read says which side pays, in plain words, and gives no chance", () => {
  const read = buildFundingRead("BTC", { rate: 0.0000668, hours: 8, time: 1796161751611 });
  assert.match(read.value, /^\+0\.0067% every 8 hours \(about \+7\.3% a year\)$/);
  assert.match(read.detail, /betting on a rise/);
  assert.equal(read.chance, undefined);
  const neg = buildFundingRead("ETH", { rate: -0.0002, hours: 8, time: 1796161751611 });
  assert.match(neg.detail, /Negative/);
});

test("Coinbase candles: the running day is left out, oldest first", () => {
  const now = 1796161751611; // 2026-12-01 16:29 UTC: the candle opened 2026-12-01 00:00 is still running.
  const closes = parseCoinbaseCloses(CANDLES, now);
  assert.deepEqual(closes.map((c) => c.close), [59938.8, 59539.5]);
  assert.equal(parseCoinbaseCloses(CANDLES, 1796169600000 + 3600000).length, 3); // an hour into 2026-12-02
  assert.deepEqual(parseCoinbaseCloses({ message: "NotFound" }, now), []);
});

test("realised daily swing is the sample deviation of log returns", () => {
  const flat = Array.from({ length: 31 }, (_, i) => ({ close: 100 * Math.exp(0.01 * (i % 2 === 0 ? 1 : -1) * (i > 0 ? 1 : 0)) }));
  const s = realisedDailySwing(flat)!;
  assert.ok(s > 0.015 && s < 0.025, String(s));
  assert.equal(realisedDailySwing(flat.slice(0, 5)), null);
});

test("realised read sets the implied swing beside it", () => {
  const read = buildRealisedRead("BTC", 0.021, { time: 1796083200000, close: 60270.69 }, 47.94);
  assert.match(read.value, /±2\.1% a day \(options imply ±2\.5%\)/);
  assert.equal(read.chance, undefined);
});

test("a level far from the price, or another number, is not this source's question", () => {
  assert.ok(levelFits(q({}), 60270));
  assert.ok(levelFits(q({ title: "Bitcoin up or down on Dec 5?", outcomes: [{ label: "Up", price: 0.5 }] }), 60270));
  assert.ok(!levelFits(q({ outcomes: [{ label: "1,000 or above", price: 0.5 }] }), 60270));
  assert.ok(!levelFits(q({ outcomes: [{ label: "10000 coins", price: 0.5 }] }), 60270));
});
