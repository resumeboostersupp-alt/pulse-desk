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

// dataaudit W8 (2026-12-12): cocoa's Dec 4 print read "Streaming · last trade Dec 4" on Dec 12.
import { stalePrint } from "./row-status.ts";
test("a print days old says stale, whatever carries the row", () => {
  const now = Date.parse("2026-12-12T20:00:00Z");
  const old = Date.parse("2026-12-04T18:00:00Z");
  for (const [kind, symbol] of [["fx", "AED"], ["crypto", "BTC-USD"], ["futures", "CC=F"], ["equity", "AAPL"]] as const) {
    const st = rowStatus({ asOf: old, kind, symbol, live: false, streamed: true, now });
    if (st.tone !== "closed") assert.match(st.text, /^Stale · last trade /, `${symbol}: ${st.text}`);
    assert.doesNotMatch(st.text, /^Streaming|^Delayed/);
  }
  assert.equal(stalePrint(old, now), true);
  assert.equal(stalePrint(Date.parse("2026-12-11T21:00:00Z"), Date.parse("2026-12-14T14:00:00Z")), false, "Friday's close on Monday morning is not stale");
  assert.equal(stalePrint(null, now), false);
});

test("a coin whose time is the server's read says so, not 'Last print' (assets2-a)", () => {
  const read = { asOf: now - 40_000, kind: "crypto" as const, symbol: "XYZ", live: false, now, readTime: true };
  assert.deepEqual(rowStatus({ ...read, streamed: false }), { tone: "poll", text: "Price read · 10:59 AM ET" });
  assert.deepEqual(rowStatus({ ...read, streamed: true }), { tone: "stream", text: "Streaming · price read 10:59 AM ET" });
  assert.equal(rowStatus({ ...read, streamed: false, readTime: false }).text, "Last print · 10:59 AM ET");
  assert.equal(rowStatus({ ...read, streamed: false, live: true }).text, "Live · 40s", "a trade tick wins");
});
