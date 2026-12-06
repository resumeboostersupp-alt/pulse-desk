// Coin order-flow parsers and arithmetic against trimmed live answers (Coinbase and OKX, read 2026-12-06). No network.
//
//   node --experimental-strip-types --test src/lib/coin-flow.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as F from "./coin-flow.ts";

const fx = (name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/coin-flow/${name}`, import.meta.url), "utf8")) as unknown;

test("coinOf keeps plain coin codes only", () => {
  assert.equal(F.coinOf("BTC-USD"), "BTC");
  assert.equal(F.coinOf("sol"), "SOL");
  assert.equal(F.coinOf("ETH-USDT"), "ETH");
  assert.equal(F.coinOf("../etc"), null);
  assert.equal(F.coinOf(""), null);
});

test("Coinbase trades: the taker is the opposite of Coinbase's maker side; oldest first", () => {
  const t = F.parseCoinbaseTrades(fx("coinbase-trades.json"));
  assert.ok(t.length >= 50);
  for (let i = 1; i < t.length; i++) assert.ok(t[i].t >= t[i - 1].t);
  const raw = (fx("coinbase-trades.json") as Array<{ side: string; trade_id: number }>)[0];
  const first = t.find((x) => Math.abs(x.t - Date.parse((fx("coinbase-trades.json") as Array<{ time: string }>)[0].time)) < 1);
  assert.equal(first?.taker, raw.side === "buy" ? "sell" : "buy");
  const synthetic = F.parseCoinbaseTrades([{ side: "sell", size: "10", price: "50000", time: "2026-12-06T00:00:01Z" }, { side: "buy", size: "1", price: "50000", time: "2026-12-06T00:00:00Z" }, { side: "x", size: "1", price: "1", time: "bad" }]);
  assert.deepEqual(synthetic.map((x) => x.taker), ["sell", "buy"]);
  const s = F.tapeSample(synthetic)!;
  assert.equal(s.buyUsd, 500_000);
  assert.equal(s.sellUsd, 50_000);
  assert.ok(Math.abs(s.imbalance! - 450 / 550) < 1e-12);
  assert.equal(s.large.length, 1);
  assert.equal(s.large[0].whale, false);
  assert.equal(s.seconds, 1);
  assert.equal(F.tapeSample([]), null);
});

test("Coinbase book: spread, imbalance within 1% and 2%, a cumulative depth curve", () => {
  const b = F.parseCoinbaseBook(fx("coinbase-book.json"))!;
  assert.ok(b && b.bids[0][0] < b.asks[0][0]);
  const s = F.bookStats(b);
  assert.ok(s.spreadBps >= 0 && s.spreadBps < 5, `spread ${s.spreadBps}`);
  assert.ok(s.imbalance1! >= -1 && s.imbalance1! <= 1);
  assert.equal(s.depth.length, 20);
  for (let i = 1; i < 20; i++) assert.ok(s.depth[i].bidUsd >= s.depth[i - 1].bidUsd && s.depth[i].askUsd >= s.depth[i - 1].askUsd);
  // Synthetic: mid 100; bids 99.5 x 10 and 97 x 100 (outside 2%), asks 100.5 x 5.
  const syn = F.bookStats(F.parseCoinbaseBook({ bids: [["99.5", "10", 1], ["97", "100", 1]], asks: [["100.5", "5", 1]] })!);
  assert.equal(syn.mid, 100);
  assert.equal(syn.bid1, 995);
  assert.equal(syn.ask1, 502.5);
  assert.ok(Math.abs(syn.imbalance1! - (995 - 502.5) / (995 + 502.5)) < 1e-12);
  assert.equal(syn.bid2, 995);
  assert.ok(Math.abs(syn.spreadBps - 100) < 1e-9);
  assert.equal(F.parseCoinbaseBook({ bids: [["101", "1"]], asks: [["100", "1"]] }), null, "a crossed book is refused");
  assert.equal(F.parseCoinbaseBook({ bids: [], asks: [] }), null);
});

test("OKX taker, open interest and funding: oldest first; CVD; the last 24 completed hours", () => {
  const h = F.parseOkxTaker(fx("okx-taker-1h.json"));
  assert.equal(h.length, 48);
  for (let i = 1; i < h.length; i++) assert.equal(h[i].t - h[i - 1].t, 3600_000);
  const raw = (fx("okx-taker-1h.json") as { data: string[][] }).data[0];
  const newest = h[h.length - 1];
  assert.equal(newest.sell, Number(raw[1]));
  assert.equal(newest.buy, Number(raw[2]));
  const c = F.cvd(h);
  assert.ok(Math.abs(c[c.length - 1].cvd - h.reduce((s, x) => s + x.buy - x.sell, 0)) < 1e-6);
  // The newest row is still running at its own timestamp + 30 minutes, so it is left out.
  const day = F.lastDayTaker(h, newest.t + 30 * 60_000)!;
  assert.equal(day.hours, 24);
  const want = h.slice(-25, -1);
  assert.ok(Math.abs(day.buy - want.reduce((s, x) => s + x.buy, 0)) < 1e-6);
  const oi = F.parseOkxOi(fx("okx-oi-1d.json"));
  assert.equal(oi.length, 30);
  assert.ok(F.oiChange(oi, 7) != null);
  assert.equal(F.oiChange(oi.slice(0, 5), 7), null);
  const f = F.parseOkxFunding(fx("okx-funding.json"));
  assert.equal(f.length, 30);
  const m = F.meanFunding(f, f[f.length - 1].t, 168)!;
  assert.ok(Math.abs(m) < 0.01);
  assert.deepEqual(F.parseOkxTaker({ code: "51001", data: [] }), []);
  assert.equal(F.okxDay(Date.parse("2026-12-05T16:00:00Z")), "2026-12-06");
});

test("Coinbase candles and the price at a moment", () => {
  const cs = F.parseCoinbaseCandles(fx("coinbase-candles-5m.json"));
  assert.equal(cs.length, 60);
  for (let i = 1; i < cs.length; i++) assert.ok(cs[i].t > cs[i - 1].t);
  const at = cs[10].t - 60_000;
  assert.equal(F.priceAt(cs, at), cs[10].open);
  assert.equal(F.priceAt(cs, cs[cs.length - 1].t + 3600_000), null);
  assert.equal(F.hourClose([{ t: 0, low: 1, high: 1, open: 1, close: 7, volume: 1 }], 3600_000), 7);
  assert.deepEqual(F.parseCoinbaseStats({ last: "100", open: "90", volume: "2" }), { last: 100, open: 90, volumeUsd: 200 });
  assert.equal(F.parseCoinbaseStats({}), null);
});
