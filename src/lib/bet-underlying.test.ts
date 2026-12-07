import assert from "node:assert/strict";
import { test } from "node:test";
import { betUnderlying } from "./bet-underlying.ts";

test("a title naming a listed market maps to its stream symbol", () => {
  assert.equal(betUnderlying("Bitcoin above $100,000 on Dec 31?")?.id, "BTC-USD");
  assert.equal(betUnderlying("Will BTC hit 120k this year?")?.id, "BTC-USD");
  assert.equal(betUnderlying("Ethereum price on Friday")?.id, "ETH-USD");
  assert.equal(betUnderlying("S&P 500 close on Dec 12")?.id, "^GSPC");
  assert.equal(betUnderlying("Nasdaq-100 range today")?.id, "^NDX");
  assert.equal(betUnderlying("Dow Jones above 45,000?")?.id, "^DJI");
  assert.equal(betUnderlying("Gold price above $2,700 an ounce?")?.id, "GC=F");
  assert.equal(betUnderlying("WTI crude oil settle this week")?.id, "CL=F");
  assert.equal(betUnderlying("EUR/USD above 1.10?")?.id, "EURUSD=X");
  assert.equal(betUnderlying("USD/JPY on Friday")?.kind, "fx");
});

test("a title naming no market, or one only in passing, maps to nothing", () => {
  assert.equal(betUnderlying("Golden State Warriors win the title?"), null);
  assert.equal(betUnderlying("Gold Cup winner"), null);
  assert.equal(betUnderlying("Who wins the 2028 election?"), null);
  assert.equal(betUnderlying("Will the Fed cut in March?"), null);
  assert.equal(betUnderlying("Olympic gold medal count"), null);
  assert.equal(betUnderlying(""), null);
  assert.equal(betUnderlying(null), null);
});
