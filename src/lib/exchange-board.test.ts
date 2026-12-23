import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { boardRow, buildBoard, makeExchangeBoard, parseBinanceAll, parseCoinbaseAll } from "./outside/exchange-board.ts";

const CB = {
  "BTC-USD": { stats_30day: { volume: "346688.2" }, stats_24hour: { open: "100", high: "120", low: "90", last: "105", volume: "1000" } },
  "SOL-USD": { stats_30day: { volume: "9" }, stats_24hour: { open: "10", high: "12", low: "9", last: "11", volume: "50" } },
  "BTC-EUR": { stats_24hour: { open: "1", high: "1", low: "1", last: "1", volume: "5" } },
  "DEAD-USD": { stats_24hour: { open: "1", high: "1", low: "1", last: "1", volume: "0" } },
};
const day = (symbol: string, quoteVolume = "520000") => ({ symbol, lastPrice: "105.21", openPrice: "100.2", highPrice: "120.5", lowPrice: "90.1", volume: "5000", quoteVolume, closeTime: 1796254615011, count: 4200 });
const BN = [day("BTCUSDT"), day("PEPEUSDT", "900000"), day("ETHBTC"), day("OLDUSDT", "0")];

test("parsers and rows: dollar pairs that traded, change, gap, place in range, most traded first", () => {
  const cb = parseCoinbaseAll(CB);
  const bn = parseBinanceAll(BN);
  assert.deepEqual([...cb.keys()], ["BTC-USD", "SOL-USD"]);
  assert.deepEqual([...bn.keys()], ["BTC-USD", "PEPE-USD"]);
  assert.equal(cb.get("BTC-USD")!.volume30d, 346688.2);
  assert.equal(parseCoinbaseAll([]).size + parseBinanceAll({ code: -1 }).size + parseCoinbaseAll(null).size, 0);
  const r = boardRow("BTC-USD", cb.get("BTC-USD")!, bn.get("BTC-USD")!);
  assert.ok(Math.abs((r.changeCoinbase as number) - 0.05) < 1e-12);
  assert.ok(Math.abs((r.gap as number) - (105.21 / 105 - 1)) < 1e-12);
  assert.equal(r.inRange, 0.5);
  assert.equal(r.traded, 105 * 1000 + 520000);
  const none = boardRow("XYZ-USD", null, null);
  assert.deepEqual([none.gap, none.inRange, none.traded, none.changeBinance], [null, null, null, null]);
  assert.deepEqual(buildBoard(cb, bn).map((x) => x.id), ["PEPE-USD", "BTC-USD", "SOL-USD"]);
});

test("board reader: two requests for everything, kept two minutes; a refusal pauses that host and the other is still shown", async () => {
  const asked: string[] = [];
  const ok = (async (url: string) => {
    asked.push(url);
    return new Response(JSON.stringify(url.includes("binance") ? BN : CB), { status: 200 });
  }) as unknown as typeof fetch;
  const read = makeExchangeBoard(ok);
  const now = Date.parse("2026-12-02T23:40:00Z");
  const b = await read(now);
  assert.deepEqual(asked.map((u) => new URL(u).host).sort(), ["api.exchange.coinbase.com", "data-api.binance.vision"]);
  assert.deepEqual([b.rows.length, b.counts.coinbase, b.counts.binance, b.counts.both, b.notes.length], [3, 2, 2, 1, 0]);
  assert.equal(b.totals.binance, 1420000);
  await read(now + 60_000);
  assert.equal(asked.length, 2, "kept two minutes");
  await read(now + 130_000);
  assert.equal(asked.length, 4);

  let coinbaseCalls = 0;
  const refuse = (async (url: string) => {
    if (url.includes("coinbase")) {
      coinbaseCalls += 1;
      return new Response("", { status: 429 });
    }
    return new Response(JSON.stringify(BN), { status: 200 });
  }) as unknown as typeof fetch;
  const read2 = makeExchangeBoard(refuse);
  const r = await read2(now);
  assert.ok(r.rows.length === 2 && r.rows.every((x) => !x.coinbase && x.binance));
  assert.match(r.notes.join(" "), /Coinbase refused/);
  await read2(now + 3600_000);
  assert.equal(coinbaseCalls, 1, "a refusal pauses that host for a day");
});
