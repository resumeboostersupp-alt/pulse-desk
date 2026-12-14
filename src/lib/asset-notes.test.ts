// The Stocks tab's session line and the Crypto tab's "how prices arrive" line (assets2-c).
import assert from "node:assert/strict";
import { test } from "node:test";
import { cryptoArrival, sessionLine } from "./asset-notes.ts";

const at = (iso: string) => Date.parse(iso);

test("the session line through a winter Monday (EST, UTC-5)", () => {
  assert.equal(sessionLine(at("2026-12-14T08:30:00Z")), "US stocks: closed · pre-market from 4:00 AM ET, regular session 9:30 AM ET");
  assert.equal(sessionLine(at("2026-12-14T13:00:00Z")), "US stocks: pre-market · the regular session opens 9:30 AM ET (in 1 h 30 min)");
  assert.equal(sessionLine(at("2026-12-14T18:50:00Z")), "US stocks: regular session · closes 4:00 PM ET (in 2 h 10 min)");
  assert.equal(sessionLine(at("2026-12-14T22:00:00Z")), "US stocks: after hours until 8:00 PM ET · closed at 4:00 PM ET; next regular session tomorrow 9:30 AM ET");
  assert.equal(sessionLine(at("2026-12-15T02:00:00Z")), "US stocks: closed until tomorrow 9:30 AM ET");
});

test("weekends, holidays and half days come from the exchange calendar", () => {
  assert.equal(sessionLine(at("2026-12-13T02:00:00Z")), "US stocks: closed (weekend) until Monday 9:30 AM ET");
  assert.equal(sessionLine(at("2026-12-25T16:00:00Z")), "US stocks: closed (market holiday) until Monday 9:30 AM ET");
  // Friday 2026-11-27, the day after Thanksgiving: closes at 1:00 PM.
  assert.equal(sessionLine(at("2026-11-27T16:00:00Z")), "US stocks: regular session (half day) · closes 1:00 PM ET (in 2 h)");
  // Summer (EDT, UTC-4): 13:30 UTC is the open.
  assert.match(sessionLine(at("2026-07-14T13:30:00Z")), /^US stocks: regular session · closes 4:00 PM ET \(in 6 h 30 min\)$/);
});

test("the crypto line counts each way a coin's price arrives", () => {
  const rows = [
    ...Array.from({ length: 3 }, () => ({ kind: "crypto" })),
    { kind: "crypto", venue: "kraken" },
    { kind: "crypto", venue: "kucoin" },
    { kind: "crypto", venue: "okx" },
    { kind: "crypto", feed: "XYZ-USD" },
    { kind: "equity" },
  ];
  assert.equal(cryptoArrival(rows, { coinbase: true, kraken: true }), "How these 7 coins are priced: 3 from Coinbase's live feed; 1 from Kraken's live feed; 1 from Yahoo's stock-and-coin feed; 2 from other exchanges' price summaries, read by the server about once a minute. A coin with no trade time from its exchange shows when the price was read (\"Price read\").");
  assert.match(cryptoArrival(rows, { coinbase: true, kraken: false }), /1 from Kraken \(live feed not connected: read by the server\)/);
  assert.equal(cryptoArrival([{ kind: "equity" }], { coinbase: true, kraken: true }), "");
});
