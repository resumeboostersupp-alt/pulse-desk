// The market an address asks for (dataaudit W15).
//
//   node --experimental-strip-types --test src/lib/market-address.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { askedMarket, matchesAddress } from "./market-address.ts";

test("the address names the market to open, and SPY is never a match for another symbol", () => {
  assert.deepEqual(askedMarket("?tab=markets&s=ECVT"), { id: "ECVT", symbol: "ECVT", name: "ECVT", kind: "equity", price: 0, change: 0 });
  assert.equal(askedMarket("?tab=markets&s=BTC-USD&k=crypto&n=Bitcoin")?.kind, "crypto");
  assert.equal(askedMarket("?tab=markets&s=BTC-USD&k=crypto&n=Bitcoin")?.name, "Bitcoin");
  assert.equal(askedMarket("", "/s/ECVT")?.id, "ECVT");
  assert.equal(askedMarket("?tab=markets"), null);
  assert.equal(askedMarket("?s=%3Cscript%3E"), null);
  assert.equal(matchesAddress("SPY", "?tab=markets&s=ECVT"), false, "the page drew SPY for this address once");
  assert.equal(matchesAddress("ECVT", "?tab=markets&s=ECVT"), true);
  assert.equal(matchesAddress("SPY", "?tab=markets"), true);
  assert.equal(matchesAddress(null, "?tab=markets&s=ECVT"), false);
});
