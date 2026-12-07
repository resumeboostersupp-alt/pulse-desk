//   node --experimental-strip-types --test src/lib/row-status.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { exchangeDelayed, rowStatus } from "./row-status.ts";

// Monday 2026-12-07 11:00 ET = 16:00 UTC: US stocks, futures, FX and Europe trading.
const now = Date.parse("2026-12-07T16:00:00Z");

test("live, streaming, delayed, closed and poll", () => {
  assert.equal(rowStatus({ asOf: now - 12_000, kind: "equity", symbol: "AAPL", live: true, streamed: true, now }).text, "Live · 12s");
  assert.equal(rowStatus({ asOf: now - 3 * 60_000, kind: "fx", symbol: "AED", live: false, streamed: true, now }).tone, "stream");
  assert.match(rowStatus({ asOf: now - 3 * 60_000, kind: "fx", symbol: "AED", live: false, streamed: true, now }).text, /^Streaming · last trade 10:57 AM ET$/);
  assert.equal(rowStatus({ asOf: now - 15 * 60_000, kind: "futures", symbol: "ES=F", live: false, streamed: true, now }).tone, "delayed");
  assert.equal(rowStatus({ asOf: now - 15 * 60_000, kind: "futures", symbol: "^FTSE", live: false, streamed: true, now }).tone, "delayed");
  assert.equal(rowStatus({ asOf: now - 3 * 60_000, kind: "equity", symbol: "ARKW", live: false, streamed: false, now }).tone, "poll");
  // Australia's index is shut at 11 AM New York.
  assert.equal(rowStatus({ asOf: Date.parse("2026-12-07T05:00:00Z"), kind: "futures", symbol: "^AXJO", live: false, streamed: true, now }).tone, "closed");
  assert.equal(rowStatus({ asOf: null, kind: "equity", symbol: "X", live: false, streamed: true, now }).text, "No print yet");
});

test("US cash indexes are real time, everything else in the futures table is exchange-delayed", () => {
  assert.equal(exchangeDelayed("futures", "^DJI"), false);
  assert.equal(exchangeDelayed("futures", "^GSPC"), false);
  assert.equal(exchangeDelayed("futures", "CL=F"), true);
  assert.equal(exchangeDelayed("equity", "AAPL"), false);
});
