import { test } from "node:test";
import assert from "node:assert/strict";
import { krakenIdOf, krakenWsSymbol, readKrakenFrame, subscriptionFrames, countLive } from "./stream-hub.ts";

// Shapes from Kraken's v2 ticker docs (docs.kraken.com/api/docs/websocket-v2/ticker, read 2026-12-08).
const update = JSON.stringify({ channel: "ticker", type: "update", data: [{ symbol: "CSPR/USD", bid: 0.0016, bid_qty: 10, ask: 0.00161, ask_qty: 5, last: 0.0016, volume: 1, vwap: 0.0016, low: 0.0015, high: 0.0017, change: -0.00002, change_pct: -1.41, timestamp: "2026-12-08T17:04:31.742648Z" }] });

test("a Kraken coin id and its v2 socket symbol map both ways", () => {
  assert.equal(krakenWsSymbol("CSPR-USD"), "CSPR/USD");
  assert.equal(krakenIdOf("CSPR/USD"), "CSPR-USD");
});

test("Kraken subscribe and unsubscribe frames use the v2 method shape", () => {
  const frames = subscriptionFrames("kraken", { add: ["CSPR-USD", "AKE-USD"], drop: ["FHE-USD"] });
  assert.deepEqual(frames.map((f) => JSON.parse(f)), [
    { method: "unsubscribe", params: { channel: "ticker", symbol: ["FHE/USD"] } },
    { method: "subscribe", params: { channel: "ticker", symbol: ["CSPR/USD", "AKE/USD"] } },
  ]);
});

test("a trade update gives the price, its time and the 24-hour change as a fraction", () => {
  const [t] = readKrakenFrame(update);
  assert.equal(t.id, "CSPR-USD");
  assert.equal(t.price, 0.0016);
  assert.equal(t.time, Date.parse("2026-12-08T17:04:31.742648Z"));
  assert.ok(Math.abs((t.change ?? 0) - -0.0141) < 1e-12);
});

test("snapshots, heartbeats, acknowledgements, missing times and bad prices give no tick", () => {
  assert.deepEqual(readKrakenFrame(update.replace('"update"', '"snapshot"')), []);
  assert.deepEqual(readKrakenFrame(JSON.stringify({ channel: "heartbeat" })), []);
  assert.deepEqual(readKrakenFrame(JSON.stringify({ method: "subscribe", success: true })), []);
  assert.deepEqual(readKrakenFrame(update.replace(/"timestamp":"[^"]+"/, '"timestamp":null')), []);
  assert.deepEqual(readKrakenFrame(update.replace('"last":0.0016', '"last":0')), []);
  assert.deepEqual(readKrakenFrame("not json"), []);
});

test("a live Kraken tick counts as a streaming coin", () => {
  const now = Date.parse("2026-12-08T17:04:40Z");
  const q = { id: "CSPR-USD", source: "kraken" as const, price: 0.0016, asOf: Date.parse("2026-12-08T17:04:31Z"), receivedAt: now, session: null, change: null };
  const live = countLive([q], { yahoo: new Set(), coinbase: new Set(["CSPR-USD"]) }, now);
  assert.equal(live.coins, 1);
  assert.deepEqual(live.liveIds.coinbase, ["CSPR-USD"]);
});
