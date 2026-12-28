import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { boardRow, buildBoard, makeExchangeBoard, parseCoinbaseAll, type Side } from "./outside/exchange-board.ts";

const CB = {
  "BTC-USD": { stats_30day: { volume: "346688.2" }, stats_24hour: { open: "100", high: "120", low: "90", last: "105", volume: "1000" } },
  "SOL-USD": { stats_30day: { volume: "9" }, stats_24hour: { open: "10", high: "12", low: "9", last: "11", volume: "50" } },
  "BTC-EUR": { stats_24hour: { open: "1", high: "1", low: "1", last: "1", volume: "5" } },
  "DEAD-USD": { stats_24hour: { open: "1", high: "1", low: "1", last: "1", volume: "0" } },
};
const side = (last: number, open: number, traded: number): Side => ({ last, open, high: 120.5, low: 90.1, traded, trades: 4200, volume30d: null });
// A second exchange's side, for the pure rules only: nothing reads one now (src21).
const SECOND = new Map<string, Side>([["BTC-USD", side(105.21, 100.2, 520000)], ["PEPE-USD", side(105.21, 100.2, 900000)]]);

test("parsers and rows: dollar pairs that traded, change, gap, place in range, most traded first", () => {
  const cb = parseCoinbaseAll(CB);
  const bn = SECOND;
  assert.deepEqual([...cb.keys()], ["BTC-USD", "SOL-USD"]);
  assert.equal(cb.get("BTC-USD")!.volume30d, 346688.2);
  assert.equal(parseCoinbaseAll([]).size + parseCoinbaseAll(null).size, 0);
  const r = boardRow("BTC-USD", cb.get("BTC-USD")!, bn.get("BTC-USD")!);
  assert.ok(Math.abs((r.changeCoinbase as number) - 0.05) < 1e-12);
  assert.ok(Math.abs((r.gap as number) - (105.21 / 105 - 1)) < 1e-12);
  assert.equal(r.inRange, 0.5);
  assert.equal(r.traded, 105 * 1000 + 520000);
  const none = boardRow("XYZ-USD", null, null);
  assert.deepEqual([none.gap, none.inRange, none.traded, none.changeBinance], [null, null, null, null]);
  assert.deepEqual(buildBoard(cb, bn).map((x) => x.id), ["PEPE-USD", "BTC-USD", "SOL-USD"]);
});

test("board reader: one request, to Coinbase alone, kept two minutes; a refusal pauses it for a day", async () => {
  const asked: string[] = [];
  const read = makeExchangeBoard((async (url: string) => {
    asked.push(url);
    return new Response(JSON.stringify(CB), { status: 200 });
  }) as unknown as typeof fetch);
  const now = Date.parse("2026-12-02T23:40:00Z");
  const b = await read(now);
  assert.deepEqual(asked.map((u) => new URL(u).host), ["api.exchange.coinbase.com"]);
  assert.deepEqual([b.rows.length, b.counts.coinbase, b.counts.binance, b.notes.length], [2, 2, 0, 0]);
  assert.ok(b.rows.every((x) => x.coinbase && !x.binance));
  await read(now + 60_000);
  assert.equal(asked.length, 1, "kept two minutes");
  await read(now + 130_000);
  assert.equal(asked.length, 2);

  let calls = 0;
  const read2 = makeExchangeBoard((async () => {
    calls += 1;
    return new Response("", { status: 429 });
  }) as unknown as typeof fetch);
  const r = await read2(now);
  assert.equal(r.rows.length, 0);
  assert.match(r.notes.join(" "), /Coinbase refused/);
  await read2(now + 3600_000);
  assert.equal(calls, 1, "a refusal pauses that host for a day");
});
